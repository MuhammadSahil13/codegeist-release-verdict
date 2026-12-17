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
  xcss,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { defaultVersion } from '../blast-radius/jira-data.mjs';
import { courtroomRiskBadge } from '../dashboard/risk.mjs';
import { BlastRadiusPanel } from './blast-radius';

const panelStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

const storyIconStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.full',
  padding: 'space.100',
  width: '48px',
  height: '48px',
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

function unavailableRisk(message) {
  return {
    contract: 'HistoricalRisk/v1',
    status: 'unavailable',
    requestedCount: 0,
    scannedCount: 0,
    failedCount: 0,
    limitReached: false,
    highestRisk: null,
    scans: [],
    errors: message ? [{ message }] : [],
  };
}

function riskAppearance(level) {
  if (level === 'HIGH') return 'removed';
  if (level === 'MEDIUM') return 'warning';
  if (level === 'UNKNOWN') return 'inprogress';
  return 'success';
}

function formatRefreshTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
}

function historicalStatus(contract, loading) {
  if (loading) return 'Scanning release history...';
  if (!contract || contract.status === 'unavailable') return 'HistoricalRisk unavailable';
  if (contract.status === 'empty') return 'No release issues to scan';
  const highest = contract.highestRisk;
  if (!highest) return 'No historical matches returned';
  const coverage = `${contract.scannedCount}/${contract.requestedCount} issues`;
  return `${highest.riskLevel} · ${highest.issueKey} · ${coverage}`;
}

function verdictStatus(verdict, loading, doneCount, releaseCount) {
  if (loading) return `${doneCount}/${releaseCount} Done · checking Confluence`;
  if (verdict?.status === 'saved') return `Verdict saved · ${verdict.title}`;
  if (verdict?.status === 'unavailable') return `${doneCount}/${releaseCount} Done · Confluence unavailable`;
  if (verdict?.status === 'no-release') return `${doneCount}/${releaseCount} Done · select a release`;
  return `${doneCount}/${releaseCount} Done · verdict pending`;
}

function HistoricalRiskPanel({ contract, loading, siteUrl }) {
  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking historical risk for release issues...</Text>
      </Inline>
    );
  }

  if (!contract || contract.status === 'unavailable') {
    const message = contract?.errors?.[0]?.message || 'The HistoricalRisk provider is not ready.';
    return (
      <SectionMessage appearance="information" title="HistoricalRisk is unavailable">
        <Text>{message} The issue-level Ghost panel remains available on Jira tickets.</Text>
      </SectionMessage>
    );
  }

  if (contract.status === 'empty') {
    return <Text>No Jira issues are in the selected release.</Text>;
  }

  return (
    <Stack space="space.150">
      {contract.status === 'partial' ? (
        <SectionMessage appearance="warning" title="Historical scan is partial">
          <Text>
            Scanned {contract.scannedCount} of {contract.requestedCount} issues.
            Some historical results are incomplete; review the warnings before release.
          </Text>
        </SectionMessage>
      ) : null}
      {contract.highestRisk ? (
        <Box xcss={panelStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={riskAppearance(contract.highestRisk.riskLevel)}>
                {contract.highestRisk.riskLevel} HISTORICAL RISK
              </Lozenge>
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
              <Lozenge appearance={riskAppearance(scan.riskLevel)}>{scan.riskLevel}</Lozenge>
              <Text>{scan.findingsCount} historical matches</Text>
            </Inline>
            {scan.findings.map((finding) => (
              <Inline key={`${scan.issueKey}-${finding.id}`} space="space.100" shouldWrap>
                {finding.url
                  ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                  : <Text>{finding.title}</Text>}
                <Text>{finding.snippet}</Text>
              </Inline>
            ))}
            {scan.confluenceStatus !== 'ok' ? (
              <Text>Confluence results incomplete: {scan.confluenceStatus}</Text>
            ) : null}
          </Stack>
        </Box>
      ))}
      {contract.errors.map((error) => (
        <SectionMessage
          key={error.issueKey || error.message}
          appearance="warning"
          title={error.issueKey ? `${error.issueKey} history unavailable` : 'History provider warning'}
        >
          <Text>{error.message}</Text>
        </SectionMessage>
      ))}
    </Stack>
  );
}

