import { blastScopeCounts } from "../blast-radius/presentation.mjs";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, Heading, Inline, Label, Link, Lozenge, SectionMessage,
  Select, Spinner, Stack, Tabs, TabList, Tab, TabPanel, Text, Textfield, xcss,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { displayState, summarizeBlastPresentation } from '../blast-radius/presentation.mjs';
import { defaultVersion } from '../blast-radius/jira-data.mjs';
const cardBase = { padding: 'space.150', borderWidth: 'border.width', borderRadius: 'border.radius.100' };
const card = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border' });
const lateCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.danger' });
const impactedCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.warning' });
const simulatedCard = xcss({ ...cardBase, borderStyle: 'dashed', borderColor: 'color.border.information' });
const byState = { late: lateCard, impacted: impactedCard, buffered: impactedCard, neutral: card };
const states = { late: 'removed', impacted: 'moved', buffered: 'moved', neutral: 'default' };
const changeLabel = (item, uncertain) => item.done ? 'Done'
  : item.state === 'late' ? item.simulated ? `Simulated +${item.simulated} days` : `${item.daysLate} days late`
    : item.state === 'impacted' ? (item.impactedDate ? `Impacted: ${item.impactedDate}` : 'Blocked: no date')
      : item.absorbedSlack ? `${item.absorbedSlack} days of delay absorbed` : uncertain ? 'No delay found in visible links' : 'No projected delay';
