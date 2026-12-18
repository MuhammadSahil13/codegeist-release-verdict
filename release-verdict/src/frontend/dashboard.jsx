import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Icon,
  Inline,
  Label,
  Link,
  Lozenge,
  Pressable,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  Tooltip,
  xcss,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import {
  buildReleaseHistoryProgress,
  evidenceStatus,
  historicalRiskReason,
  prioritizeHistoricalIssueKeys,
  reusableHistoryRecords,
  scanHistoricalIssuesInBatches,
} from '../dashboard/history.mjs';
import { historicalFindingsForCourtroom, buildCourtroomCases } from '../courtroom/logic.mjs';
import { courtroomRiskBadge } from '../dashboard/risk.mjs';
import {
  blastCountLabels,
  blastStoryRisk,
  dashboardVersionSelection,
  defaultSpaceKey,
  ghostStoryRisk,
  releaseFeedState,
  releaseRiskSentence,
  spaceOptionLabel,
  toolsStoryRisk,
} from '../dashboard/presentation.mjs';
import { countLabel } from '../text.mjs';
import { BlastRadiusPanel } from './blast-radius';
import { EvidenceNotice } from './evidence';

const panelStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

const storyButtonStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.100',
  width: '112px',
  maxWidth: '100%',
  ':hover': {
    backgroundColor: 'color.background.neutral.subtle.hovered',
  },
  ':active': {
    backgroundColor: 'color.background.neutral.subtle.pressed',
  },
});

const storyOuterRingStyle = xcss({
  backgroundColor: 'color.background.accent.purple.subtle',
  borderRadius: 'radius.full',
  padding: 'space.025',
  width: '56px',
  height: '56px',
});

const storyInnerRingStyle = xcss({
  backgroundColor: 'color.background.accent.blue.subtle',
  borderRadius: 'radius.full',
  padding: 'space.025',
  width: '100%',
  height: '100%',
});

const storyCenterStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderRadius: 'radius.full',
  padding: 'space.100',
  textAlign: 'center',
  width: '100%',
  height: '100%',
});

const riskDotStyle = xcss({
  borderRadius: 'radius.full',
  width: '8px',
  height: '8px',
});

const skeletonLineStyle = xcss({
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  height: '14px',
  width: '100%',
});

const skeletonMediumLineStyle = xcss({
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  height: '14px',
  width: '72%',
});

const skeletonShortLineStyle = xcss({
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  height: '14px',
  width: '45%',
});

const alertCountSkeletonStyle = xcss({
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.small',
  height: '12px',
  width: '20px',
});

const moduleCards = [
  {
    id: 'butterfly',
    title: 'Butterfly Effect',
    name: 'Blast Radius',
    glyph: 'project',
  },
  {
    id: 'ghost',
    title: 'Ghost of Projects Past',
    name: 'Historical Risk',
    glyph: 'warning',
  },
  {
    id: 'courtroom',
    title: 'Ticket Courtroom',
    name: 'Ship or Delay',
    glyph: 'release',
  },
  {
    id: 'judge-tools',
    title: 'MCP + Seeder',
    name: 'Judge Tools',
    glyph: 'tools',
  },
];

const listOption = (label, value) => ({ label, value });

function riskAppearance(level) {
  if (level === 'LOADING') return 'default';
  if (level === 'HIGH') return 'removed';
  if (level === 'MEDIUM') return 'warning';
  if (level === 'UNKNOWN') return 'inprogress';
  return 'success';
}

function riskDotColor(level) {
  if (level === 'LOADING') return 'color.background.neutral';
  if (level === 'HIGH') return 'color.background.accent.red.bolder';
  if (level === 'MEDIUM' || level === 'UNKNOWN') return 'color.background.accent.orange.bolder';
  return 'color.background.accent.green.bolder';
}

function StoryRing({ glyph }) {
  return (
    <Box xcss={storyOuterRingStyle}>
      <Box xcss={storyInnerRingStyle}>
        <Box xcss={storyCenterStyle}>
          <Icon glyph={glyph} label="" size="medium" />
        </Box>
      </Box>
    </Box>
  );
}

