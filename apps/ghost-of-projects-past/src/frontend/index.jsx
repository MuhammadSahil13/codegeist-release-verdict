// Standalone Ghost panel. The layout, labels, counts and mitigation UI come from
// @codegeist/ghost-core so this panel reads exactly like the Ghost panel in the
// integrated Release Verdict app. Keep the two files in step.
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  Tooltip,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  GHOST_LABELS,
  ticketEvidence,
  evidenceSpaceLabel,
  ghostRiskAppearance,
  ghostSourceLabel,
  relatedWorkLabel,
} from '@codegeist/ghost-core/labels';

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  borderRadius: 'border.radius.100',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

const riskAppearance = ghostRiskAppearance;

const sourceAppearance = (source) => {
  if (source === 'VERDICT') return 'new';
  if (source === 'CONFLUENCE') return 'inprogress';
  return 'default';
};

const isDuplicateTitleSnippet = (title, snippet) => {
  const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const t = clean(title);
  const sn = clean(snippet);
  return !sn || sn === t || t.endsWith(sn);
};

const App = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [mitigationNote, setMitigationNote] = useState('');
  const [savingMitigation, setSavingMitigation] = useState(false);
  const [mitigationPreview, setMitigationPreview] = useState(null);
  const [saveError, setSaveError] = useState(false);

  const loadGhost = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSaveError(false);
    try {
      const res = await invoke('getIssueHistory');
      if (!res?.issue || res.error) {
        setError(true);
      } else {
        setData(res);
        setMitigationNote(res?.mitigation?.note || '');
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGhost();
  }, [loadGhost]);

  const handleSaveMitigation = async ({ acknowledged, ignored, note }) => {
    setSavingMitigation(true);
    setSaveError(false);
    try {
      const res = await invoke('saveMitigation', {
        acknowledged,
        ignored,
        note,
        confirmed: true,
      });
      if (!res?.mitigation || res.error) {
        setSaveError(true);
      } else {
        setData((prev) => (prev ? { ...prev, mitigation: res.mitigation } : prev));
      }
    } catch {
      setSaveError(true);
    } finally {
      setSavingMitigation(false);
    }
  };

  // Never render a blank panel: while scanning (or before the first response)
  // show the shared loading message next to the spinner.
  if (loading || (!data && !error)) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking this ticket against past Jira issues and Confluence pages…</Text>
      </Inline>
    );
  }

  if (error) {
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error" title="Could not check past risks">
          <Text>No result yet. Try again. If it keeps failing, ask your Jira admin to check your access.</Text>
        </SectionMessage>
        <Button onClick={loadGhost}>{GHOST_LABELS.retry}</Button>
      </Stack>
    );
  }

  const {
    issue,
    riskLevel,
    findings: resultFindings,
    jiraStatus,
    confluenceStatus,
    mitigation,
    blastImpact,
  } = data;
  const isMitigated = Boolean(mitigation?.acknowledged);
  const isIgnored = Boolean(mitigation?.ignored) && !isMitigated;
  const goNoGo = isMitigated || isIgnored
    ? { label: 'GO AHEAD', appearance: 'success' }
    : riskLevel === 'HIGH'
      ? { label: 'HOLD — RESOLVE FIRST', appearance: 'removed' }
      : riskLevel === 'MEDIUM'
        ? { label: 'REVIEW BEFORE SHIPPING', appearance: 'moved' }
        : riskLevel === 'LOW'
          ? { label: 'GO AHEAD', appearance: 'success' }
          : { label: 'CHECK SOURCES', appearance: 'default' };
  const { groups: findings } = ticketEvidence(resultFindings);
  const currentLinkKeys = new Set((data.currentReleaseLinks || []).map((item) => item.key));
  const matchCount = findings.reduce((count, finding) => count + 1 + finding.evidenceCopies.length, 0);
  const reviewMitigation = (acknowledged, ignored) => setMitigationPreview({ acknowledged, ignored, note: mitigationNote });
  const missingSources = [
    jiraStatus !== 'ok' ? 'Jira' : null,
    confluenceStatus !== 'ok' ? 'Confluence' : null,
  ].filter(Boolean);
  const hasKnownRisk = riskLevel === 'HIGH' || riskLevel === 'MEDIUM';
  const complete = missingSources.length === 0 && riskLevel === 'LOW';
  // Missing sources must never turn an incomplete search into a green result.
  const summary = hasKnownRisk
    ? {
      appearance: riskLevel === 'HIGH' ? 'error' : 'warning',
      title: riskLevel === 'HIGH' ? 'High risk: review before shipping' : 'Some risk: review before shipping',
      why: 'A similar issue happened before. The same problem could affect this ticket.',
      next: 'Open the evidence below, check whether the problem can happen again, and record what you did.',
    }
    : complete
      ? {
        appearance: 'confirmation',
        title: 'Low risk: no warning found',
        why: 'The history we checked did not flag a past problem for this ticket.',
        next: 'Continue with your usual checks. This is not a guarantee that the change is safe.',
      }
      : {
        appearance: 'information',
        title: 'Risk not known yet',
        why: 'The check did not have enough history to rule out a past problem.',
        next: 'Check the available evidence and retry before relying on this result.',
      };

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="small">{GHOST_LABELS.title}</Heading>
          <Lozenge appearance={goNoGo.appearance}>{goNoGo.label}</Lozenge>
        </Inline>
        <Button appearance="subtle" onClick={loadGhost}>Check again</Button>
      </Inline>
      <SectionMessage appearance={summary.appearance} title={summary.title}>
        <Text>{summary.why}</Text>
        <Text>Next: {summary.next}</Text>
        {missingSources.length ? (
          <Text>Could not check all {missingSources.join(' and ')} history. Ask your Jira admin to check access if this keeps happening.</Text>
        ) : null}
        {isMitigated || isIgnored ? (
          <Text>{isMitigated ? 'You marked this warning addressed.' : 'You chose to ignore this warning.'}</Text>
        ) : null}
        {(isMitigated || isIgnored) && mitigation?.note ? (
          <Text>{GHOST_LABELS.mitigationNoteLine(mitigation.note)}</Text>
        ) : null}
      </SectionMessage>

      {data.currentReleaseLinks?.length ? (
        <Stack space="space.075">
          <Heading size="xsmall">Current Jira work (not historical evidence)</Heading>
          {[...new Map(data.currentReleaseLinks.map((item) => [item.key, item])).values()].map((item) => (
            <Link key={item.key} href={item.url} openNewTab>{item.key}: {item.title} · {item.relation}{item.status ? ' · ' + item.status : ''}</Link>
          ))}
        </Stack>
      ) : null}

      {/* Historical Findings List */}
      {findings.length > 0 ? (
        <Stack space="space.100">
          <Heading size="xsmall">{GHOST_LABELS.evidenceHeading(matchCount)}</Heading>
          {findings.map((item) => (
            <Box key={`${item.source}-${item.id}`} xcss={cardStyle}>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="center" spread="space-between">
                  <Link href={item.url} openNewTab>
                    {item.title}{item.evidenceCopies.length ? ' (' + evidenceSpaceLabel(item) + ')' : ''}
                  </Link>
                  <Inline space="space.050">
                    <Lozenge appearance={sourceAppearance(item.source)}>
                      {ghostSourceLabel(item.source)}
                    </Lozenge>
                    <Lozenge appearance={riskAppearance(item.severity)}>
                      {item.severity}
                    </Lozenge>
                  </Inline>
                </Inline>

                {item.evidenceCopies.map((copy) => copy.url ? (
                  <Link key={copy.url} href={copy.url} openNewTab>
                    {'Also available in: ' + evidenceSpaceLabel(copy)}
                  </Link>
                ) : <Text key={copy.id}>{evidenceSpaceLabel(copy)}</Text>)}
                {item.whyFlagged ? <Text>{item.whyFlagged}</Text> : null}
                {!item.whyFlagged && !isDuplicateTitleSnippet(item.title, item.snippet) ? (
                  <Tooltip content={item.fullSnippet || item.snippet}>
                    <Text>{item.snippet}</Text>
                  </Tooltip>
                ) : null}
                {item.contactName ? (
                  <Text>Contact to ask: {item.contactName}{item.contactRole ? ` (${item.contactRole})` : ''}</Text>
                ) : null}
                {item.teamworkGraph?.contributors?.length ? (
                  <Text>Contact / Contributors: {item.teamworkGraph.contributors.join(', ')}</Text>
                ) : null}
                {item.teamworkGraph?.relatedJiraWorkItems?.filter((workItem) => !currentLinkKeys.has(workItem.key)).map((workItem) => (
                  workItem.url
                    ? (
                      <Link key={`${item.id}-${workItem.key}`} href={workItem.url} openNewTab>
                        {relatedWorkLabel(workItem)}
                      </Link>
                    )
                    : <Text key={`${item.id}-${workItem.key}`}>{relatedWorkLabel(workItem)}</Text>
                ))}
                {item.teamworkGraph?.linkedConfluencePages?.map((page) => (
                  page.url
                    ? <Link key={`${item.id}-${page.title}`} href={page.url} openNewTab>Linked Confluence page: {page.title}</Link>
                    : <Text key={`${item.id}-${page.title}`}>Linked Confluence page: {page.title}</Text>
                ))}

                <Inline space="space.050" alignBlock="center" shouldWrap>
                  {item.matchedRisks.slice(0, 4).map((risk) => (
                    <Lozenge key={risk} appearance="removed">
                      {risk}
                    </Lozenge>
                  ))}
                  {item.matchedKeywords.slice(0, 4).map((kw) => (
                    <Lozenge key={kw} appearance="default">
                      {kw}
                    </Lozenge>
                  ))}
                </Inline>
              </Stack>
            </Box>
          ))}
        </Stack>
      ) : null}

      {/* Mitigation Acknowledgement Control */}
      {findings.length > 0 ? (
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Heading size="xsmall">{GHOST_LABELS.mitigationHeading}</Heading>
            {saveError ? <Text>Could not save the note. Your scan is still available. Try saving again.</Text> : null}
            <Textfield
              name="mitigationNote"
              placeholder={GHOST_LABELS.mitigationPlaceholder}
              value={mitigationNote}
              onChange={(e) => setMitigationNote(e.target.value)}
            />
            {mitigationPreview ? (
              <SectionMessage appearance="warning" title="Confirm past-risk change">
                <Text>{issue.key}: {isMitigated ? 'Addressed' : isIgnored ? 'Ignored' : 'Open'} → {mitigationPreview.acknowledged ? 'Addressed' : mitigationPreview.ignored ? 'Ignored' : 'Open'}.</Text>
                <Text>Note: {mitigationPreview.note || 'None'}. No Jira status, release, or due date changes.</Text>
                <Inline space="space.100">
                  <Button onClick={() => setMitigationPreview(null)}>Cancel</Button>
                  <Button appearance="primary" onClick={() => {
                    const preview = mitigationPreview;
                    setMitigationPreview(null);
                    handleSaveMitigation(preview);
                  }}>Confirm past-risk change</Button>
                </Inline>
              </SectionMessage>
            ) : null}
            <Inline space="space.100" shouldWrap>
              <Button
                appearance="primary"
                isLoading={savingMitigation}
                onClick={() => reviewMitigation(true, false)}
              >
                {isMitigated ? GHOST_LABELS.mitigationUpdate : GHOST_LABELS.mitigationSave}
              </Button>
              {!isIgnored ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => reviewMitigation(false, true)}
                >
                  Ignore Warning
                </Button>
              ) : null}
              {isMitigated || isIgnored ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => reviewMitigation(false, false)}
                >
                  {GHOST_LABELS.mitigationReopen}
                </Button>
              ) : null}
            </Inline>
          </Stack>
        </Box>
      ) : null}

      {/* Compact Delay Impact Score at the bottom (only after Past Risk Check) */}
      {blastImpact && blastImpact.affectsCount > 0 ? (
        <Box xcss={cardStyle}>
          <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
            <Inline space="space.075" alignBlock="center">
              <Heading size="xsmall">Delay Impact</Heading>
              <Lozenge appearance={blastImpact.impactTier === 'MAIN' ? 'removed' : 'moved'}>
                {blastImpact.impactTier === 'MAIN'
                  ? `HIGH · Blocks ${blastImpact.affectsCount}`
                  : `MEDIUM · Blocks ${blastImpact.affectsCount}`}
              </Lozenge>
            </Inline>
            <Text color="color.text.subtle">{blastImpact.priorityGuidance}</Text>
          </Inline>
        </Box>
      ) : null}

      {/* Compact Ticket Context Footer */}
      <Inline space="space.150" alignBlock="center">
        <Text>Status: {issue.status}</Text>
        <Text>Release: {issue.fixVersions.join(', ') || 'None assigned'}</Text>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
