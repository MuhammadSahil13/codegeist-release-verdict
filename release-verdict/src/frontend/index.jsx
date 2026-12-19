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
  ghostBanner,
  ghostMatchCount,
  ghostRiskAppearance,
  ghostSourceLabel,
  ghostUnknownReason,
  relatedWorkLabel,
  sourceActionQuestion,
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

  const loadGhost = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke('getGhostAnalysis');
      if (res?.error) {
        setError(res.error);
      } else {
        setData(res);
        setMitigationNote(res?.mitigation?.note || '');
      }
    } catch (err) {
      setError(err?.message || 'Failed to run Ghost analysis.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGhost();
  }, [loadGhost]);

  const handleSaveMitigation = async (acknowledged, ignored = false) => {
    setSavingMitigation(true);
    try {
      const res = await invoke('saveMitigation', {
        acknowledged,
        ignored,
        note: mitigationNote,
      });
      if (res?.error) {
        setError(res.error);
      } else {
        setData((prev) => (prev ? { ...prev, mitigation: res.mitigation } : prev));
      }
    } catch (err) {
      setError(err?.message || 'Failed to save mitigation.');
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
        <Text>{GHOST_LABELS.loading}</Text>
      </Inline>
    );
  }

  if (error) {
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error" title={GHOST_LABELS.scanFailedTitle}>
          <Text>{error}</Text>
        </SectionMessage>
        <Button onClick={loadGhost}>{GHOST_LABELS.retry}</Button>
      </Stack>
    );
  }

  const {
    issue,
    keywords,
    riskLevel,
    headline,
    findings,
    jiraStatus,
    confluenceStatus,
    mitigation,
  } = data;
  const isMitigated = Boolean(mitigation?.acknowledged);
  const isIgnored = Boolean(mitigation?.ignored) && !isMitigated;
  // The same count is used in the headline, the heading, and the dashboard.
  const matchCount = ghostMatchCount(data);
  const banner = ghostBanner({ riskLevel, acknowledged: isMitigated || isIgnored });
  const goNoGo = isMitigated || isIgnored
    ? { label: 'GO AHEAD', appearance: 'success' }
    : riskLevel === 'HIGH'
      ? { label: 'HOLD — RESOLVE FIRST', appearance: 'removed' }
      : riskLevel === 'MEDIUM'
        ? { label: 'REVIEW BEFORE SHIPPING', appearance: 'moved' }
        : riskLevel === 'LOW'
          ? { label: 'GO AHEAD', appearance: 'success' }
          : { label: 'CHECK SOURCES', appearance: 'default' };

  return (
    <Stack space="space.200">
      {/* Header Row */}
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="small">{GHOST_LABELS.title}</Heading>
          <Lozenge appearance={goNoGo.appearance}>{goNoGo.label}</Lozenge>
          {riskLevel === 'UNKNOWN' && !isMitigated && !isIgnored ? (
            <Tooltip content={ghostUnknownReason({ jiraStatus, confluenceStatus })}>
              <Lozenge appearance={riskAppearance(riskLevel)}>{`${riskLevel} HISTORICAL RISK`}</Lozenge>
            </Tooltip>
          ) : (
            <Lozenge appearance={isMitigated ? 'success' : isIgnored ? 'default' : riskAppearance(riskLevel)}>
              {isMitigated ? GHOST_LABELS.mitigatedBadge : isIgnored ? 'IGNORED BY DEVELOPER' : `${riskLevel} HISTORICAL RISK`}
            </Lozenge>
          )}
        </Inline>
        <Button appearance="subtle" onClick={loadGhost}>
          {GHOST_LABELS.rescan}
        </Button>
      </Inline>

      <Text color="color.text.subtle">{GHOST_LABELS.explainer}</Text>

      {/* Primary Warning / All-Clear Banner */}
      <SectionMessage
        appearance={banner.appearance}
        title={isIgnored ? 'Warning ignored by developer' : banner.title}
      >
        <Text>{headline}</Text>
        {(isMitigated || isIgnored) && mitigation?.note ? (
          <Text>{GHOST_LABELS.mitigationNoteLine(mitigation.note)}</Text>
        ) : null}
      </SectionMessage>
      {/* Confluence status hint if user hasn't consented Confluence yet */}
      {confluenceStatus !== 'ok' ? (
        <SectionMessage appearance="information" title="Confluence history not connected yet">
          <Text>
            Confluence search returned ({confluenceStatus}). Check Confluence access and retry
            before treating a low-risk result as complete.
          </Text>
        </SectionMessage>
      ) : null}
      {jiraStatus !== 'ok' ? (
        <SectionMessage appearance="information" title="Jira history scan is incomplete">
          <Text>
            Jira historical search returned ({jiraStatus}). Review available Confluence findings
            and retry before treating a low-risk result as complete.
          </Text>
        </SectionMessage>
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
                    {item.title}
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

                <Text>{sourceActionQuestion(item.source)}</Text>

                {!isDuplicateTitleSnippet(item.title, item.snippet) ? (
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
                {item.teamworkGraph?.relatedJiraWorkItems?.map((workItem) => (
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
            <Textfield
              name="mitigationNote"
              placeholder={GHOST_LABELS.mitigationPlaceholder}
              value={mitigationNote}
              onChange={(e) => setMitigationNote(e.target.value)}
            />
            <Inline space="space.100" shouldWrap>
              <Button
                appearance="primary"
                isLoading={savingMitigation}
                onClick={() => handleSaveMitigation(true, false)}
              >
                {isMitigated ? GHOST_LABELS.mitigationUpdate : GHOST_LABELS.mitigationSave}
              </Button>
              {!isIgnored ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => handleSaveMitigation(false, true)}
                >
                  Ignore Warning
                </Button>
              ) : null}
              {isMitigated || isIgnored ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => handleSaveMitigation(false, false)}
                >
                  {GHOST_LABELS.mitigationReopen}
                </Button>
              ) : null}
            </Inline>
          </Stack>
        </Box>
      ) : null}

      {/* Compact Ticket Context Footer */}
      <Inline space="space.150" alignBlock="center">
        <Text>Status: {issue.status}</Text>
        <Text>Fix Version: {issue.fixVersions.join(', ') || 'None'}</Text>
        <Text>Linked: {issue.linkedIssuesCount}</Text>
        <Text>Keywords: {keywords.slice(0, 5).join(', ') || 'None'}</Text>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
