import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Spinner, Stack, Text, Textfield,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { preferredCourtroomSpace } from '../courtroom/logic.mjs';

const allIssues = { label: 'All project issues', value: '' };

const verdictOptions = [
  { label: 'Approve Release', value: 'Approve Release' },
  { label: 'Delay Release', value: 'Delay Release' },
  { label: 'Ship with Conditions', value: 'Ship with Conditions' },
];

function Courtroom() {
  const [projectKey, setProjectKey] = useState('');
  const [versions, setVersions] = useState([]);
  const [versionId, setVersionId] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [verdict, setVerdict] = useState(verdictOptions[0]);
  const [targetDate, setTargetDate] = useState('');
  const [spaceKey, setSpaceKey] = useState('');
  const [spaces, setSpaces] = useState([]);
  const [spaceStatus, setSpaceStatus] = useState('loading');
  const [rationale, setRationale] = useState('');
  const [existingVerdictId, setExistingVerdictId] = useState('');
  const [updatePreview, setUpdatePreview] = useState(null);
  const [savedPage, setSavedPage] = useState(null);
  const [verdictPreview, setVerdictPreview] = useState(null);

  async function loadSnapshot(project, selectedVersion) {
    setVerdictPreview(null);
    setLoading(true);
    setError('');
    setSavedPage(null);
    try {
      const result = await invoke('loadCourtroom', {
        projectKey: project,
        versionId: selectedVersion,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (result?.error) throw new Error(result.error);
      setSnapshot(result);
    } catch (loadError) {
      setSnapshot(null);
      setError(loadError?.message || 'Could not load release evidence.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const context = await view.getContext();
        const project = context.extension?.project?.key;
        if (!project) throw new Error('Open Ticket Courtroom from a Jira project.');
        const available = await invoke('listCourtroomVersions', { projectKey: project });
        if (!active) return;
        setProjectKey(project);
        setVersions(available);
        setVersionId('');
        await Promise.all([
          loadSnapshot(project, ''),
          invoke('listCourtroomSpaces').then((accessible) => {
            if (!active) return;
            if (!Array.isArray(accessible)) throw new Error('Unable to load Confluence spaces.');
            setSpaces(accessible);
            setSpaceKey(preferredCourtroomSpace(accessible));
            setSpaceStatus(accessible.length ? 'ready' : 'empty');
          }).catch(() => {
            if (active) setSpaceStatus('unavailable');
          }),
        ]);
      } catch (initializeError) {
        if (active) {
          setLoading(false);
          setError(initializeError?.message || 'Could not initialize Ticket Courtroom.');
        }
      }
    }
    initialize();
    return () => { active = false; };
  }, []);

  async function reviewVerdictUpdate() {
    setSaving(true);
    setError('');
    setSavedPage(null);
    try {
      const result = await invoke('previewCourtroomVerdictUpdate', {
        pageId: existingVerdictId.trim(), projectKey, spaceKey,
        releaseName: snapshot?.cases?.fixVersion || 'All project issues', verdict: verdict?.value, targetDate, rationale,
      });
      if (result?.error) throw new Error(result.error);
      setUpdatePreview(result);
    } catch (error) {
      setError(error.message || 'Could not preview that verdict.');
    } finally { setSaving(false); }
  }

  async function confirmVerdictUpdate() {
    if (!updatePreview || saving) return;
    const preview = updatePreview;
    setUpdatePreview(null);
    setSaving(true);
    setError('');
    try {
      const result = await invoke('updateCourtroomVerdict', { confirmed: true, preview });
      if (result?.error) throw new Error(result.error);
      setSavedPage(result);
    } catch (error) {
      setError(error.message || 'Could not verify the verdict update.');
    } finally { setSaving(false); }
  }

  function reviewVerdict() {
    if (!cases || !selectedSpace || !rationale.trim() || !verdict?.value) return;
    setVerdictPreview({
      projectKey, versionId, spaceKey, spaceName: selectedSpace.name, fixVersion: cases.fixVersion,
      verdict: verdict.value, targetDate: targetDate.trim(), rationale: rationale.trim(),
    });
  }

  async function saveVerdict() {
    const draft = verdictPreview;
    if (!draft || saving || loading) return;
    setVerdictPreview(null);
    setSaving(true);
    setError('');
    setSavedPage(null);
    try {
      const result = await invoke('saveCourtroomVerdict', {
        projectKey: draft.projectKey,
        versionId: draft.versionId,
        spaceKey: draft.spaceKey,
        verdict: draft.verdict,
        targetDate: draft.targetDate,
        rationale: draft.rationale,
        confirmed: true,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (result?.error) throw new Error(result.error);
      setSavedPage(result);
    } catch (saveError) {
      setError(saveError?.message || 'Could not save the release verdict.');
    } finally {
      setSaving(false);
    }
  }

  const selectedVersion = versions.find((version) => version.id === versionId);
  const cases = snapshot?.cases;
  const historicalFindings = cases?.historicalFindings || [];
  const selectedSpace = spaces.find((space) => space.key === spaceKey);
  const spaceOption = (space) => ({ label: space.name + ' (' + space.key + ')', value: space.key });

  return (
    <Stack space="space.200">
      <Text>Review live release evidence, weigh both cases, then record the release manager's decision.</Text>
      <Inline space="space.150" alignBlock="end" shouldWrap>
        <Stack space="space.050">
          <Heading as="h3">Jira project</Heading>
          <Text>{projectKey || 'Loading project...'}</Text>
        </Stack>
        <Stack space="space.050">
          <Label labelFor="release-version">Release scope</Label>
          <Select
            inputId="release-version"
            isDisabled={loading || saving || !projectKey}
            options={[allIssues, ...versions.map((version) => ({ label: version.name, value: version.id }))]}
            value={selectedVersion ? { label: selectedVersion.name, value: selectedVersion.id } : allIssues}
            onChange={(option) => {
              const nextVersion = option?.value || '';
              setVersionId(nextVersion);
              loadSnapshot(projectKey, nextVersion);
            }}
          />
        </Stack>
      </Inline>

      {loading ? <Inline space="space.100"><Spinner size="small" /><Text>Preparing the release brief...</Text></Inline> : null}
      {error ? <SectionMessage appearance="error" title="Courtroom could not complete this action"><Text>{error}</Text></SectionMessage> : null}
      {cases ? (
        <Stack space="space.200">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h2">{cases.fixVersion || selectedVersion?.name}</Heading>
            <Lozenge appearance={cases.riskLevel === 'HIGH' ? 'removed' : cases.riskLevel === 'MEDIUM' ? 'moved' : cases.riskLevel === 'LOW' ? 'success' : 'default'}>
              {cases.riskLevel} RISK
            </Lozenge>
          </Inline>
          <Inline space="space.150" shouldWrap>
            <Lozenge>{cases.doneCount}/{cases.releaseCount} Done</Lozenge>
            <Lozenge appearance={cases.blockers.length ? 'removed' : 'success'}>
              {cases.blockers.length} overdue blockers
            </Lozenge>
            <Lozenge appearance={cases.highRiskCount ? 'removed' : 'success'}>
              {cases.highRiskCount} high-risk historical matches
            </Lozenge>
          </Inline>
          <SectionMessage appearance="information" title="Evidence for shipping">
            <Stack space="space.050">
              {!cases.shipCase.length ? <Text>No positive evidence was available for this selection.</Text> : null}
              {cases.shipCase.map((item) => <Text key={item}>{item}</Text>)}
            </Stack>
          </SectionMessage>
          <SectionMessage appearance="warning" title="Reasons to wait">
            <Stack space="space.050">
              {!cases.dontShipCase.length ? <Text>No blockers were found in the evidence that was available.</Text> : null}
              {cases.dontShipCase.map((item) => <Text key={item}>{item}</Text>)}
            </Stack>
          </SectionMessage>
          <SectionMessage appearance="information" title="Evidence limitations">
            <Stack space="space.050">
              {cases.caveats.map((item) => <Text key={item}>{item}</Text>)}
            </Stack>
          </SectionMessage>
          {historicalFindings.length ? (
            <Stack space="space.100">
              <Heading as="h3">Historical evidence</Heading>
              {historicalFindings.map((item) => (
                <Stack key={item.groupKey} space="space.050">
                  <Text>{item.title}</Text>
                  <Lozenge appearance={item.severity === 'HIGH' ? 'removed' : item.severity === 'MEDIUM' ? 'moved' : 'default'}>
                    {item.severity}
                  </Lozenge>
                  <Text>{item.snippet}</Text>
                  {item.sources.map((source, index) => (
                    <Link key={source.url} href={source.url} openNewTab>
                      {source.label}{item.sources.length > 1 ? ' (' + (index + 1) + ' of ' + item.sources.length + ')' : ''}
                    </Link>
                  ))}
                </Stack>
              ))}
            </Stack>
          ) : null}
          <Heading as="h3">Record the human verdict</Heading>
          <Inline space="space.150" alignBlock="end" shouldWrap>
            <Stack space="space.050">
              <Label labelFor="release-verdict">Verdict</Label>
              <Select
                inputId="release-verdict"
                options={verdictOptions}
                value={verdict}
                onChange={setVerdict}
              />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="target-date">Target date or conditions</Label>
              <Textfield id="target-date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="confluence-space">Confluence space</Label>
              <Select
                inputId="confluence-space"
                isDisabled={spaceStatus !== 'ready' || saving}
                options={spaces.map(spaceOption)}
                value={selectedSpace ? spaceOption(selectedSpace) : null}
                onChange={(option) => setSpaceKey(option?.value || '')}
              />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="rationale">Rationale (required)</Label>
              <Textfield id="rationale" value={rationale} onChange={(event) => setRationale(event.target.value)} />
            </Stack>
            <Button
              appearance="primary"
              isLoading={saving}
              isDisabled={loading || saving || !!verdictPreview || !selectedSpace || !rationale.trim() || !verdict?.value}
              onClick={reviewVerdict}
            >
              Review verdict before saving
            </Button>
          </Inline>
          {verdictPreview ? (
            <SectionMessage appearance="warning" title="Confirm new verdict page">
              <Stack space="space.050">
                <Text>Before: no page will be edited. After: one new verdict page will be created in {verdictPreview.spaceName} ({verdictPreview.spaceKey}). No Jira records will change.</Text>
                <Text>Project: {verdictPreview.projectKey}. Release: {verdictPreview.fixVersion}.</Text>
                <Text>Verdict: {verdictPreview.verdict}.</Text>
                <Text>Target date or conditions: {verdictPreview.targetDate || 'Not specified'}.</Text>
                <Text>Rationale: {verdictPreview.rationale}</Text>
                <Inline space="space.100">
                  <Button onClick={() => setVerdictPreview(null)}>Cancel</Button>
                  <Button appearance="primary" onClick={saveVerdict}>Confirm and save</Button>
                </Inline>
              </Stack>
            </SectionMessage>
          ) : null}
          {spaceStatus === 'loading' ? <Text>Checking accessible Confluence spaces.</Text> : null}
          {spaceStatus === 'unavailable' || spaceStatus === 'empty' ? (
            <SectionMessage appearance="warning" title="Confluence destination is unavailable">
              <Text>Check the Confluence installation and your access to a space, then reopen Courtroom.</Text>
            </SectionMessage>
          ) : null}
          <Stack space="space.100">
                <Label labelFor="existing-verdict-id">Existing Confluence page ID (optional)</Label>
                <Textfield id="existing-verdict-id" value={existingVerdictId} isDisabled={saving || !!updatePreview}
                  onChange={(event) => setExistingVerdictId(event.target.value)} />
                <Button isDisabled={saving || !!updatePreview || !spaceKey || !existingVerdictId.trim() || !rationale.trim()}
                  onClick={reviewVerdictUpdate}>Review update to existing page</Button>
                {updatePreview ? (
                  <SectionMessage appearance="warning" title="Confirm update to one existing page">
                    <Text>{updatePreview.title} (page {updatePreview.pageId}, space {updatePreview.spaceKey}, version {updatePreview.version})</Text>
                    <Text>Project: {updatePreview.projectKey}. Release: {updatePreview.releaseName}. Title, evidence, and Jira issues remain unchanged.</Text>
                    <Text>Before: {updatePreview.before.verdict}; {updatePreview.before.targetDate}; {updatePreview.before.rationale}</Text>
                    <Text>After: {updatePreview.after.verdict}; {updatePreview.after.targetDate}; {updatePreview.after.rationale}</Text>
                    <Button onClick={() => setUpdatePreview(null)}>Cancel</Button>
                    <Button appearance="primary" isDisabled={saving} onClick={confirmVerdictUpdate}>Confirm exact update</Button>
                  </SectionMessage>
                ) : null}
              </Stack>
              {savedPage ? (
            <SectionMessage appearance={savedPage.verified ? 'confirmation' : 'warning'} title={savedPage.verified ? 'Verdict saved and verified' : 'Confluence accepted the save; readback not verified'}>
              {savedPage.pageUrl
                ? <Link href={savedPage.pageUrl} openNewTab>{savedPage.title}</Link>
                : <Text>{savedPage.title}</Text>}
            </SectionMessage>
          ) : null}
        </Stack>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Courtroom />
  </React.StrictMode>
);
