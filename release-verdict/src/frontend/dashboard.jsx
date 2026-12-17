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
  xcss,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { defaultVersion } from '../blast-radius/jira-data.mjs';
import { BlastRadiusPanel } from './blast-radius';

const cardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
  minWidth: '240px',
  width: '48%',
  ':hover': {
    backgroundColor: 'elevation.surface.hovered',
    borderColor: 'color.border.focused',
  },
  ':active': {
    backgroundColor: 'elevation.surface.pressed',
  },
});

const selectedCardStyle = xcss({
  backgroundColor: 'color.background.selected',
  borderColor: 'color.border.focused',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
  minWidth: '240px',
  width: '48%',
  ':hover': {
    backgroundColor: 'elevation.surface.hovered',
  },
});

const panelStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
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

function ModuleCard({ card, status, active, onOpen }) {
  return (
    <Pressable
      xcss={active ? selectedCardStyle : cardStyle}
      onClick={onOpen}
    >
      <Stack space="space.100" alignInline="start">
        <Icon glyph={card.glyph} label={`${card.title} icon`} size="large" />
        <Stack space="space.050" alignInline="start">
          <Heading as="h3" size="small">{card.title}</Heading>
          <Text color="color.text.subtle">{card.name}</Text>
          <Text>{status}</Text>
        </Stack>
      </Stack>
    </Pressable>
  );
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

function CourtroomPanel({ blast, doneCount, releaseCount, verdict, siteUrl }) {
  const blockers = blast?.findings.activeBlockers || [];
  const delayed = blast?.findings.blockedItems || [];
  const highRiskScans = (blast?.historicalRisk?.scans || [])
    .filter((scan) => scan.riskLevel === 'HIGH');
  const cases = blast?.findings;

  return (
    <Stack space="space.150">
      <SectionMessage
        appearance={verdict.status === 'saved' ? 'success' : verdict.status === 'unavailable' ? 'warning' : 'information'}
        title={verdict.status === 'saved' ? 'Saved release verdict found' : verdict.status === 'pending' ? 'Verdict pending' : 'Verdict status'}
      >
        {verdict.status === 'saved' && verdict.url
          ? <Link href={verdict.url} openNewTab>{verdict.title}</Link>
          : <Text>{verdict.message || `${doneCount} of ${releaseCount} selected Jira issues are Done.`}</Text>}
      </SectionMessage>
      {cases ? (
        <Inline space="space.150" shouldWrap>
          <Box xcss={panelStyle}>
            <Stack space="space.100">
              <Heading as="h3">Ship case</Heading>
              <Text>{doneCount} of {releaseCount} selected issues are Done.</Text>
              <Text>
                {blockers.length
                  ? `${blockers.length} overdue blocker(s) affect this release.`
                  : 'No overdue dependency blockers were found in the live Jira snapshot.'}
              </Text>
              <Text>
                {highRiskScans.length
                  ? `${highRiskScans.length} release issue(s) have high historical risk.`
                  : 'No high historical risk was returned for the scanned release issues.'}
              </Text>
              <Text>Automated test and QA results are not available to this dashboard.</Text>
            </Stack>
          </Box>
          <Box xcss={panelStyle}>
            <Stack space="space.100">
              <Heading as="h3">Delay case</Heading>
              {blockers.length
                ? blockers.slice(0, 5).map((blocker) => (
                  <Text key={blocker.key}>
                    {blocker.key} is {blocker.daysLate} day(s) late and blocks {blocker.blocks.join(', ')}.
                  </Text>
                ))
                : <Text>No overdue dependency blockers were found.</Text>}
              {delayed.length
                ? <Text>{delayed.length} issue(s) have dependency impact or unresolved blocker dates.</Text>
                : null}
              {highRiskScans.map((scan) => (
                <Text key={scan.issueKey}>
                  Historical risk: {scan.issueKey} — {scan.headline}
                </Text>
              ))}
            </Stack>
          </Box>
        </Inline>
      ) : <Text>Live Jira data is still loading.</Text>}
      {verdict.status === 'unavailable' ? (
        <SectionMessage appearance="warning" title="Confluence verdict lookup incomplete">
          <Text>{verdict.message || 'Confluence did not return a verdict search result.'}</Text>
        </SectionMessage>
      ) : null}
      {verdict.lastModified ? (
        <Text>Latest verdict updated {new Date(verdict.lastModified).toLocaleString()}.</Text>
      ) : null}
      {siteUrl ? <Text>Verdicts are searched in the connected Confluence site.</Text> : null}
    </Stack>
  );
}

function JudgeToolsPanel({ graph, doneCount, releaseCount }) {
  return (
    <Stack space="space.150">
      <SectionMessage appearance="information" title="Judge tools are not configured in this app yet">
        <Text>
          The integrated app has no MCP endpoint or sample-data seeder configured. No Jira data
          was changed. The live selection contains {releaseCount} issue(s), {doneCount} Done.
        </Text>
      </SectionMessage>
      {graph?.computedAt ? (
        <Text>Live Jira snapshot: {new Date(graph.computedAt).toLocaleString()}.</Text>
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
      setVerdictLoading(Boolean(currentGraph.fixVersion));
      const historyRequest = invoke('getReleaseHistoricalRisk', { issueKeys })
        .catch((requestError) => unavailableRisk(requestError?.message || 'HistoricalRisk request failed.'));
      const verdictRequest = currentGraph.fixVersion
        ? invoke('getSavedReleaseVerdict', {
          projectKey: key,
          fixVersion: currentGraph.fixVersion,
        }).catch((requestError) => ({
          status: 'unavailable',
          message: requestError?.message || 'Confluence verdict lookup failed.',
          title: '',
          url: '',
          lastModified: null,
        }))
        : Promise.resolve({ status: 'no-release', title: '', url: '', lastModified: null });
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

  const statuses = {
    butterfly: loading
      ? 'Loading live Jira data...'
      : blast
        ? `${blast.findings.activeBlockers.length} overdue blockers · ${blast.findings.blockedItems.length} impacted`
        : 'Live Jira data unavailable',
    ghost: historicalStatus(historicalRisk, historyLoading),
    courtroom: verdictStatus(verdict, verdictLoading, doneCount, releaseCount),
    'judge-tools': graph
      ? `${releaseCount} live release issues · MCP/Seeder not configured`
      : 'Waiting for live Jira data',
  };

  const refresh = () => {
    if (projectKey) loadProject(projectKey, versionId);
  };

  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Stack space="space.050">
          <Heading as="h1" size="large">Release Verdict</Heading>
          <Text>Project {projectKey || '—'} · Selected release: {selectedVersion}</Text>
        </Stack>
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={error ? 'removed' : loading ? 'inprogress' : 'success'}>
            {error ? 'LIVE DATA UNAVAILABLE' : loading ? 'LOADING LIVE DATA' : 'LIVE JIRA DATA'}
          </Lozenge>
          <Button appearance="subtle" isDisabled={loading || !projectKey} onClick={refresh}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      <Inline space="space.150" alignBlock="end" shouldWrap>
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

      <Inline space="space.150" shouldWrap>
        {moduleCards.map((card) => (
          <ModuleCard
            key={card.id}
            card={card}
            status={statuses[card.id]}
            active={activePanel === card.id}
            onOpen={() => setActivePanel(card.id)}
          />
        ))}
      </Inline>

      {activePanel ? (
        <Stack space="space.150">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Heading as="h2">
              {moduleCards.find((card) => card.id === activePanel)?.title}
            </Heading>
            <Button appearance="subtle" onClick={() => setActivePanel('')}>Back to dashboard</Button>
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
              blast={blast ? { ...blast, historicalRisk } : null}
              doneCount={doneCount}
              releaseCount={releaseCount}
              verdict={verdict}
              siteUrl={siteUrl}
            />
          ) : null}
          {activePanel === 'judge-tools' ? (
            <JudgeToolsPanel graph={graph} doneCount={doneCount} releaseCount={releaseCount} />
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