function FeedSkeleton() {
  return (
    <Stack space="space.100">
      {[0, 1, 2].map((item) => (
        <Box key={`feed-skeleton-${item}`} xcss={panelStyle}>
          <Stack space="space.100">
            <Box backgroundColor="color.background.neutral.subtle" xcss={skeletonShortLineStyle} />
            <Box backgroundColor="color.background.neutral.subtle" xcss={skeletonMediumLineStyle} />
            <Box backgroundColor="color.background.neutral.subtle" xcss={skeletonLineStyle} />
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

function formatRefreshTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
}

function historicalStatus(contract, loading, evidence) {
  if (evidence?.state === 'scanning' && evidence.progressLabel) return evidence.progressLabel;
  if (loading) return 'Scanning release history...';
  if (!contract || contract.status === 'unavailable') return 'HistoricalRisk unavailable';
  if (contract.status === 'empty') return 'No release issues to scan';
  const highest = contract.highestRisk;
  if (!highest) return contract.status === 'partial'
    ? 'Historical scan incomplete'
    : 'No historical matches returned';
  const coverage = `${contract.scannedCount}/${contract.requestedCount} issues`;
  const level = contract.status === 'partial' && highest.riskLevel === 'LOW'
    ? 'UNKNOWN'
    : highest.riskLevel;
  return `${level} | ${highest.issueKey} | ${coverage}`;
}

function verdictStatus(verdict, loading, doneCount, releaseCount) {
  if (loading) return `${doneCount}/${releaseCount} Done | checking Confluence`;
  if (verdict?.status === 'saved') return `Verdict saved | ${verdict.title}`;
  if (verdict?.status === 'unavailable') return `${doneCount}/${releaseCount} Done | Confluence unavailable`;
  if (verdict?.status === 'no-release') return `${doneCount}/${releaseCount} Done | select a release`;
  return `${doneCount}/${releaseCount} Done | verdict pending`;
}

function HistoricalRiskPanel({ contract, loading, siteUrl, evidence }) {
  if (loading) return <EvidenceNotice evidence={evidence} />;

  if (!contract || contract.status === 'unavailable') {
    const message = contract?.errors?.[0]?.message || 'The HistoricalRisk provider is not ready.';
    return (
      <Stack space="space.100">
        <SectionMessage appearance="information" title="HistoricalRisk is unavailable">
          <Text>
            {message} The issue-level Ghost panel remains available on Jira tickets.
            Historical matches are evidence to review, not proof that the current work is affected.
          </Text>
        </SectionMessage>
        <Text color="color.text.subtle">
          Teamwork Graph related work is unavailable; historical results are not inferred from empty graph results.
        </Text>
      </Stack>
    );
  }

  if (contract.status === 'empty') {
    return <Text>No Jira issues are in the selected release.</Text>;
  }
  const highestRiskLevel = contract.status === 'partial' && contract.highestRisk?.riskLevel === 'LOW'
    ? 'UNKNOWN'
    : contract.highestRisk?.riskLevel;

  return (
    <Stack space="space.150">
      <EvidenceNotice evidence={evidence} title="Historical scan is partial" />
      {/* Graph enrichment is extra context, not evidence: a quiet line, never a partial-evidence warning. */}
      <Text color="color.text.subtle">
        {contract.teamworkGraphStatus === 'ready'
          ? contract.teamworkGraphSourceCount
            ? `Teamwork Graph: ${countLabel(contract.teamworkGraphSourceCount, 'related source')} loaded.`
            : 'Teamwork Graph: no related sources were needed for the current matches.'
          : `Teamwork Graph related work unavailable (${contract.teamworkGraphErrors?.join('; ') || 'no related sources were returned'}). Jira and Confluence history is unaffected.`}
        {' '}Historical matches are evidence to review, not proof that the current work is affected.
      </Text>
      {contract.highestRisk ? (
        <Box xcss={panelStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Tooltip content={highestRiskLevel === 'UNKNOWN' ? historicalRiskReason(contract) : contract.highestRisk.riskLevel}>
                <Lozenge appearance={riskAppearance(highestRiskLevel)}>
                  {highestRiskLevel} HISTORICAL RISK
                </Lozenge>
              </Tooltip>
              <Link
                href={`${siteUrl}/browse/${encodeURIComponent(contract.highestRisk.issueKey)}`}
                openNewTab
              >
                {contract.highestRisk.issueKey}: {contract.highestRisk.summary}
              </Link>
            </Inline>
            <Text>{contract.highestRisk.headline}</Text>
          </Stack>
        </Box>
      ) : null}
      {contract.scans.map((scan) => (
        <Box key={scan.issueKey} xcss={panelStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Link href={`${siteUrl}/browse/${encodeURIComponent(scan.issueKey)}`} openNewTab>
                {scan.issueKey}: {scan.summary}
              </Link>
              {scan.riskLevel === 'UNKNOWN' ? (
                <Tooltip content={historicalRiskReason({
                  status: 'partial',
                  requestedCount: 1,
                  scannedCount: 1,
                  scans: [scan],
                })}>
                  <Lozenge appearance={riskAppearance(scan.riskLevel)}>{scan.riskLevel}</Lozenge>
                </Tooltip>
              ) : <Lozenge appearance={riskAppearance(scan.riskLevel)}>{scan.riskLevel}</Lozenge>}
              <Text>{countLabel(scan.findingsCount, 'historical match', 'historical matches')}</Text>
            </Inline>
            {scan.findings.map((finding) => (
              <Inline key={`${scan.issueKey}-${finding.id}`} space="space.100" shouldWrap>
                {finding.url
                  ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                  : <Text>{finding.title}</Text>}
                <Tooltip content={finding.fullSnippet || finding.snippet}>
                  <Text>{finding.snippet}</Text>
                </Tooltip>
                {finding.teamworkGraph?.relatedJiraWorkItems?.map((item) => (
                  item.url
                    ? (
                      <Link key={`${scan.issueKey}-${item.key}`} href={item.url} openNewTab>
                        {`Related Jira work: ${item.key} | ${item.summary} | Assignee: ${item.assignee || 'Unassigned'}`}
                      </Link>
                    )
                    : <Text key={`${scan.issueKey}-${item.key}`}>{`Related Jira work: ${item.key} | ${item.summary} | Assignee: ${item.assignee || 'Unassigned'}`}</Text>
                ))}
                {finding.teamworkGraph?.linkedConfluencePages?.map((page) => (
                  page.url
                    ? <Link key={`${scan.issueKey}-${page.title}`} href={page.url} openNewTab>Linked Confluence page: {page.title}</Link>
                    : <Text key={`${scan.issueKey}-${page.title}`}>Linked Confluence page: {page.title}</Text>
                ))}
                {finding.teamworkGraph?.contributors?.length ? (
                  <Text>Contributors: {finding.teamworkGraph.contributors.join(', ')}</Text>
                ) : null}
              </Inline>
            ))}
            {scan.confluenceStatus !== 'ok' ? (
              <Text>Confluence results incomplete: {scan.confluenceStatus}</Text>
            ) : null}
            {scan.jiraStatus !== 'ok' ? (
              <Text>Jira history results incomplete: {scan.jiraStatus}</Text>
            ) : null}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

function CourtroomPanel({
  projectKey,
  versionId,
  graph,
  blast,
  historicalRisk,
  historyLoading,
  doneCount,
  releaseCount,
  verdict,
  siteUrl,
  evidence,
}) {
  const [spaces, setSpaces] = useState([]);
  const [spaceKey, setSpaceKey] = useState('');
  const [decision, setDecision] = useState('Delay Release');
  const [targetDate, setTargetDate] = useState('');
  const [rationale, setRationale] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedPage, setSavedPage] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    invoke('listCourtroomSpaces').then((availableSpaces) => {
      if (!active) return;
      if (availableSpaces?.error) {
        setError(availableSpaces.error);
        setSpaces([]);
      } else {
        setSpaces(availableSpaces);
        setSpaceKey((current) => current || defaultSpaceKey(availableSpaces));
      }
    }).catch((loadError) => {
      if (active) setError(loadError?.message || 'Could not load Courtroom data.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const history = historicalFindingsForCourtroom(historicalRisk);
  const snapshot = graph && blast
    ? {
      graph,
      blast,
      history,
      historicalRisk,
      cases: buildCourtroomCases({ graph, blast, history }),
    }
    : null;

  const submitVerdict = async () => {
    setSaving(true);
    setError('');
    setSavedPage(null);
    try {
      const result = await invoke('saveCourtroomVerdict', {
        projectKey,
        versionId,
        historicalRisk,
        verdict: decision,
        targetDate,
        rationale,
        spaceKey,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (result?.error) throw new Error(result.error);
      setSavedPage(result);
    } catch (saveError) {
      setError(saveError?.message || 'Could not save the Confluence verdict.');
    } finally {
      setSaving(false);
    }
  };

  const shipCase = snapshot?.cases?.shipCase || [];
  const dontShipCase = snapshot?.cases?.dontShipCase || [];
  const historicalFindings = [
    ...(snapshot?.history?.jiraFindings || []),
    ...(snapshot?.history?.confluenceFindings || []),
  ];

  return (
    <Stack space="space.150">
      {verdict.status === 'saved' && verdict.url ? (
        <SectionMessage appearance="information" title="Latest saved release verdict">
          <Link href={verdict.url} openNewTab>{verdict.title}</Link>
        </SectionMessage>
      ) : null}
      {loading ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading Confluence spaces...</Text>
        </Inline>
      ) : null}
      <EvidenceNotice evidence={evidence} />
      {error ? (
        <SectionMessage appearance="error" title="Courtroom could not complete this action">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      {snapshot ? (
        <>
          <Inline space="space.150" shouldWrap>
            <Box xcss={panelStyle}>
              <Stack space="space.100">
                <Heading size="small">Ship case</Heading>
                {shipCase.length
                  ? shipCase.map((item, index) => <Text key={`ship-${index}`}>{item}</Text>)
                  : <Text>No positive evidence is available from the connected sources yet.</Text>}
              </Stack>
            </Box>
            <Box xcss={panelStyle}>
              <Stack space="space.100">
                <Heading size="small">Don&apos;t ship case</Heading>
                {dontShipCase.length
                  ? dontShipCase.map((item, index) => <Text key={`delay-${index}`}>{item}</Text>)
                  : <Text>No blocking evidence was found in the connected sources.</Text>}
              </Stack>
            </Box>
          </Inline>
          {(snapshot?.cases?.caveats || []).length ? (
            <Stack space="space.050">
              {snapshot.cases.caveats.map((item) => <Text key={item} color="color.text.subtle">{item}</Text>)}
            </Stack>
          ) : null}
          <Box xcss={panelStyle}>
            <Stack space="space.100">
              <Heading size="small">Historical evidence</Heading>
              {historicalFindings.length ? historicalFindings.map((finding) => (
                <Inline key={`${finding.source}-${finding.id}`} space="space.100" shouldWrap>
                  {finding.url
                    ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                    : <Text>{finding.title}</Text>}
                  <Lozenge appearance={riskAppearance(finding.severity)}>{finding.severity}</Lozenge>
                  <Tooltip content={finding.fullSnippet || finding.snippet}>
                    <Text>{finding.snippet}</Text>
                  </Tooltip>
                </Inline>
              )) : historyLoading
                ? <Text>Historical evidence is still being scanned.</Text>
                : evidence?.state === 'partial'
                  ? <Text>The historical scan was incomplete; review the warning above before treating this as a clean result.</Text>
                  : historicalRisk?.status === 'unavailable'
                    ? <Text>Historical evidence is unavailable; this is not a no-match result.</Text>
                    : <Text>No matching historical evidence was returned.</Text>}
            </Stack>
          </Box>
          <Box xcss={panelStyle}>
            <Stack space="space.150">
              <Heading size="small">Record the release decision</Heading>
              <Select
                inputId="courtroom-decision"
                options={[
                  listOption('Approve Release', 'Approve Release'),
                  listOption('Delay Release', 'Delay Release'),
                  listOption('Ship with Conditions', 'Ship with Conditions'),
                ]}
                value={listOption(decision, decision)}
                onChange={(option) => setDecision(option?.value || 'Delay Release')}
              />
              <Label labelFor="courtroom-space">Confluence space</Label>
              <Select
                inputId="courtroom-space"
                options={spaces.map((space) => listOption(spaceOptionLabel(space), space.key))}
                value={spaces.find((space) => space.key === spaceKey)
                  ? listOption(spaceOptionLabel(spaces.find((space) => space.key === spaceKey)), spaceKey)
                  : null}
                onChange={(option) => setSpaceKey(option?.value || '')}
              />
              <Textfield
                label="Target date or shipping conditions"
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
                placeholder="For example, Delay to Monday"
              />
              <Textfield
                label="Rationale"
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
                placeholder="Explain the decision and required mitigations"
              />
              <Button
                appearance="primary"
                isDisabled={saving || loading || historyLoading || !historicalRisk
                  || historicalRisk.status === 'scanning' || !spaceKey || !rationale.trim()}
                onClick={submitVerdict}
              >
                {saving ? 'Saving verdict...' : 'Save verdict to Confluence'}
              </Button>
            </Stack>
          </Box>
        </>
      ) : !loading && !error ? (
        <Text>{doneCount} of {releaseCount} selected Jira issues are Done. Refresh evidence to continue.</Text>
      ) : null}
      {savedPage ? (
        <SectionMessage appearance="success" title="Verdict saved to Confluence">
          {savedPage.pageUrl
            ? <Link href={savedPage.pageUrl} openNewTab>{savedPage.title}</Link>
            : <Text>{savedPage.title}</Text>}
        </SectionMessage>
      ) : null}
      {blast?.findings ? (
        <Text>{`${releaseRiskSentence(snapshot?.cases?.riskLevel || blast.findings.riskLevel)} Evidence is rebuilt when saving.`}</Text>
      ) : null}
      {siteUrl ? <Text>Verdict pages are created in the selected accessible Confluence space.</Text> : null}
    </Stack>
  );
}

function JudgeToolsPanel({ graph, projectKey, siteUrl, doneCount, releaseCount }) {
  const [spaces, setSpaces] = useState([]);
  const [spaceKey, setSpaceKey] = useState('');
  const [loadingSpaces, setLoadingSpaces] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState('');
  const [seedResult, setSeedResult] = useState(null);

  useEffect(() => {
    let active = true;
    invoke('listCourtroomSpaces').then((result) => {
      if (!active) return;
      if (result?.error) throw new Error(result.error);
      setSpaces(result);
      setSpaceKey(defaultSpaceKey(result));
    }).catch((error) => {
      if (active) setSeedError(error?.message || 'Could not load Confluence spaces.');
    }).finally(() => {
      if (active) setLoadingSpaces(false);
    });
    return () => { active = false; };
  }, []);

  const seedScenario = async () => {
    setSeeding(true);
    setSeedError('');
    setSeedResult(null);
    try {
      const result = await invoke('seedShoppingScenario', { projectKey, spaceKey });
      if (result?.error) throw new Error(result.error);
      setSeedResult(result);
    } catch (error) {
      setSeedError(error?.message || 'Could not seed the Shopping App scenario.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <Stack space="space.150">
      <SectionMessage appearance="warning" title="Demo data is created only when you choose to seed">
        <Text>
          This creates any missing sample Jira issues and Confluence pages in the selected
          development project and space. Existing marked sample records are reused.
        </Text>
      </SectionMessage>
      <Stack space="space.100">
        <Heading size="small">Judge seeder</Heading>
        <Text>Shopping App v2.0: 20 linked Jira issues and three incident/launch pages.</Text>
        <Label labelFor="seeder-space">Confluence space</Label>
        <Select
          inputId="seeder-space"
          isDisabled={loadingSpaces || !spaces.length}
          placeholder={loadingSpaces ? 'Loading Confluence spaces...' : 'Choose a Confluence space'}
          options={spaces.map((space) => listOption(spaceOptionLabel(space), space.key))}
          value={spaces.find((space) => space.key === spaceKey)
            ? listOption(spaceOptionLabel(spaces.find((space) => space.key === spaceKey)), spaceKey)
            : null}
          onChange={(option) => setSpaceKey(option?.value || '')}
        />
        <Button
          appearance="primary"
          isDisabled={loadingSpaces || seeding || !spaceKey || !projectKey}
          onClick={seedScenario}
        >
          {seeding ? 'Creating sample scenario...' : 'Seed Sample Scenario (Shopping App v2.0)'}
        </Button>
      </Stack>
      {seedError ? (
        <SectionMessage appearance="error" title="Seeder could not complete">
          <Text>{seedError}</Text>
        </SectionMessage>
      ) : null}
      {seedResult ? (
        <SectionMessage appearance="success" title="Shopping App sample scenario is ready">
          <Text>
            Created {seedResult.createdIssues} Jira issues and {seedResult.createdPages} Confluence
            pages; reused {seedResult.existingIssues} existing marked issues.
          </Text>
        </SectionMessage>
      ) : null}
      <SectionMessage appearance="information" title="Read-only MCP release tools">
        <Text>
          Rovo MCP exposes check_release_readiness and get_historical_risks. Third-party MCP access
          must be enabled per app installation in Atlassian Administration before clients can connect.
        </Text>
      </SectionMessage>
      {graph?.computedAt ? (
        <Text>
          Live Jira snapshot: {new Date(graph.computedAt).toLocaleString()}.
          Current selection: {releaseCount} issue(s), {doneCount} Done.
          {siteUrl ? ` Site: ${siteUrl}` : ''}
        </Text>
      ) : null}
    </Stack>
  );
}

function Dashboard() {
  const [projectKey, setProjectKey] = useState('');
  const [versions, setVersions] = useState([]);
  const [versionId, setVersionId] = useState('');
  const [graph, setGraph] = useState(null);
  const [historicalRisk, setHistoricalRisk] = useState(null);
  const [verdict, setVerdict] = useState({ status: 'no-release', title: '', url: '' });
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [verdictLoading, setVerdictLoading] = useState(false);
  const [error, setError] = useState('');
  const [activePanel, setActivePanel] = useState('');
  const requestSequence = useRef(0);
  const historyCache = useRef(new Map());

  const loadProject = useCallback(async (key, selectedVersionId, forceHistoryRefresh = false) => {
    const requestId = ++requestSequence.current;
    setProjectKey(key);
    setLoading(true);
    setError('');
    setGraph(null);
    setHistoricalRisk(null);
    setVerdict({ status: 'no-release', title: '', url: '' });
    setHistoryLoading(false);
    setVerdictLoading(false);

    try {
      const availableVersions = await invoke('listBlastRadiusVersions', { projectKey: key });
      if (requestId !== requestSequence.current) return;
      const selectedId = dashboardVersionSelection(availableVersions, selectedVersionId);
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const currentGraph = await invoke('loadBlastRadius', {
        projectKey: key,
        versionId: selectedId,
        timeZone,
      });
      if (requestId !== requestSequence.current) return;
      if (currentGraph?.error) throw new Error(currentGraph.error);

      setVersions(availableVersions);
      setVersionId(selectedId);
      setGraph(currentGraph);
      setLoading(false);

      const issueKeys = currentGraph.nodes
        .filter((issue) => issue.inRelease)
        .map((issue) => issue.key);
      const currentBlast = computeBlastRadius(currentGraph);
      const selectionKey = `${selectedId}|${currentGraph.fixVersion || ''}|${[...issueKeys].sort().join(',')}`;
      const cacheKey = (issueKey) => `${selectionKey}|${issueKey}`;
      // Only successful scans are reused; a failed one is retried on this load.
      const previouslyCached = new Map(issueKeys
        .map((issueKey) => [issueKey, historyCache.current.get(cacheKey(issueKey))])
        .filter(([, result]) => reusableHistoryRecords([result]).length));
      const orderedKeys = prioritizeHistoricalIssueKeys(issueKeys, currentBlast, previouslyCached);
      if (forceHistoryRefresh) {
        issueKeys.forEach((issueKey) => historyCache.current.delete(cacheKey(issueKey)));
      }
      const selectionCache = new Map(forceHistoryRefresh ? [] : previouslyCached);
      const needsScan = forceHistoryRefresh || orderedKeys.some((issueKey) => !selectionCache.has(issueKey));
      setHistoricalRisk(buildReleaseHistoryProgress(
        [...selectionCache.values()], issueKeys.length, selectionCache.size,
      ));
      setHistoryLoading(needsScan);
      setVerdictLoading(true);
      const verdictRequest = invoke('getSavedReleaseVerdict', {
        projectKey: key,
        fixVersion: currentGraph.fixVersion || '',
      }).catch((requestError) => ({
        status: 'unavailable',
        message: requestError?.message || 'Confluence verdict lookup failed.',
        title: '',
        url: '',
        lastModified: null,
      }));

      const historyRecords = await scanHistoricalIssuesInBatches(orderedKeys, {
        cache: selectionCache,
        scanIssue: async (issueKey) => {
          const response = await invoke('getReleaseHistoricalRisk', {
            issueKeys: [issueKey],
            releaseIssueKeys: issueKeys,
            versionName: currentGraph.fixVersion || '',
          });
          const scan = response?.scans?.find((item) => item.issueKey === issueKey);
          if (scan) return { scan };
          const failure = response?.errors?.find((item) => item.issueKey === issueKey);
          return {
            error: failure?.message || response?.errors?.[0]?.message
              || 'HistoricalRisk provider returned no scan result.',
          };
        },
        onProgress: (records) => {
          if (requestId !== requestSequence.current) return;
          records.forEach((record) => historyCache.current.set(cacheKey(record.issueKey), record));
          setHistoricalRisk(buildReleaseHistoryProgress(records, issueKeys.length, records.length));
        },
        shouldContinue: () => requestId === requestSequence.current,
      });

      if (requestId !== requestSequence.current) return;
      setHistoricalRisk(buildReleaseHistoryProgress(
        historyRecords, issueKeys.length, historyRecords.length,
      ));
      setHistoryLoading(false);
      const verdictResult = await verdictRequest;
      if (requestId !== requestSequence.current) return;
      setVerdict(verdictResult);
      setVerdictLoading(false);
    } catch (requestError) {
      if (requestId === requestSequence.current) {
        setError(requestError?.message || 'Could not load live Jira release data.');
        setLoading(false);
        setHistoryLoading(false);
        setVerdictLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    view.getContext()
      .then((context) => {
        if (!active) return;
        const key = context.extension?.project?.key;
        if (!key) {
          setLoading(false);
          setError('No Jira project was found in the current page context.');
          return;
        }
        loadProject(key);
      })
      .catch((contextError) => {
        if (active) {
          setLoading(false);
          setError(contextError?.message || 'Could not read the Jira project context.');
        }
      });
    return () => {
      active = false;
      requestSequence.current += 1;
    };
  }, [loadProject]);

  const blast = useMemo(() => graph ? computeBlastRadius(graph) : null, [graph]);
  const releaseIssues = graph?.nodes.filter((issue) => issue.inRelease) || [];
  const releaseCount = graph?.releaseCount || 0;
  const doneCount = releaseIssues.filter((issue) => issue.done).length;
  const selectedVersion = versions.find((version) => version.id === versionId)?.name
    || 'All project issues';
  const refreshedAt = formatRefreshTime(graph?.computedAt);
  const siteUrl = graph?.siteUrl || '';

  const ghostFindingsBySource = new Map();
  (historicalRisk?.scans || []).forEach((scan) => {
    (scan.findings || []).forEach((finding) => {
      const sourceKey = `${finding.source}:${finding.id}`;
      if (!ghostFindingsBySource.has(sourceKey)) {
        ghostFindingsBySource.set(sourceKey, { ...finding, issueKey: scan.issueKey });
      }
    });
  });
  const ghostFindings = [...ghostFindingsBySource.values()];
  const feedItems = [
    ...(blast?.findings.activeBlockers || []).map((blocker) => ({
      id: `blocker-${blocker.key}`,
      module: 'butterfly',
      priority: 3,
      title: `Overdue blocker: ${blocker.key}`,
      detail: `${blocker.summary} is ${blocker.daysLate} day(s) late and blocks ${blocker.blocks.join(', ')}.`,
      issueKey: blocker.key,
    })),
    ...ghostFindings
      .filter((finding) => finding.severity === 'HIGH' || finding.severity === 'MEDIUM')
      .map((finding) => ({
        id: `ghost-${finding.issueKey}-${finding.id}`,
        module: 'ghost',
        priority: finding.severity === 'HIGH' ? 3 : 2,
        title: `Historical ${finding.severity.toLowerCase()} risk: ${finding.title}`,
        detail: `${finding.issueKey}: ${finding.snippet}`,
        issueKey: finding.issueKey,
      })),
    ...(verdict.status === 'saved' ? [{
      id: `verdict-${verdict.title}`,
      module: 'courtroom',
      priority: 1,
      title: 'Recent release verdict',
      detail: verdict.title,
      issueKey: '',
    }] : verdict.status === 'pending' ? [{
      id: 'verdict-pending',
      module: 'courtroom',
      priority: 2,
      title: 'Courtroom verdict pending',
      detail: 'No saved Confluence verdict was found for this project and release selection.',
      issueKey: '',
    }] : verdict.status === 'unavailable' ? [{
      id: 'verdict-unavailable',
      module: 'courtroom',
      priority: 2,
      title: 'Courtroom verdict lookup unavailable',
      detail: verdict.message || 'Confluence did not return a verdict search result.',
      issueKey: '',
    }] : []),
  ].sort((left, right) => right.priority - left.priority || left.title.localeCompare(right.title));
  // One shared evidence state: Home, Blast, Ghost, and Courtroom all read this.
  const evidence = evidenceStatus({ historicalRisk, historyLoading, graph });
  const feedState = releaseFeedState({
    loading,
    historyLoading,
    verdictLoading,
    hasItems: feedItems.length > 0,
    historicalStatus: historicalRisk?.status,
    verdictStatus: verdict?.status,
    graphPartial: Boolean(graph?.partial || graph?.limited),
    dataUnavailable: Boolean(error),
  });
  const [searchText, setSearchText] = useState('');
  const normalizedSearch = searchText.trim().toLowerCase();
  const searchResults = normalizedSearch
    ? [
      ...(graph?.nodes || [])
        .filter((issue) => `${issue.key} ${issue.summary}`.toLowerCase().includes(normalizedSearch))
        .map((issue) => ({
          id: `ticket-${issue.key}`,
          title: `${issue.key}: ${issue.summary}`,
          detail: `${issue.status}${issue.inRelease ? ' · Selected release' : ''}`,
          module: 'butterfly',
        })),
      ...ghostFindings
        .filter((finding) => `${finding.title} ${finding.snippet} ${finding.issueKey}`.toLowerCase().includes(normalizedSearch))
        .map((finding) => ({
          id: `risk-${finding.issueKey}-${finding.id}`,
          title: finding.title,
          detail: `${finding.issueKey} · ${finding.severity} historical risk`,
          module: 'ghost',
        })),
      ...versions
        .filter((version) => version.name.toLowerCase().includes(normalizedSearch))
        .map((version) => ({
          id: `release-${version.id}`,
          title: version.name,
          detail: 'Jira release',
          module: 'butterfly',
        })),
    ].slice(0, 8)
    : [];
  const storyRisk = {
    butterfly: blastStoryRisk({ loading, error, blast }),
    ghost: ghostStoryRisk({ loading, historyLoading, error, graph, historicalRisk }),
    courtroom: courtroomRiskBadge({
      blast,
      historicalRisk,
      loading,
      historyLoading,
      error,
    }),
    'judge-tools': toolsStoryRisk({ loading, error, graph }),
  };
  // Every UNKNOWN badge explains itself: the real error, the exact scan gap, or
  // the missing live data, never a bare label.
  const unknownReason = (cardId) => {
    if (error) return error;
    if (cardId === 'ghost') return historicalRiskReason(historicalRisk, error);
    if (cardId === 'courtroom') {
      return evidence.reason || 'Courtroom needs the live Jira snapshot and a finished historical scan.';
    }
    if (cardId === 'butterfly') {
      return evidence.graphWarning || 'The live Jira dependency snapshot is unavailable.';
    }
    return 'Live module data is unavailable.';
  };
  const alertCount = feedState === 'loading'
    ? null
    : feedItems.filter((item) => item.priority >= 2).length;

  const counts = blastCountLabels(blast?.findings);
  const statuses = {
    butterfly: loading
      ? 'Loading live Jira data...'
      : blast
        ? [counts.late, counts.blockers, counts.impacted, counts.buffered].filter(Boolean).join(' · ')
        : 'Live Jira data unavailable',
    ghost: historicalStatus(historicalRisk, historyLoading, evidence),
    courtroom: verdictStatus(verdict, verdictLoading, doneCount, releaseCount),
    'judge-tools': graph
      ? `Seeder and 2 read-only MCP tools ready · ${releaseCount} live issues`
      : 'Waiting for live Jira data',
  };

  const refresh = () => {
    if (projectKey) loadProject(projectKey, versionId, true);
  };

  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.100" alignBlock="center">
          <Icon glyph="release" label="Release Verdict" size="medium" />
          <Stack space="space.050">
            <Text>Project {projectKey || '—'} · {selectedVersion}</Text>
          </Stack>
        </Inline>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={error ? 'removed' : loading ? 'inprogress' : 'success'}>
            {error ? 'LIVE DATA UNAVAILABLE' : loading ? 'LOADING LIVE DATA' : 'LIVE JIRA DATA'}
          </Lozenge>
          <Button
            appearance="subtle"
            isDisabled={feedState === 'loading' || !alertCount}
            onClick={() => setActivePanel(feedItems[0]?.module || 'courtroom')}
          >
            {feedState === 'loading' ? (
              <Inline space="space.050" alignBlock="center">
                <Text>Alerts</Text>
                <Box backgroundColor="color.background.neutral.subtle" xcss={alertCountSkeletonStyle} />
              </Inline>
            ) : `Alerts ${alertCount}`}
          </Button>
          <Icon glyph="person" label="Current Jira user" size="medium" />
        </Inline>
      </Inline>

      <Inline space="space.100" alignBlock="end" shouldWrap>
        <Textfield
          label="Search tickets, releases, and risks"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="Search Jira and history"
        />
        <Stack space="space.050">
          <Label labelFor="dashboard-release">Release</Label>
          <Select
            inputId="dashboard-release"
            isDisabled={loading || !versions.length}
            options={[
              listOption('All project issues', ''),
              ...versions.map((version) => listOption(version.name, version.id)),
            ]}
            value={listOption(selectedVersion, versionId)}
            onChange={(option) => loadProject(projectKey, option?.value ?? '')}
          />
        </Stack>
        <Button appearance="subtle" isDisabled={loading || !projectKey} onClick={refresh}>
          Refresh
        </Button>
      </Inline>

      <Inline space="space.100" alignBlock="start" shouldWrap>
        {moduleCards.map((card) => (
          <Pressable
            key={`story-${card.id}`}
            xcss={storyButtonStyle}
            onClick={() => setActivePanel(card.id)}
          >
            <Stack space="space.050" alignInline="center">
              <StoryRing glyph={card.glyph} />
              <Heading size="xsmall">{card.title}</Heading>
              <Text color="color.text.subtle">{card.name}</Text>
              <Inline space="space.050" alignBlock="center">
                <Box backgroundColor={riskDotColor(storyRisk[card.id])} xcss={riskDotStyle} />
                {storyRisk[card.id] === 'LOADING'
                  ? (
                    <Inline space="space.050" alignBlock="center">
                      <Spinner size="small" label="Loading" />
                      <Lozenge appearance="default">Loading</Lozenge>
                    </Inline>
                  )
                  : storyRisk[card.id] === 'UNKNOWN'
                    ? (
                      <Tooltip content={unknownReason(card.id)}>
                        <Lozenge appearance={riskAppearance(storyRisk[card.id])}>
                          {storyRisk[card.id]}
                        </Lozenge>
                      </Tooltip>
                    )
                    : (
                      <Lozenge appearance={riskAppearance(storyRisk[card.id])}>
                        {storyRisk[card.id]}
                      </Lozenge>
                    )}
              </Inline>
              <Text color="color.text.subtle">{statuses[card.id]}</Text>
            </Stack>
          </Pressable>
        ))}
      </Inline>

      <Inline space="space.100" shouldWrap>
        {[
          ['home', 'Home', 'home'],
          ['butterfly', 'Blast', 'project'],
          ['ghost', 'Ghost', 'warning'],
          ['courtroom', 'Court', 'release'],
          ['judge-tools', 'Tools', 'tools'],
        ].map(([key, label, glyph]) => (
          <Button
            key={`nav-${key}`}
            appearance={activePanel === key || (key === 'home' && !activePanel) ? 'primary' : 'subtle'}
            isSelected={activePanel === key || (key === 'home' && !activePanel)}
            iconBefore={glyph}
            onClick={() => setActivePanel(key === 'home' ? '' : key)}
          >
            {label}
          </Button>
        ))}
      </Inline>

      {normalizedSearch ? (
        <Stack space="space.100">
          <Heading size="small">Search results</Heading>
          {searchResults.length ? searchResults.map((item) => (
            <Pressable key={item.id} onClick={() => setActivePanel(item.module)}>
              <Box xcss={panelStyle}>
                <Stack space="space.050">
                  <Text>{item.title}</Text>
                  <Text color="color.text.subtle">{item.detail}</Text>
                </Stack>
              </Box>
            </Pressable>
          )) : <Text>No matching tickets, releases, or risks in the loaded live data.</Text>}
        </Stack>
      ) : null}

      {!activePanel && !normalizedSearch ? (
        <Stack space="space.150">
          <Heading size="medium">Release feed</Heading>
          {feedState === 'loading' ? (
            <Box role="status">
              <Stack space="space.100">
                <Text>Scanning live Ghost history and release alerts...</Text>
                <FeedSkeleton />
              </Stack>
            </Box>
          ) : null}
          {feedState === 'unavailable' ? (
            <SectionMessage appearance="warning" title="Some release alert evidence is unavailable">
              <Text>
                {historicalRisk?.errors?.[0]?.message
                  || verdict?.message
                  || error
                  || 'Refresh the live data and inspect the module status before treating the feed as complete.'}
              </Text>
            </SectionMessage>
          ) : null}
          {feedState === 'partial' ? (
            <SectionMessage appearance="warning" title="Release alerts are based on partial evidence">
              <Text>{evidence.warnings.join(' ')}</Text>
            </SectionMessage>
          ) : null}
          {feedState !== 'loading' && feedItems.length ? feedItems.map((item) => (
            <Pressable key={item.id} onClick={() => setActivePanel(item.module)}>
              <Box xcss={panelStyle}>
                <Stack space="space.100">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Lozenge appearance={item.priority === 3 ? 'removed' : item.priority === 2 ? 'warning' : 'success'}>
                      {item.priority === 3 ? 'CRITICAL' : item.priority === 2 ? 'REVIEW' : 'RECENT'}
                    </Lozenge>
                    <Heading size="small">{item.title}</Heading>
                  </Inline>
                  <Text>{item.detail}</Text>
                  {item.module === 'ghost'
                    ? <Text>Open Ghost to inspect the linked source and mitigation details.</Text>
                    : null}
                </Stack>
              </Box>
            </Pressable>
          )) : feedState === 'empty' ? (
            <SectionMessage appearance="information" title="No release alerts in the current live data">
              <Text>
                No overdue blockers, medium/high historical findings, or pending verdicts were
                returned for this project selection.
              </Text>
            </SectionMessage>
          ) : null}
        </Stack>
      ) : null}

      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Text>
          {loading
            ? 'Reading Jira issues...'
            : error
              ? error
              : `Updated from Jira${refreshedAt ? ` at ${refreshedAt}` : ''}.`}
        </Text>
      </Inline>

      {error ? (
        <SectionMessage appearance="error" title="Could not load Release Verdict">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      {!error && loading ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading releases and linked Jira issues...</Text>
        </Inline>
      ) : null}

      {activePanel ? (
        <Stack space="space.150">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Heading size="medium">
              {moduleCards.find((card) => card.id === activePanel)?.title}
            </Heading>
            <Button appearance="subtle" onClick={() => setActivePanel('')}>Back to home</Button>
          </Inline>

          {activePanel === 'butterfly' ? (
            <BlastRadiusPanel
              evidence={evidence}
              projectKey={projectKey}
              data={graph}
              historicalRisk={historicalRisk}
              historyLoading={historyLoading}
              loading={loading}
              error={error}
              onRefresh={refresh}
            />
          ) : null}
          {activePanel === 'ghost' ? (
            <HistoricalRiskPanel
              contract={historicalRisk}
              loading={historyLoading}
              siteUrl={siteUrl}
              evidence={evidence}
            />
          ) : null}
          {activePanel === 'courtroom' ? (
            <CourtroomPanel
              evidence={evidence}
              projectKey={projectKey}
              versionId={versionId}
              graph={graph}
              blast={blast}
              historicalRisk={historicalRisk}
              historyLoading={historyLoading}
              doneCount={doneCount}
              releaseCount={releaseCount}
              verdict={verdict}
              siteUrl={siteUrl}
            />
          ) : null}
          {activePanel === 'judge-tools' ? (
            <JudgeToolsPanel
              graph={graph}
              projectKey={projectKey}
              siteUrl={siteUrl}
              doneCount={doneCount}
              releaseCount={releaseCount}
            />
          ) : null}
        </Stack>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Dashboard />
  </React.StrictMode>,
);
