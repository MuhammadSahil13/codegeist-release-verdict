import React, { useMemo, useState } from 'react';
import {
  Box, Button, ButtonGroup, Heading, Icon, Inline, Label, Link, Lozenge, SectionMessage,
  Select, Spinner, Stack, Tabs, TabList, Tab, TabPanel, Text, Textfield, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { dependencyGraphWarning } from '../dashboard/history.mjs';
import { EvidenceNotice } from './evidence';
import { blastCountLabels } from '../dashboard/presentation.mjs';
import { countLabel } from '../text.mjs';
const cardBase = { padding: 'space.150', borderWidth: 'border.width', borderRadius: 'radius.small' };
const card = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border' });
const lateCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.danger' });
const impactedCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.warning' });
const simulatedCard = xcss({ ...cardBase, borderStyle: 'dashed', borderColor: 'color.border.information' });
const byState = { late: lateCard, impacted: impactedCard, buffered: card, neutral: card };
const compactCardBase = { ...cardBase, width: '240px', maxWidth: '100%' };
const compactCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border' });
const compactLateCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border.danger' });
const compactImpactedCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border.warning' });
const compactSimulatedCard = xcss({ ...compactCardBase, borderStyle: 'dashed', borderColor: 'color.border.information' });
const compactByState = { late: compactLateCard, impacted: compactImpactedCard, buffered: compactCard, neutral: compactCard };
const states = { late: 'removed', impacted: 'moved', buffered: 'default', neutral: 'default' };
const changeLabel = (item) => item.done ? 'Done'
  : item.state === 'late' ? item.simulated ? `Simulated +${item.simulated} days` : `${item.daysLate} days late`
    : item.state === 'impacted' ? `Impacted: ${item.impactedDate || 'date unknown'}`
      : item.state === 'buffered' ? `Buffer absorbed: ${item.absorbedSlack} days`
      : item.absorbedSlack ? `${item.absorbedSlack} days of delay absorbed` : 'No projected delay';
function IssueCard({ issue, baseline, critical, inspect, siteUrl, compact = false }) {
  const changed = baseline && (baseline.state !== issue.state || baseline.impactedDate !== issue.impactedDate);
  return (
    <Box
      xcss={compact
        ? changed ? compactSimulatedCard : compactByState[issue.state]
        : changed ? simulatedCard : byState[issue.state]}
      role="article"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') inspect(issue.key); }}
    >
      <Stack space="space.075">
        <Link href={`${siteUrl}/browse/${encodeURIComponent(issue.key)}`} openNewTab>{issue.key} | {issue.summary}</Link>
        <Inline space="space.100" shouldWrap>
          <Lozenge appearance={states[issue.state]}>{changeLabel(issue)}</Lozenge>
          {changed ? <Lozenge appearance="new">Simulated change</Lozenge> : null}
          {critical ? <Lozenge appearance="inprogress">Critical chain</Lozenge> : null}
        </Inline>
        <Text>
          {compact
            ? `${issue.status} | Due: ${issue.plannedDate ?? 'No date'}`
            : `${issue.assignee} | ${issue.status} | Due: ${issue.plannedDate ?? 'No date'}`}
        </Text>
        {changed ? <Text>Live: {baseline.impactedDate ?? baseline.plannedDate ?? 'No date'} {'->'} Simulated: {issue.impactedDate ?? issue.plannedDate ?? 'No date'}</Text> : null}
        {!compact && issue.upstream.length ? <Text>Blocked by: {issue.upstream.join(', ')}</Text> : null}
        {!compact && issue.downstream.length ? <Text>Blocks: {issue.downstream.join(', ')}</Text> : null}
        {!compact && !issue.inRelease ? <Text>Outside selection</Text> : null}
        <Button appearance="subtle" spacing="compact" onClick={() => inspect(issue.key)}>
          {compact ? `Details: ${issue.key}` : `Details for ${issue.key}`}
        </Button>
      </Stack>
    </Box>
  );
}
const listOption = (label, value) => ({ label, value });
export function BlastRadiusPanel({
  projectKey,
  data,
  loading,
  error,
  evidence,
  onRefresh,
}) {
  const [simKey, setSimKey] = useState('');
  const [simDays, setSimDays] = useState('3');
  const [layout, setLayout] = useState('graph');
  const [group, setGroup] = useState('');
  const [hideNeutral, setHideNeutral] = useState(false);
  const [showUnrelated, setShowUnrelated] = useState(false);
  const [detail, setDetail] = useState('');
  const [offset, setOffset] = useState(0);
  const [stepsPerView, setStepsPerView] = useState(4);
  const validSlip = /^\d{1,2}$/.test(simDays) && Number(simDays) <= 60;
  const live = useMemo(() => data && computeBlastRadius(data), [data]);
  const sim = useMemo(() => data && simKey && validSlip ? computeBlastRadius(data, { key: simKey, days: Number(simDays) }) : null,
    [data, simKey, simDays, validSlip]);
  const baseByKey = useMemo(() => new Map((live?.items ?? []).map((issue) => [issue.key, issue])), [live]);
  const shown = sim ?? live;
  const issueDetails = shown?.items.find((issue) => issue.key === detail);
  const groups = [...new Set((shown?.items ?? []).flatMap((issue) => issue.groups))].sort();
  const cascadeKeys = new Set(shown?.findings.cascadeKeys || []);
  const unrelatedCount = (shown?.items || [])
    .filter((issue) => issue.state === 'neutral' && !cascadeKeys.has(issue.key)).length;
  const filtered = (shown?.items ?? []).filter((issue) => (!group || issue.groups.includes(group))
    && (showUnrelated || cascadeKeys.has(issue.key))
    && (!hideNeutral || issue.state !== 'neutral'));
  const levels = [...new Set(filtered.map((issue) => issue.level))].sort((a, b) => a - b);
  const visibleLevels = levels.slice(offset, offset + stepsPerView);
  const affectedKeys = new Set([
    ...(shown?.findings.blockedItems.map((issue) => issue.key) ?? []),
    ...(shown?.findings.bufferedItems.map((issue) => issue.key) ?? []),
  ]);
  const affectedGroups = [...new Set((shown?.items ?? [])
    .filter((issue) => affectedKeys.has(issue.key)).flatMap((issue) => issue.groups))].sort();
  const counts = blastCountLabels(shown?.findings);
  const pageStart = Math.floor(offset / 30) * 30;
  const renderIssue = (issue, compact = false) => (
    <IssueCard key={issue.key} issue={issue} baseline={sim ? baseByKey.get(issue.key) : null}
      critical={shown.findings.criticalChain.includes(issue.key)} inspect={setDetail}
      siteUrl={data.siteUrl} compact={compact} />
  );
  return (
    <Stack space="space.200">
      <Tabs id="release-verdict">
        <TabList><Tab>Blast Radius</Tab></TabList>
        <TabPanel>
          <Stack space="space.200">
            <Inline space="space.150" alignBlock="end" shouldWrap>
              <Text>Project: {projectKey}</Text>
              <Text>Release: {data?.fixVersion || 'All project issues'}</Text>
              <Button isDisabled={loading || !projectKey} onClick={onRefresh}>Refresh live data</Button>
            </Inline>
            {loading ? <Inline space="space.100"><Spinner size="small" /><Text>Reading Jira issues and dependency links...</Text></Inline> : null}
            {error ? <SectionMessage title="Could not load Blast Radius" appearance="error"><Text>{error}</Text></SectionMessage> : null}
            {/* Same shared evidence state as Home, Ghost, and Courtroom. */}
            <EvidenceNotice evidence={evidence} title="Ghost history is incomplete" />
            {data && shown ? (
              <Stack space="space.200">
                <Text>Computed {new Date(data.computedAt).toLocaleString()} | {data.nodes.length} visible issues loaded ({data.releaseCount} in selection)</Text>
                {data.partial || data.limited ? <SectionMessage appearance="warning" title="Partial graph">
                  <Text>{dependencyGraphWarning(data)}</Text>
                </SectionMessage> : null}
                {shown.cycles.length ? <SectionMessage appearance="warning" title="Dependency cycle detected">
                  <Text>{shown.cycles.map((path) => path.join(' -> ')).join('; ')}. Loop edges are excluded from scheduling.</Text>
                </SectionMessage> : null}
                <Inline space="space.150" shouldWrap>
                  {/* Late issues = every card the cascade marks late; blockers = the subset that still blocks open work. */}
                  <Lozenge appearance="removed">{counts.late}</Lozenge>
                  <Lozenge appearance="removed">{counts.lateBlockers}</Lozenge>
                  <Lozenge appearance="moved">{counts.impacted}</Lozenge>
                  {counts.buffered ? <Lozenge>{counts.buffered}</Lozenge> : null}
                  <Lozenge>{counts.owners}</Lozenge>
                  {shown.findings.unassignedTicketKeys.length
                    ? <Lozenge>{countLabel(shown.findings.unassignedTicketKeys.length, 'unassigned issue')}</Lozenge>
                    : null}
                  <Text>Earliest safe release date: {shown.findings.impliedReleaseDate ?? 'No date'}
                    {shown.uncertainReleaseDate || data.partial || data.limited || shown.cycles.length ? ' (incomplete evidence)' : ''}</Text>
                </Inline>
                {shown.findings.unassignedTicketKeys.length ? (
                  <Text>Unassigned: {shown.findings.unassignedTicketKeys.join(', ')}</Text>
                ) : null}
                {shown.findings.affectedOwners.length ? (
                  <Stack space="space.050">
                    <Text>
                      Affected: {shown.findings.affectedOwners.map(({ ownerId, name, ticketKeys }) => {
                        const graphOwner = data.teamworkGraph?.owners?.find((owner) => owner.ownerId === ownerId);
                        const teams = graphOwner?.teams?.map((team) => team.name).filter(Boolean) ?? [];
                        return `${name} (${ticketKeys.join(', ')})${teams.length ? ` | Teams: ${teams.join(', ')}` : ''}`;
                      }).join(' | ')}
                    </Text>
                    <Inline space="space.100" shouldWrap>
                      {data.teamworkGraph?.owners?.flatMap((owner) => (owner.teams ?? []).map((team) => (
                        team.url
                          ? <Link key={`${owner.ownerId}-${team.name}`} href={team.url} openNewTab>{team.name}</Link>
                          : <Text key={`${owner.ownerId}-${team.name}`}>{team.name}</Text>
                      )))}
                    </Inline>
                  </Stack>
                ) : null}
                {data.teamworkGraph && shown.findings.affectedOwners.length ? (
                  <SectionMessage
                    appearance={data.teamworkGraph.failed ? 'warning' : 'information'}
                    title={data.teamworkGraph.status === 'ready'
                      ? 'Affected teams enriched from Teamwork Graph'
                      : 'Team enrichment unavailable from Teamwork Graph'}
                  >
                    <Text>
                      {data.teamworkGraph.status === 'ready'
                        ? `${countLabel(data.teamworkGraph.sourceCount, 'team relationship')} loaded.`
                        : `${data.teamworkGraph.reason || 'No team data was returned.'} Owners above come from Jira assignees and the dependency cascade is unaffected.`}
                    </Text>
                  </SectionMessage>
                ) : null}
                {affectedGroups.length ? <Text>Affected components or labels: {affectedGroups.join(', ')}</Text> : null}
                <Inline space="space.150" alignBlock="end" shouldWrap>
                  <Stack space="space.050">
                    <Label labelFor="sim-ticket">What-if slip (read-only)</Label>
                    <Select inputId="sim-ticket" isClearable placeholder="Choose a non-Done ticket"
                      options={live.items.filter((issue) => !issue.done).map((issue) => listOption(`${issue.key} | ${issue.summary}`, issue.key))}
                      value={simKey ? listOption(`${simKey} | ${baseByKey.get(simKey)?.summary ?? ''}`, simKey) : null}
                      onChange={(option) => setSimKey(option?.value ?? '')} />
                  </Stack>
                  <Stack space="space.050"><Label labelFor="sim-days">Days (0-60)</Label>
                    <Textfield id="sim-days" type="number" min={0} max={60} value={simDays} onChange={(e) => setSimDays(e.target.value)} />
                  </Stack>
                  <ButtonGroup>
                    <Button isDisabled={!simKey || !validSlip || Number(simDays) === 0}
                      onClick={() => setSimDays(String(Number(simDays) - 1))}>-1 day</Button>
                    <Button isDisabled={!simKey || !validSlip || Number(simDays) === 60}
                      onClick={() => setSimDays(String(Number(simDays) + 1))}>+1 day</Button>
                    <Button isDisabled={!simKey} onClick={() => { setSimKey(''); setSimDays('3'); }}>Reset to live</Button>
                  </ButtonGroup>
                </Inline>
                {simKey && !validSlip ? <Text>Enter a whole number from 0 to 60.</Text> : null}
                {sim ? <SectionMessage appearance="information" title={`Simulation: ${simKey} +${simDays} days`}>
                  <Text>Jira has not changed. Live projected release: {live.findings.impliedReleaseDate ?? 'No date'}.</Text>
                </SectionMessage> : null}
                <Inline space="space.150" alignBlock="end" shouldWrap>
                  <ButtonGroup>
                    <Button isSelected={layout === 'graph'} onClick={() => { setLayout('graph'); setOffset(0); }}>Dependency graph</Button>
                    <Button isSelected={layout === 'list'} onClick={() => { setLayout('list'); setOffset(0); }}>Accessible list</Button>
                    <Button isSelected={hideNeutral} onClick={() => { setHideNeutral(!hideNeutral); setOffset(0); }}>Hide unaffected</Button>
                  </ButtonGroup>
                  {unrelatedCount ? (
                    <Button
                      appearance="subtle"
                      isSelected={showUnrelated}
                      onClick={() => { setShowUnrelated(!showUnrelated); setOffset(0); }}
                    >
                      {showUnrelated ? `Hide ${unrelatedCount} unrelated "No projected delay" issues` : `Show ${unrelatedCount} unrelated "No projected delay" issues`}
                    </Button>
                  ) : null}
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
                    <Inline space="space.100" alignBlock="start" shouldWrap>
                      {visibleLevels.map((level, index) => (
                        <Inline key={level} space="space.100" alignBlock="start">
                          {index > 0
                            ? <Icon glyph="arrow-right" label={`Dependency step ${level}`} />
                            : null}
                          <Stack space="space.100">
                            <Heading size="small">{level === 0 ? 'Upstream' : `Dependency step ${level}`}</Heading>
                            <Inline space="space.100" alignBlock="start" shouldWrap>
                              {filtered.filter((issue) => issue.level === level)
                                .map((issue) => renderIssue(issue, true))}
                            </Inline>
                          </Stack>
                        </Inline>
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
                    <Heading size="small">{issueDetails.key} | {issueDetails.summary}</Heading>
                    <Text>{issueDetails.assignee} | {issueDetails.status} | Planned: {issueDetails.plannedDate ?? 'No date'} | Impacted: {issueDetails.impactedDate ?? 'No date'}</Text>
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
