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
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { countLabel } from '../text.mjs';

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  borderRadius: 'border.radius.100',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

const skeletonLine = (width) => xcss({
  backgroundColor: 'color.background.neutral',
  borderRadius: 'border.radius.100',
  height: '14px',
  width,
});
const skeletonLong = skeletonLine('100%');
const skeletonMedium = skeletonLine('72%');
const skeletonShort = skeletonLine('45%');

const riskAppearance = (level) => {
  if (level === 'HIGH') return 'removed';
  if (level === 'MEDIUM') return 'moved';
  if (level === 'UNKNOWN') return 'inprogress';
  return 'success';
};

const sourceAppearance = (source) => {
  if (source === 'VERDICT') return 'new';
  if (source === 'CONFLUENCE') return 'inprogress';
  return 'default';
};

// Every related Jira link names who owns it; a missing owner is stated, not hidden.
const relatedWorkLabel = (workItem) => {
  const owner = `Assignee: ${workItem.assignee || 'Unassigned'}`;
  const reporter = workItem.reporter ? ` | Reporter: ${workItem.reporter}` : '';
  return `Related Jira work: ${workItem.key} | ${workItem.summary} | ${owner}${reporter}`;
};

const sourceLabel = (source) => {
  if (source === 'VERDICT') return 'Prior Verdict';
  if (source === 'CONFLUENCE') return 'Confluence';
  return 'Past Jira Ticket';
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

  const handleSaveMitigation = async (acknowledged) => {
    setSavingMitigation(true);
    try {
      const res = await invoke('saveMitigation', {
        acknowledged,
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
  // show a skeleton together with an explanatory message.
  if (loading || (!data && !error)) {
    return (
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Ghost of Projects Past is scanning Jira history &amp; Confluence...</Text>
        </Inline>
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Box xcss={skeletonShort} />
            <Box xcss={skeletonMedium} />
            <Box xcss={skeletonLong} />
          </Stack>
        </Box>
      </Stack>
    );
  }

  if (error) {
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error" title="Ghost Scan Error">
          <Text>{error}</Text>
        </SectionMessage>
        <Button onClick={loadGhost}>Retry Scan</Button>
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
    teamworkGraph,
    mitigation,
  } = data;
  const isMitigated = Boolean(mitigation?.acknowledged);
  // The same count is used in the headline, the heading, and the dashboard.
  const matchCount = data.findingsCount ?? findings.length;

  return (
    <Stack space="space.200">
      {/* Header Row */}
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <Heading size="small">Ghost of Projects Past</Heading>
          <Lozenge appearance={isMitigated ? 'success' : riskAppearance(riskLevel)}>
            {isMitigated ? 'MITIGATED' : `${riskLevel} HISTORICAL RISK`}
          </Lozenge>
        </Inline>
        <Button appearance="subtle" onClick={loadGhost}>
          Re-scan
        </Button>
      </Inline>

      {/* Primary Warning / All-Clear Banner */}
      <SectionMessage
        appearance={
          isMitigated
            ? 'success'
            : riskLevel === 'HIGH'
              ? 'error'
              : riskLevel === 'MEDIUM'
                ? 'warning'
                : riskLevel === 'LOW' ? 'confirmation' : 'information'
        }
        title={
          isMitigated
            ? 'Historical risk acknowledged'
            : riskLevel === 'LOW'
              ? 'No past incident red flags detected'
              : riskLevel === 'UNKNOWN'
                ? 'Historical scan is incomplete'
                : 'Potential repeat mistake detected'
        }
      >
        <Text>{headline}</Text>
        <Text>Historical matches are evidence to review, not proof that the current work is affected.</Text>
        {isMitigated && mitigation?.note ? (
          <Text>Mitigation note: {mitigation.note}</Text>
        ) : null}
      </SectionMessage>
      <SectionMessage
        appearance={teamworkGraph?.status === 'ready' ? 'information' : 'warning'}
        title={teamworkGraph?.status === 'ready'
          ? 'Teamwork Graph enrichment is available'
          : teamworkGraph?.status === 'partial'
            ? 'Teamwork Graph enrichment is partial'
            : 'Teamwork Graph unavailable'}
      >
        <Text>
          {teamworkGraph?.status === 'ready'
            ? `${countLabel(teamworkGraph.sourceCount, 'related graph source')} loaded.`
            : `${countLabel(teamworkGraph?.sourceCount || 0, 'related graph source')} loaded${teamworkGraph?.reason ? ` (${teamworkGraph.reason.replace(/\.$/, '')})` : ''}. Jira and Confluence REST results remain available.`}
        </Text>
      </SectionMessage>
      {teamworkGraph?.errors?.map((message) => (
        <SectionMessage key={message} appearance="warning" title="Teamwork Graph query warning">
          <Text>{message}</Text>
        </SectionMessage>
      ))}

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
          <Heading size="xsmall">{`Evidence to review (${matchCount})`}</Heading>
          {findings.map((item) => (
            <Box key={`${item.source}-${item.id}`} xcss={cardStyle}>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="center" spread="space-between">
                  <Link href={item.url} openNewTab>
                    {item.title}
                  </Link>
                  <Inline space="space.050">
                    <Lozenge appearance={sourceAppearance(item.source)}>
                      {sourceLabel(item.source)}
                    </Lozenge>
                    <Lozenge appearance={riskAppearance(item.severity)}>
                      {item.severity}
                    </Lozenge>
                  </Inline>
                </Inline>

                <Text>{item.snippet}</Text>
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
                {item.teamworkGraph?.contributors?.length ? (
                  <Text>Contributors: {item.teamworkGraph.contributors.join(', ')}</Text>
                ) : null}

                <Inline space="space.050" alignBlock="center">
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
            <Heading size="xsmall">Developer Mitigation Check</Heading>
            <Textfield
              name="mitigationNote"
              placeholder="Describe the mitigation and link to its verification evidence"
              value={mitigationNote}
              onChange={(e) => setMitigationNote(e.target.value)}
            />
            <Inline space="space.100">
              <Button
                appearance="primary"
                isLoading={savingMitigation}
                onClick={() => handleSaveMitigation(true)}
              >
                {isMitigated ? 'Update Mitigation Note' : 'Mark Risk Addressed'}
              </Button>
              {isMitigated ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => handleSaveMitigation(false)}
                >
                  Re-open Warning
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
