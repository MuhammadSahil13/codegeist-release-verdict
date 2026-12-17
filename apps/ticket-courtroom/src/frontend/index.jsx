import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Spinner, Stack, Text, Textfield,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { defaultVersion } from '../blast-radius/jira-data.mjs';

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
  const [rationale, setRationale] = useState('');
  const [savedPage, setSavedPage] = useState(null);

  async function loadSnapshot(project, selectedVersion) {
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
        const selected = defaultVersion(available);
        if (!selected) {
          setLoading(false);
          setError('No Jira fix versions are available in this project.');
          return;
        }
        setVersionId(selected);
        await loadSnapshot(project, selected);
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

  async function saveVerdict() {
    setSaving(true);
    setError('');
    setSavedPage(null);
    try {
      const result = await invoke('saveCourtroomVerdict', {
        projectKey,
        versionId,
        spaceKey,
        verdict: verdict?.value,
        targetDate,
        rationale,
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
  const historicalFindings = snapshot
    ? [...snapshot.history.jiraFindings, ...snapshot.history.confluenceFindings]
    : [];

  return (
    <Stack space="space.200">
      <Heading as="h1">Ticket Courtroom</Heading>
      <Text>Review live release evidence, weigh both cases, then record the release manager's decision.</Text>
      <Inline space="space.150" alignBlock="end" shouldWrap>
        <Stack space="space.050">
          <Heading as="h3">Jira project</Heading>
          <Text>{projectKey || 'Loading project...'}</Text>
        </Stack>
        <Stack space="space.050">
          <Label labelFor="release-version">Fix version</Label>
          <Select
            inputId="release-version"
            isDisabled={loading || !versions.length}
            options={versions.map((version) => ({ label: version.name, value: version.id }))}
            value={selectedVersion ? { label: selectedVersion.name, value: selectedVersion.id } : null}
            onChange={(option) => {
              const nextVersion = option?.value || '';
              setVersionId(nextVersion);
              if (nextVersion) loadSnapshot(projectKey, nextVersion);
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
            <Lozenge appearance={cases.riskLevel === 'HIGH' ? 'removed' : cases.riskLevel === 'MEDIUM' ? 'moved' : 'success'}>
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
          <SectionMessage appearance="confirmation" title="Ship case">
            <Stack space="space.050">
              {cases.shipCase.map((item) => <Text key={item}>{item}</Text>)}
            </Stack>
          </SectionMessage>
          <SectionMessage appearance="warning" title="Don't ship case">
            <Stack space="space.050">
              {cases.dontShipCase.map((item) => <Text key={item}>{item}</Text>)}
            </Stack>
          </SectionMessage>
          {historicalFindings.length ? (
            <Stack space="space.100">
              <Heading as="h3">Historical evidence</Heading>
              {historicalFindings.map((item) => (
                <Inline key={`${item.source}-${item.id}`} space="space.100" shouldWrap>
                  {item.url ? <Link href={item.url} openNewTab>{item.title}</Link> : <Text>{item.title}</Text>}
                  <Lozenge appearance={item.severity === 'HIGH' ? 'removed' : item.severity === 'MEDIUM' ? 'moved' : 'default'}>
                    {item.severity}
                  </Lozenge>
                  <Text>{item.snippet}</Text>
                </Inline>
              ))}
            </Stack>
          ) : null}
          {snapshot.history.confluenceStatus !== 'ok' ? (
            <SectionMessage appearance="warning" title="Confluence history is incomplete">
              <Text>{snapshot.history.confluenceStatus}. Verify Confluence installation and access before relying on the brief.</Text>
            </SectionMessage>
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
              <Label labelFor="confluence-space">Confluence space key</Label>
              <Textfield
                id="confluence-space"
                value={spaceKey}
                onChange={(event) => setSpaceKey(event.target.value.toUpperCase())}
              />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="rationale">Rationale (required)</Label>
              <Textfield id="rationale" value={rationale} onChange={(event) => setRationale(event.target.value)} />
            </Stack>
            <Button
              appearance="primary"
              isLoading={saving}
              isDisabled={saving || !spaceKey.trim() || !rationale.trim()}
              onClick={saveVerdict}
            >
              Save verdict to Confluence
            </Button>
          </Inline>
          {savedPage ? (
            <SectionMessage appearance="confirmation" title="Verdict saved">
              <Link href={savedPage.pageUrl} openNewTab>{savedPage.title}</Link>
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