function IssueCard({ issue, baseline, critical, inspect, siteUrl, uncertain }) {
  const state = displayState(issue);
  const changed = baseline && (displayState(baseline) !== state || baseline.impactedDate !== issue.impactedDate);
  return (
    <Box
      xcss={changed ? simulatedCard : byState[state]}
      role="article"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') inspect(issue.key); }}
    >
      <Stack space="space.075">
        <Link href={`${siteUrl}/browse/${encodeURIComponent(issue.key)}`} openNewTab>{issue.key} Â· {issue.summary}</Link>
        <Inline space="space.100" shouldWrap>
          <Lozenge appearance={states[state]}>{changeLabel(issue, uncertain)}</Lozenge>
          {changed ? <Lozenge appearance="new">Simulated change</Lozenge> : null}
          {critical ? <Lozenge appearance="inprogress">Critical chain</Lozenge> : null}
        </Inline>
        <Text>{issue.assignee} Â· {issue.status} Â· Due: {issue.plannedDate ?? 'No date'}</Text>
        {changed ? <Text>Live: {baseline.impactedDate ?? baseline.plannedDate ?? 'No date'} â†' Simulated: {issue.impactedDate ?? issue.plannedDate ?? 'No date'}</Text> : null}
        {issue.upstream.length ? <Text>â† {issue.upstream.join(', ')}</Text> : null}
        {issue.downstream.length ? <Text>â†' {issue.downstream.join(', ')}</Text> : null}
        {!issue.inRelease ? <Text>Outside selection</Text> : null}
        <Button appearance="subtle" onClick={() => inspect(issue.key)}>Details for {issue.key}</Button>
      </Stack>
    </Box>
  );
}
const projectOf = (context) => context.extension?.project?.key;
const listOption = (label, value) => ({ label, value });
function BlastRadius() {
  const [projectKey, setProjectKey] = useState('');
  const [projectDraft, setProjectDraft] = useState('');
  const [versions, setVersions] = useState([]);
  const [versionId, setVersionId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [simKey, setSimKey] = useState('');
  const [simDays, setSimDays] = useState('3');
  const [layout, setLayout] = useState('graph');
  const [group, setGroup] = useState('');
  const [hideNeutral, setHideNeutral] = useState(false);
  const [detail, setDetail] = useState('');
  const [offset, setOffset] = useState(0);
  const [stepsPerView, setStepsPerView] = useState(4);
  const sequence = useRef(0);
  async function load(project, selected) {
    const call = ++sequence.current;
    setLoading(true);
    setError('');
    setData(null);
    setSimKey('');
    setDetail('');
    setGroup('');
    setOffset(0);
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const available = await invoke('listBlastRadiusVersions', { projectKey: project });
      const id = selected === undefined ? defaultVersion(available) : selected;
      const graph = await invoke('loadBlastRadius', { projectKey: project, versionId: id, timeZone });
      if (call !== sequence.current) return;
      setProjectKey(project);
      setProjectDraft(project);
      setVersions(available);
      setVersionId(id);
      setData(graph);
    } catch (e) {
      if (call === sequence.current) setError(e?.message ?? 'Could not load the dependency graph.');
    } finally {
      if (call === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    view.getContext().then((context) => {
      if (!active) return;
      const key = projectOf(context);
      if (!key) {
        setLoading(false);
        setError('No project detected. Enter your Jira project key to start.');
        return;
      }
      setProjectDraft(key);
      load(key);
    }).catch(() => {
      if (active) {
        setLoading(false);
        setError('Could not read the Jira project context.');
      }
    });
    return () => { active = false; sequence.current += 1; };
  }, []);
  const validSlip = /^\d{1,2}$/.test(simDays) && Number(simDays) <= 60;
  const live = useMemo(() => data && computeBlastRadius(data), [data]);
  const sim = useMemo(() => data && simKey && validSlip ? computeBlastRadius(data, { key: simKey, days: Number(simDays) }) : null,
    [data, simKey, simDays, validSlip]);
  const baseByKey = useMemo(() => new Map((live?.items ?? []).map((issue) => [issue.key, issue])), [live]);
  const shown = sim ?? live;
  const summary = shown ? summarizeBlastPresentation(data, shown) : null;
  const liveSummary = sim ? summarizeBlastPresentation(data, live) : null;
  const issueDetails = shown?.items.find((issue) => issue.key === detail);
  const groups = [...new Set((shown?.items ?? []).flatMap((issue) => issue.groups))].sort();
  const filtered = (shown?.items ?? []).filter((issue) => (!group || issue.groups.includes(group))
    && (!hideNeutral || displayState(issue) !== 'neutral'));
  const levels = [...new Set(filtered.map((issue) => issue.level))].sort((a, b) => a - b);
  const visibleLevels = levels.slice(offset, offset + stepsPerView);
  const affectedKeys = new Set(summary ? [...summary.impacted, ...summary.buffered].map((issue) => issue.key) : []);
  const affectedGroups = [...new Set((shown?.items ?? [])
    .filter((issue) => affectedKeys.has(issue.key)).flatMap((issue) => issue.groups))].sort();
  const pageStart = Math.floor(offset / 30) * 30;
  const renderIssue = (issue) => (
    <IssueCard key={issue.key} issue={issue} baseline={sim ? baseByKey.get(issue.key) : null}
      critical={!summary.dateUncertain && shown.findings.criticalChain.includes(issue.key)}
      inspect={setDetail} siteUrl={data.siteUrl} uncertain={summary.dateUncertain} />
  );
  return (
    <Stack space="space.200">
      <Heading as="h1">Release Verdict</Heading>
      <Tabs id="release-verdict">
        <TabList><Tab>Blast Radius</Tab></TabList>
        <TabPanel>
          <Stack space="space.200">
            <Inline space="space.150" alignBlock="end" shouldWrap>
              <Stack space="space.050">
                <Label labelFor="project-key">Project key</Label>
                <Textfield id="project-key" value={projectDraft} onChange={(e) => setProjectDraft(e.target.value)} />
              </Stack>
              <Button isDisabled={loading || !projectDraft.trim()} onClick={() => load(projectDraft.trim().toUpperCase())}>Load project</Button>
              <Stack space="space.050">
                <Label labelFor="release-version">Fix version</Label>
                <Select inputId="release-version" isDisabled={loading || !projectKey}
                  options={[listOption('All project issues', ''), ...versions.map((v) => listOption(v.name, v.id))]}
                  value={listOption(versions.find((v) => v.id === versionId)?.name ?? 'All project issues', versionId)}
                  onChange={(option) => load(projectKey, option?.value ?? '')} />
              </Stack>
              <Button isDisabled={loading || !projectKey} onClick={() => load(projectKey, versionId)}>Refresh live data</Button>
            </Inline>
            {loading ? <Inline space="space.100"><Spinner size="small" /><Text>Reading Jira issues and dependency linksâ€¦</Text></Inline> : null}
            {error ? <SectionMessage title="Could not load Blast Radius" appearance="error"><Text>{error}</Text></SectionMessage> : null}
            {data && shown ? (
              <Stack space="space.200">
                <Text>Computed {new Date(data.computedAt).toLocaleString()} Â· {blastScopeCounts(data).selected} selected issues loaded; {blastScopeCounts(data).linkedContext} linked context issues loaded</Text>
                {data.partial || data.limited ? <SectionMessage appearance="warning" title="Partial graph">
                  <Text>{data.limited ? 'The linked-issue limit was reached. Narrow the selection to see more of its dependency chain.' : 'A linked issue request failed. Refresh before using this for a release decision.'}</Text>
                </SectionMessage> : null}
                {shown.cycles.length ? <SectionMessage appearance="warning" title="Dependency cycle detected">
                  <Text>{shown.cycles.map((path) => path.join(' -> ')).join('; ')}. Correct the mistaken blocker links in Jira, then refresh. A release date cannot be trusted while a cycle remains.</Text>
                </SectionMessage> : null}
                <Inline space="space.150" shouldWrap>
                  <Lozenge appearance="removed">{summary.late.length} {sim ? 'late or simulated issues' : 'late issues'}</Lozenge>
                  <Lozenge appearance="removed">{shown.findings.activeBlockers.length} blockers</Lozenge>
                  <Lozenge appearance="moved">{summary.impacted.length} impacted issues</Lozenge>
                  <Lozenge appearance="moved">{summary.buffered.length} buffered issues</Lozenge>
                  <Lozenge>{summary.owners.length} affected owners</Lozenge>
                  <Text>Projected release date: {summary.dateUncertain ? 'Not enough reliable dependency data to set a date' : summary.projectedReleaseDate ?? 'No date'}</Text>
                </Inline>
                {summary.owners.length ? <Text>Affected: {summary.owners.map(({ name, ticketKeys }) => `${name} (${ticketKeys.join(', ')})`).join(' Â· ')}</Text> : null}
                {summary.unassigned ? <Text>{summary.unassigned} affected issues are unassigned.</Text> : null}
                {affectedGroups.length ? <Text>Affected components or labels: {affectedGroups.join(', ')}</Text> : null}
                <Inline space="space.150" alignBlock="end" shouldWrap>
                  <Stack space="space.050">
                    <Label labelFor="sim-ticket">What-if slip (read-only)</Label>
                    <Select inputId="sim-ticket" isClearable placeholder="Choose a non-Done ticket"
                      options={live.items.filter((issue) => !issue.done).map((issue) => listOption(`${issue.key} Â· ${issue.summary}`, issue.key))}
                      value={simKey ? listOption(`${simKey} Â· ${baseByKey.get(simKey)?.summary ?? ''}`, simKey) : null}
                      onChange={(option) => setSimKey(option?.value ?? '')} />
                  </Stack>
                  <Stack space="space.050"><Label labelFor="sim-days">Days (0â€"60)</Label>
                    <Textfield id="sim-days" type="number" min={0} max={60} value={simDays} onChange={(e) => setSimDays(e.target.value)} />
                  </Stack>
                  <ButtonGroup>
                    <Button isDisabled={!simKey || !validSlip || Number(simDays) === 0}
                      onClick={() => setSimDays(String(Number(simDays) - 1))}>âˆ'1 day</Button>
                    <Button isDisabled={!simKey || !validSlip || Number(simDays) === 60}
                      onClick={() => setSimDays(String(Number(simDays) + 1))}>+1 day</Button>
                    <Button isDisabled={!simKey} onClick={() => { setSimKey(''); setSimDays('3'); }}>Reset to live</Button>
                  </ButtonGroup>
                </Inline>
                {simKey && !validSlip ? <Text>Enter a whole number from 0 to 60.</Text> : null}
                {sim ? <SectionMessage appearance="information" title={`Simulation: ${simKey} +${simDays} days`}>
                  <Text>Jira has not changed. Live baseline: {liveSummary.impacted.length} impacted, {liveSummary.buffered.length} buffered. Live projected release: {liveSummary.dateUncertain ? 'Not enough reliable dependency data to set a date' : liveSummary.projectedReleaseDate ?? 'No date'}.</Text>
                </SectionMessage> : null}
                <Inline space="space.150" alignBlock="end" shouldWrap>
                  <ButtonGroup>
                    <Button isSelected={layout === 'graph'} onClick={() => { setLayout('graph'); setOffset(0); }}>Dependency graph</Button>
                    <Button isSelected={layout === 'list'} onClick={() => { setLayout('list'); setOffset(0); }}>Accessible list</Button>
                    <Button isSelected={hideNeutral} onClick={() => { setHideNeutral(!hideNeutral); setOffset(0); }}>Hide unaffected</Button>
                  </ButtonGroup>
                  {groups.length ? <Stack space="space.050"><Label labelFor="issue-group">Component or label</Label>
                    <Select inputId="issue-group" isClearable
                      options={groups.map((name) => listOption(name, name))}
                      value={group ? listOption(group, group) : null}
                      onChange={(option) => { setGroup(option?.value ?? ''); setOffset(0); }} />
                  </Stack> : null}
                </Inline>
                {!data.nodes.length ? <Text>No visible issues in this selection.</Text>
                  : !data.edges.length ? <Text>No dependencies recorded. Add a Blocks link in Jira to build a chain.</Text> : null}
                {layout === 'graph' && data.edges.length ? (
                  <Stack space="space.100">
                    <Inline space="space.200" alignBlock="start" shouldWrap>
                      {visibleLevels.map((level) => (
                        <Stack key={level} space="space.100">
                          <Heading as="h3">{level === 0 ? 'Upstream' : `â†' Dependency step ${level}`}</Heading>
                          {filtered.filter((issue) => issue.level === level).map(renderIssue)}
                        </Stack>
                      ))}
                    </Inline>
                    {levels.length > 1 ? <ButtonGroup>
                      <Button isDisabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 1))}>Earlier steps</Button>
                      <Button isDisabled={offset + stepsPerView >= levels.length} onClick={() => setOffset(offset + 1)}>Later steps</Button>
                      <Button isDisabled={stepsPerView <= 1} onClick={() => setStepsPerView(stepsPerView - 1)}>Zoom in</Button>
                      <Button isDisabled={stepsPerView >= 6} onClick={() => setStepsPerView(stepsPerView + 1)}>Zoom out</Button>
                    </ButtonGroup> : null}
                  </Stack>
                ) : (
                  <Stack space="space.100">
                    {filtered.slice(pageStart, pageStart + 30).map(renderIssue)}
                    {filtered.length > 30 ? <ButtonGroup>
                      <Button isDisabled={!pageStart} onClick={() => setOffset(pageStart - 30)}>Previous issues</Button>
                      <Button isDisabled={pageStart + 30 >= filtered.length} onClick={() => setOffset(pageStart + 30)}>Next issues</Button>
                    </ButtonGroup> : null}
                  </Stack>
                )}
                {!filtered.length && data.nodes.length ? <Text>No issues match the current filters.</Text> : null}
                {issueDetails ? <Box xcss={card}>
                  <Stack space="space.100">
                    <Heading as="h3">{issueDetails.key} Â· {issueDetails.summary}</Heading>
                    <Text>{issueDetails.assignee} Â· {issueDetails.status} Â· Planned: {issueDetails.plannedDate ?? 'No date'} Â· Impacted: {issueDetails.impactedDate ?? 'No date'}</Text>
                    <Text>Upstream blockers: {issueDetails.upstream.join(', ') || 'None'}</Text>
                    <Text>Direct downstream issues: {issueDetails.downstream.join(', ') || 'None'}</Text>
                    <Link href={`${data.siteUrl}/browse/${encodeURIComponent(issueDetails.key)}`} openNewTab>Open {issueDetails.key} in Jira</Link>
                    <Button onClick={() => setDetail('')}>Close details</Button>
                  </Stack>
                </Box> : null}
              </Stack>
            ) : null}
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
}
ForgeReconciler.render(<React.StrictMode><BlastRadius /></React.StrictMode>);