function CourtroomPanel({
  projectKey,
  versionId,
  blast,
  doneCount,
  releaseCount,
  verdict,
  siteUrl,
}) {
  const [snapshot, setSnapshot] = useState(null);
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
    setSnapshot(null);
    Promise.all([
      invoke('loadCourtroomSnapshot', {
        projectKey,
        versionId,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      invoke('listCourtroomSpaces').catch((spaceError) => ({
        error: spaceError?.message || 'Could not load Confluence spaces.',
      })),
    ]).then(([evidence, availableSpaces]) => {
      if (!active) return;
      if (evidence?.error) throw new Error(evidence.error);
      setSnapshot(evidence);
      if (availableSpaces?.error) {
        setError(availableSpaces.error);
        setSpaces([]);
      } else {
        setSpaces(availableSpaces);
        setSpaceKey((current) => current || availableSpaces[0]?.key || '');
      }
    }).catch((loadError) => {
      if (active) setError(loadError?.message || 'Could not load Courtroom data.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [projectKey, versionId]);

  const submitVerdict = async () => {
    setSaving(true);
    setError('');
    setSavedPage(null);
    try {
      const result = await invoke('saveCourtroomVerdict', {
        projectKey,
        versionId,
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
          <Text>Gathering live Jira and historical evidence...</Text>
        </Inline>
      ) : null}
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
                {shipCase.map((item, index) => <Text key={`ship-${index}`}>{item}</Text>)}
              </Stack>
            </Box>
            <Box xcss={panelStyle}>
              <Stack space="space.100">
                <Heading size="small">Don&apos;t ship case</Heading>
                {dontShipCase.map((item, index) => <Text key={`delay-${index}`}>{item}</Text>)}
              </Stack>
            </Box>
          </Inline>
          <Box xcss={panelStyle}>
            <Stack space="space.100">
              <Heading size="small">Historical evidence</Heading>
              {historicalFindings.length ? historicalFindings.map((finding) => (
                <Inline key={`${finding.source}-${finding.id}`} space="space.100" shouldWrap>
                  {finding.url
                    ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                    : <Text>{finding.title}</Text>}
                  <Lozenge appearance={riskAppearance(finding.severity)}>{finding.severity}</Lozenge>
                  <Text>{finding.snippet}</Text>
                </Inline>
              )) : <Text>No matching historical evidence was returned.</Text>}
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
              <Select
                inputId="courtroom-space"
                options={spaces.map((space) => listOption(`${space.name} (${space.key})`, space.key))}
                value={spaces.find((space) => space.key === spaceKey)
                  ? listOption(`${spaces.find((space) => space.key === spaceKey).name} (${spaceKey})`, spaceKey)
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
                isDisabled={saving || loading || !spaceKey || !rationale.trim()}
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
        <Text>Current release risk: {blast.findings.riskLevel}. Evidence is rebuilt when saving.</Text>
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
      setSpaceKey(result[0]?.key || '');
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
        <Select
          inputId="seeder-space"
          isDisabled={loadingSpaces || !spaces.length}
          options={spaces.map((space) => listOption(`${space.name} (${space.key})`, space.key))}
          value={spaces.find((space) => space.key === spaceKey)
            ? listOption(`${spaces.find((space) => space.key === spaceKey).name} (${spaceKey})`, spaceKey)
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

  const loadProject = useCallback(async (key, selectedVersionId) => {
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
      const selectedId = selectedVersionId === undefined
        ? defaultVersion(availableVersions)
        : selectedVersionId;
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
      setHistoryLoading(true);
      setVerdictLoading(true);
      const historyRequest = invoke('getReleaseHistoricalRisk', { issueKeys })
        .catch((requestError) => unavailableRisk(requestError?.message || 'HistoricalRisk request failed.'));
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
      const [historyResult, verdictResult] = await Promise.all([historyRequest, verdictRequest]);
      if (requestId !== requestSequence.current) return;
      setHistoricalRisk(historyResult);
      setVerdict(verdictResult);
      setHistoryLoading(false);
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
    butterfly: blast?.findings.activeBlockers.length
      ? 'HIGH'
      : blast?.findings.blockedItems.length ? 'MEDIUM' : 'LOW',
    ghost: historicalRisk?.highestRisk?.riskLevel || (historyLoading ? 'UNKNOWN' : 'LOW'),
    courtroom: courtroomRiskBadge({
      blast,
      historicalRisk,
      loading,
      historyLoading,
      error,
    }),
    'judge-tools': 'UNKNOWN',
  };
  const alertCount = feedItems.filter((item) => item.priority >= 2).length;

  const statuses = {
    butterfly: loading
      ? 'Loading live Jira data...'
      : blast
        ? `${blast.findings.activeBlockers.length} overdue blockers · ${blast.findings.blockedItems.length} impacted`
        : 'Live Jira data unavailable',
    ghost: historicalStatus(historicalRisk, historyLoading),
    courtroom: verdictStatus(verdict, verdictLoading, doneCount, releaseCount),
    'judge-tools': graph
      ? `${releaseCount} live issues - seeder ready - 2 MCP tools`
      : 'Waiting for live Jira data',
  };

  const refresh = () => {
    if (projectKey) loadProject(projectKey, versionId);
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
            isDisabled={!alertCount}
            onClick={() => setActivePanel(feedItems[0]?.module || 'courtroom')}
          >
            Alerts {alertCount}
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

      <Inline space="space.100" alignBlock="center" shouldWrap>
        {moduleCards.map((card) => (
          <Pressable key={`story-${card.id}`} onClick={() => setActivePanel(card.id)}>
            <Stack space="space.050" alignInline="center">
              <Box xcss={storyIconStyle}>
                <Icon glyph={card.glyph} label={`${card.title} module`} size="medium" />
              </Box>
              <Heading size="xsmall">{card.title}</Heading>
              <Text color="color.text.subtle">{card.name}</Text>
              <Lozenge appearance={riskAppearance(storyRisk[card.id])}>
                {storyRisk[card.id]}
              </Lozenge>
              <Text>{statuses[card.id]}</Text>
            </Stack>
          </Pressable>
        ))}
      </Inline>

      <Inline space="space.100" shouldWrap>
        {[
          ['home', 'Home'],
          ['butterfly', 'Blast'],
          ['ghost', 'Ghost'],
          ['courtroom', 'Court'],
          ['judge-tools', 'Tools'],
        ].map(([key, label]) => (
          <Button
            key={`nav-${key}`}
            appearance={activePanel === key ? 'primary' : 'subtle'}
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
          {feedItems.length ? feedItems.map((item) => (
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
          )) : (
            <SectionMessage appearance="information" title="No release alerts in the current live data">
              <Text>
                No overdue blockers, medium/high historical findings, or pending verdicts were
                returned for this project selection.
              </Text>
            </SectionMessage>
          )}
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
              projectKey={projectKey}
              data={graph}
              loading={loading}
              error={error}
              onRefresh={refresh}
            />
          ) : null}
          {activePanel === 'ghost' ? (
            <HistoricalRiskPanel contract={historicalRisk} loading={historyLoading} siteUrl={siteUrl} />
          ) : null}
          {activePanel === 'courtroom' ? (
            <CourtroomPanel
              projectKey={projectKey}
              versionId={versionId}
              blast={blast ? { ...blast, historicalRisk } : null}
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
