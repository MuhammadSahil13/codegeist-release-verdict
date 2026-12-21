import { recoveryExplanation } from '../blast-radius/recovery-copy.mjs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box, Button, ButtonGroup, Heading, Icon, Inline, Label, Link, Lozenge, SectionMessage,
  Select, Spinner, Stack, Text, Textfield, xcss,
} from '@forge/react';
import {
  buildScheduleCompressionPlan,
  computeBlastRadius,
  summarizeSimulationTradeoff,
} from '../blast-radius/graph.mjs';
import { dependencyGraphWarning } from '../dashboard/history.mjs';
import {
  affectedOwnerTeamLabels,
  assignedBlastOwners,
  blastImpactCounts,
  blastImpactSummary,
  blastPlainHeadline,
} from '../dashboard/presentation.mjs';
import { EvidenceNotice } from './evidence';
import { countLabel } from '../text.mjs';

const cardBase = { padding: 'space.150', borderWidth: 'border.width', borderRadius: 'radius.small' };
const card = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border' });
const kpiCard = xcss({
  ...cardBase,
  backgroundColor: 'elevation.surface.sunken',
  borderStyle: 'solid',
  borderColor: 'color.border',
  width: '260px',
  maxWidth: '100%',
});
const lateCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.danger' });
const impactedCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.warning' });
const doneCard = xcss({ ...cardBase, borderStyle: 'solid', borderColor: 'color.border.success' });
const simulatedCard = xcss({ ...cardBase, borderStyle: 'dashed', borderColor: 'color.border.information' });

// Compressed-window ("buffered") tickets are highlighted in amber because their working window shrank.
const byState = { late: lateCard, impacted: impactedCard, buffered: impactedCard, neutral: card };
const compactCardBase = { ...cardBase, width: '250px', maxWidth: '100%' };
const compactCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border' });
const compactLateCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border.danger' });
const compactImpactedCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border.warning' });
const compactDoneCard = xcss({ ...compactCardBase, borderStyle: 'solid', borderColor: 'color.border.success' });
const compactSimulatedCard = xcss({ ...compactCardBase, borderStyle: 'dashed', borderColor: 'color.border.information' });
const compactByState = {
  late: compactLateCard,
  impacted: compactImpactedCard,
  buffered: compactImpactedCard,
  neutral: compactCard,
};

const states = { late: 'removed', impacted: 'moved', buffered: 'moved', neutral: 'default' };

/**
 * Clear, plain-English Butterfly Effect column labels.
 */
function rippleStageLabel(level, maxLevel) {
  if (level === 0) return 'Main Blocker';
  if (level === maxLevel && maxLevel >= 1) return 'Launch Impact';
  return 'Blocked Stories';
}

const changeLabel = (item) => {
  if (item.done) return 'Done (Cleared)';
  if (item.state === 'late') {
    return item.simulated ? `Simulated +${item.simulated}d` : `${item.daysLate}d late`;
  }
  if (item.state === 'impacted') {
    return `Pushed to ${item.impactedDate || 'date unknown'}`;
  }
  if (item.state === 'buffered') {
    return `Window shrunk -${item.absorbedSlack}d`;
  }
  return 'On track';
};

function IssueCard({ issue, baseline, critical, inspect, siteUrl, compact = false }) {
  const changed = baseline && (baseline.state !== issue.state || baseline.impactedDate !== issue.impactedDate);
  const cardXcss = compact
    ? (changed ? compactSimulatedCard : issue.done ? compactDoneCard : compactByState[issue.state])
    : (changed ? simulatedCard : issue.done ? doneCard : byState[issue.state]);

  return (
    <Box
      xcss={cardXcss}
      role="article"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') inspect(issue.key); }}
    >
      <Stack space="space.075">
        <Link href={`${siteUrl}/browse/${encodeURIComponent(issue.key)}`} openNewTab>
          {issue.key} · {issue.summary}
        </Link>
        <Inline space="space.075" shouldWrap>
          <Lozenge appearance={issue.done ? 'success' : states[issue.state]}>
            {changeLabel(issue)}
          </Lozenge>
          {changed ? <Lozenge appearance="new">Simulated</Lozenge> : null}
          {critical ? <Lozenge appearance="inprogress">Critical chain</Lozenge> : null}
          {issue.downstreamCount > 0 ? (
            <Lozenge appearance="default">
              Chain reaches {issue.downstreamCount} downstream {issue.downstreamCount === 1 ? 'ticket' : 'tickets'}
            </Lozenge>
          ) : null}
        </Inline>
        <Text>
          {issue.assignee} · {issue.status} · Due: {issue.plannedDate ?? 'No date'}
          {issue.remainingDays > 0 ? ` · Est: ${issue.remainingDays}d` : ''}
        </Text>
        {issue.compressedWindow ? (
          <Text>{issue.compressedWindow.warning}</Text>
        ) : null}
        {changed ? (
          <Text>
            Live: {baseline.impactedDate ?? baseline.plannedDate ?? 'No date'} {'->'} Simulated: {issue.impactedDate ?? issue.plannedDate ?? 'No date'}
          </Text>
        ) : null}
        {issue.downstream.length ? (
          <Text>{'└──►'} Blocks: {issue.downstream.join(', ')}</Text>
        ) : null}
        {!compact && issue.upstream.length ? (
          <Text>Blocked by: {issue.upstream.join(', ')}</Text>
        ) : null}
        {!compact && !issue.inRelease ? <Text>Outside release selection</Text> : null}
        <Button appearance="subtle" spacing="compact" onClick={() => inspect(issue.key)}>
          {compact ? `Inspect ${issue.key}` : `Details for ${issue.key}`}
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
  onTeamLookupStatus,
}) {
  const [dismissedCompression, setDismissedCompression] = useState(null);
  const [simKey, setSimKey] = useState('');
  const [simDays, setSimDays] = useState('3');
  const [layout, setLayout] = useState('graph');
  const [group, setGroup] = useState('');
  const [showStandalone, setShowStandalone] = useState(false);
  const [detail, setDetail] = useState('');
  const [offset, setOffset] = useState(0);
  const [stepsPerView, setStepsPerView] = useState(4);

  const validSlip = /^\d{1,2}$/.test(simDays) && Number(simDays) <= 60;
  const live = useMemo(() => data && computeBlastRadius(data), [data]);
  const sim = useMemo(
    () => (data && simKey && validSlip ? computeBlastRadius(data, { key: simKey, days: Number(simDays) }) : null),
    [data, simKey, simDays, validSlip],
  );
  const baseByKey = useMemo(() => new Map((live?.items ?? []).map((issue) => [issue.key, issue])), [live]);
  const shown = sim ?? live;
  const teamLookupCallback = useRef(onTeamLookupStatus);
  useEffect(() => { teamLookupCallback.current = onTeamLookupStatus; }, [onTeamLookupStatus]);
  useEffect(() => {
    if (loading || error || !data || !live) return;
    const hasAssignees = assignedBlastOwners(live.findings.affectedOwners).length > 0;
    const reported = data.teamworkGraph?.status;
    const status = !hasAssignees && !data.partial && !data.limited ? 'not-needed'
      : (data.partial || data.limited) && reported !== 'unavailable' ? 'partial'
        : ['ready', 'unavailable', 'partial'].includes(reported) ? reported : 'unavailable';
    teamLookupCallback.current?.(status);
  }, [data, error, live, loading]);
  const simTradeoff = useMemo(
    () => (sim ? summarizeSimulationTradeoff(live, sim, simKey, Number(simDays)) : null),
    [live, sim, simKey, simDays],
  );
  const compressionPlan = useMemo(
    () => (shown ? buildScheduleCompressionPlan(shown) : null),
    [shown],
  );

  const compressionKey = compressionPlan && JSON.stringify([projectKey, data?.fixVersion, simKey, simDays, compressionPlan]);
  const incompleteProjection = Boolean(data?.partial || data?.limited || shown?.cycles.length || shown?.uncertainReleaseDate || live?.cycles.length || live?.uncertainReleaseDate);
  const issueDetails = shown?.items.find((issue) => issue.key === detail);
  const groups = [...new Set((shown?.items ?? []).flatMap((issue) => issue.groups))].sort();
  const cascadeKeys = new Set(shown?.findings.cascadeKeys || []);
  const standaloneCount = (shown?.items || [])
    .filter((issue) => issue.state === 'neutral' && !cascadeKeys.has(issue.key)).length;

  // Show only the linked domino chain by default; standalone tickets stay tucked in a quiet footer link.
  const filtered = (shown?.items ?? []).filter((issue) =>
    (!group || issue.groups.includes(group))
    && (showStandalone || cascadeKeys.has(issue.key)),
  );
  const levels = [...new Set(filtered.map((issue) => issue.level))].sort((a, b) => a - b);
  const maxLevel = levels.length ? levels[levels.length - 1] : 0;
  const visibleLevels = levels.slice(offset, offset + stepsPerView);
  const pageStart = Math.floor(offset / 30) * 30;

  const renderIssue = (issue, compact = false) => (
    <IssueCard
      key={issue.key}
      issue={issue}
      baseline={sim ? baseByKey.get(issue.key) : null}
      critical={shown.findings.criticalChain.includes(issue.key)}
      inspect={setDetail}
      siteUrl={data.siteUrl}
      compact={compact}
    />
  );

  const topBlocker = shown?.findings.activeBlockers?.[0] || shown?.findings.lateIssues?.[0] || null;
  const impactCounts = blastImpactCounts(shown?.findings);
  const impactSummary = blastImpactSummary(shown?.findings);
  const ownerNames = assignedBlastOwners(shown?.findings.affectedOwners).map((owner) => owner.name);
  const teamLabels = affectedOwnerTeamLabels(shown?.findings.affectedOwners, data?.teamworkGraph?.owners);
  const shipStatusAtRisk = Boolean(
    shown && (shown.findings.activeBlockers.length || shown.findings.blockedItems.length || shown.findings.bufferedItems.length),
  );

  const hasLateBlockers = Boolean(shown?.findings.activeBlockers.length);

  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">
        Butterfly Effect follows Jira dependency links to show which blockers delay downstream stories and shift your projected ship date.
      </Text>
      <Inline space="space.150" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance="new">{data?.fixVersion || 'All project issues'}</Lozenge>
          <Text>
            {data ? `${data.releaseCount} stories in release` : ''}
          </Text>
        </Inline>
        <Inline space="space.100" alignBlock="center">
          <Button
            appearance="subtle"
            isSelected={layout === 'list'}
            onClick={() => { setLayout(layout === 'graph' ? 'list' : 'graph'); setOffset(0); }}
          >
            {layout === 'graph' ? 'List view' : 'Impact chain'}
          </Button>
          <Button isDisabled={loading || !projectKey} onClick={onRefresh}>
            Refresh live data
          </Button>
        </Inline>
      </Inline>

      {loading ? (
        <Inline space="space.100">
          <Spinner size="small" />
          <Text>Reading Jira issues and dependency links...</Text>
        </Inline>
      ) : null}
      {error ? (
        <SectionMessage title="Could not load Blast Radius" appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}

      <EvidenceNotice evidence={evidence} title="Ghost history is incomplete" />

      {data && shown ? (
        <Stack space="space.200">
          {/* 1. Plain-English Headline */}
          <SectionMessage
            appearance={shipStatusAtRisk ? 'warning' : 'confirmation'}
            title={blastPlainHeadline(shown, data)}
          >
            <Text>
              Computed {new Date(data.computedAt).toLocaleString()} · {countLabel(data.releaseCount, 'selected issue')} loaded; {countLabel(data.nodes.filter((issue) => !issue.inRelease).length, 'linked context issue')} loaded.
            </Text>
          </SectionMessage>

          {data.partial || data.limited ? (
            <SectionMessage appearance="warning" title="Partial dependency graph">
              <Text>{dependencyGraphWarning(data)}</Text>
            </SectionMessage>
          ) : null}
          {shown.cycles.length ? (
            <SectionMessage appearance="warning" title="Some tickets block each other">
              <Text>{shown.cycles.map((path) => path.join(' → ')).join('; ')}.</Text>
              <Text>A release date cannot be trusted while the loop exists. Confirm the actual blocker links in Jira, correct the mistaken link, then refresh.</Text>
            </SectionMessage>
          ) : null}

          {/* 2. Clean KPI Header — only show Delay Source & People when meaningful */}
          <Inline space="space.150" shouldWrap>
            <Box xcss={kpiCard}>
              <Stack space="space.050">
                <Text>Projected Ship Date</Text>
                <Heading size="small">
                  {shown.cycles.length || shown.uncertainReleaseDate || data.partial || data.limited
                    ? 'Not enough data to set a date'
                    : (shipStatusAtRisk ? 'At risk' : 'On track') + ': ' + (shown.findings.impliedReleaseDate ?? 'No date')}
                </Heading>
                <Text>
                  {data.releaseDate ? `Jira target ship date: ${data.releaseDate}` : 'No target ship date set in Jira.'}
                </Text>
              </Stack>
            </Box>

            {hasLateBlockers && topBlocker ? (
              <Box xcss={kpiCard}>
                <Stack space="space.050">
                  <Text>Root Delay</Text>
                  <Heading size="small">
                    {countLabel(shown.findings.activeBlockers.length, 'Late Blocker')}
                  </Heading>
                  <Button appearance="subtle" spacing="compact" onClick={() => setDetail(topBlocker.key)}>
                    Focus {topBlocker.key} ({topBlocker.daysLate}d late)
                  </Button>
                </Stack>
              </Box>
            ) : null}

            <Box xcss={kpiCard}>
              <Stack space="space.050">
                <Text>{sim ? 'Simulated delay and dependency reach' : 'Live delay and dependency reach'}</Text>
                <Heading size="small">
                  {countLabel(impactCounts.projectedDelayImpacted, 'projected-delay impacted issue')}
                </Heading>
                <Text>{impactSummary}</Text>
                <Text>Dependency reach is structural; buffer-absorbed work is not projected-delay impacted.</Text>
                {sim ? <Text>Live baseline: {blastImpactSummary(live.findings)} Jira has not changed.</Text> : null}
                <Text>
                  {ownerNames.length
                    ? `Owners: ${ownerNames.slice(0, 4).join(', ')}`
                    : 'Assignees not set yet on delayed or buffer-absorbed stories'}
                </Text>
              </Stack>
            </Box>
          </Inline>

          {/* Schedule Compression Hint when downstream slack exists */}
          {compressionPlan && !incompleteProjection && dismissedCompression !== compressionKey ? (
            <SectionMessage appearance="information" title="Rovo Schedule Compression Option">
              <Text>{compressionPlan.recommendation}</Text>
              <Text>This is a proposal. No Jira dates have changed.</Text>
              <Button appearance="subtle" onClick={() => setDismissedCompression(compressionKey)}>Dismiss proposal</Button>
            </SectionMessage>
          ) : null}

          {/* 3. Compact Priority-Aware What-If Simulator */}
          <Box xcss={card}>
            <Stack space="space.100">
              <Inline space="space.150" alignBlock="end" shouldWrap>
                <Stack space="space.050">
                  <Label labelFor="sim-ticket">What-if slip simulator (read-only)</Label>
                  <Select
                    inputId="sim-ticket"
                    isClearable
                    placeholder="Choose a non-Done story to test slip"
                    options={live.items
                      .filter((issue) => !issue.done && (issue.downstream.length > 0 || issue.upstream.length > 0 || cascadeKeys.has(issue.key)))
                      .map((issue) => listOption(`${issue.key} · ${issue.summary}`, issue.key))}
                    value={simKey ? listOption(`${simKey} · ${baseByKey.get(simKey)?.summary ?? ''}`, simKey) : null}
                    onChange={(option) => setSimKey(option?.value ?? '')}
                  />
                </Stack>
                <Stack space="space.050">
                  <Label labelFor="sim-days">Days (0–60)</Label>
                  <Textfield
                    id="sim-days"
                    type="number"
                    min={0}
                    max={60}
                    value={simDays}
                    onChange={(e) => setSimDays(e.target.value)}
                  />
                </Stack>
                <ButtonGroup>
                  <Button
                    isDisabled={!simKey || !validSlip || Number(simDays) === 0}
                    onClick={() => setSimDays(String(Number(simDays) - 1))}
                  >
                    -1d
                  </Button>
                  <Button
                    isDisabled={!simKey || !validSlip || Number(simDays) === 60}
                    onClick={() => setSimDays(String(Number(simDays) + 1))}
                  >
                    +1d
                  </Button>
                  <Button isDisabled={!simKey} onClick={() => { setSimKey(''); setSimDays('3'); }}>
                    Reset
                  </Button>
                </ButtonGroup>
                {groups.length ? (
                  <Stack space="space.050">
                    <Label labelFor="issue-group">Filter by component/label</Label>
                    <Select
                      inputId="issue-group"
                      isClearable
                      options={groups.map((name) => listOption(name, name))}
                      value={group ? listOption(group, group) : null}
                      onChange={(option) => { setGroup(option?.value ?? ''); setOffset(0); }}
                    />
                  </Stack>
                ) : null}
              </Inline>

              {simKey && !validSlip ? <Text>Enter a whole number from 0 to 60.</Text> : null}
              {simTradeoff ? (
                <SectionMessage
                  appearance={!incompleteProjection && simTradeoff.safeToDelay ? 'information' : 'warning'}
                  title={incompleteProjection ? 'What-if preview: partial evidence' : simTradeoff.safeToDelay ? 'What-if trade-off: Low priority impact' : 'What-if trade-off: review affected work'}
                >
                  <Text>{incompleteProjection ? 'Not all dependencies or dates could be verified. Do not use this preview to decide whether to slip.' : simTradeoff.headline}</Text>
                  <Text>{recoveryExplanation(live, sim, data, incompleteProjection)}</Text>
                  <Text>Reset returns to the live Jira baseline. It does not move dates or recover time in Jira.</Text>
                </SectionMessage>
              ) : null}
            </Stack>
          </Box>

          {/* 4. Domino Chain Graph or Secondary List View */}
          {!data.nodes.length ? (
            <Text>No visible issues in this selection.</Text>
          ) : !data.edges.length ? (
            <Text>No dependencies recorded yet. Add a Blocks link in Jira to build a domino chain.</Text>
          ) : null}

          {layout === 'graph' && data.edges.length ? (
            <Stack space="space.100">
              <Inline space="space.100" alignBlock="start" shouldWrap>
                {visibleLevels.map((level, index) => (
                  <Inline key={level} space="space.100" alignBlock="start">
                    {index > 0 ? <Icon glyph="arrow-right" label={rippleStageLabel(level, maxLevel)} /> : null}
                    <Stack space="space.100">
                      <Heading size="small">{rippleStageLabel(level, maxLevel)}</Heading>
                      <Inline space="space.100" alignBlock="start" shouldWrap>
                        {filtered.filter((issue) => issue.level === level)
                          .map((issue) => renderIssue(issue, true))}
                      </Inline>
                    </Stack>
                  </Inline>
                ))}
              </Inline>
              {levels.length > stepsPerView ? (
                <ButtonGroup>
                  <Button isDisabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 1))}>Earlier ripples</Button>
                  <Button isDisabled={offset + stepsPerView >= levels.length} onClick={() => setOffset(offset + 1)}>Later ripples</Button>
                  <Button isDisabled={stepsPerView <= 1} onClick={() => setStepsPerView(stepsPerView - 1)}>Zoom in</Button>
                  <Button isDisabled={stepsPerView >= 6} onClick={() => setStepsPerView(stepsPerView + 1)}>Zoom out</Button>
                </ButtonGroup>
              ) : null}
            </Stack>
          ) : (
            <Stack space="space.100">
              {filtered.slice(pageStart, pageStart + 30).map(renderIssue)}
              {filtered.length > 30 ? (
                <ButtonGroup>
                  <Button isDisabled={!pageStart} onClick={() => setOffset(pageStart - 30)}>Previous issues</Button>
                  <Button isDisabled={pageStart + 30 >= filtered.length} onClick={() => setOffset(pageStart + 30)}>Next issues</Button>
                </ButtonGroup>
              ) : null}
            </Stack>
          )}

          {!filtered.length && data.nodes.length ? (
            <Text>No domino-chain issues match the current filter.</Text>
          ) : null}

          {/* Quiet Footer Link for Standalone Tickets */}
          {standaloneCount ? (
            <Inline space="space.100" alignBlock="center">
              <Text>{countLabel(standaloneCount, 'standalone ticket')} not in this chain.</Text>
              <Button
                appearance="subtle"
                spacing="compact"
                onClick={() => { setShowStandalone(!showStandalone); setOffset(0); }}
              >
                {showStandalone ? 'Hide standalone' : 'Show all'}
              </Button>
            </Inline>
          ) : null}

          {/* Teamwork Graph Team Enrichment Note */}
          {shown.findings.unassignedTicketKeys.length ? (
            <SectionMessage appearance="warning" title="Affected issues without an assignee">
              {shown.findings.unassignedTicketKeys.map((key) => <Link key={key} href={`${data.siteUrl}/browse/${key}`} openNewTab>{key}</Link>)}
            </SectionMessage>
          ) : null}
          {data.teamworkGraph && ownerNames.length ? (
            <SectionMessage
              appearance={data.teamworkGraph.failed ? 'warning' : 'information'}
              title={data.teamworkGraph.failed
                ? 'Team data temporarily unavailable'
                : teamLabels.length
                  ? 'Teamwork Graph: verified teams for affected Jira assignees'
                  : 'Teamwork Graph found no visible teams for the affected Jira assignees'}
            >
              {teamLabels.map((owner) => (
                <Text key={owner.ownerId}>{owner.name}: {owner.teams.join(', ')}</Text>
              ))}
              <Text>
                {data.teamworkGraph.failed ? 'Refresh to retry. A failed lookup does not mean an assignee has no team. ' : ''}
                Jira assignees and the dependency chain are shown even when team data is missing.
              </Text>
            </SectionMessage>
          ) : null}

          {/* Detail Inspector */}
          {issueDetails ? (
            <Box xcss={card}>
              <Stack space="space.100">
                <Heading size="small">{issueDetails.key} · {issueDetails.summary}</Heading>
                <Text>
                  {issueDetails.assignee} · {issueDetails.status} · Priority: {issueDetails.priority} · Planned: {issueDetails.plannedDate ?? 'No date'} · Projected: {issueDetails.impactedDate ?? issueDetails.plannedDate ?? 'No date'}
                </Text>
                {issueDetails.compressedWindow ? <Text>{issueDetails.compressedWindow.warning}</Text> : null}
                <Text>Blocked by: {issueDetails.upstream.join(', ') || 'None'}</Text>
                <Text>Directly blocks: {issueDetails.downstream.join(', ') || 'None'}</Text>
                <Text>Chain reaches {issueDetails.downstreamCount} downstream {issueDetails.downstreamCount === 1 ? 'ticket' : 'tickets'}.</Text>
                <Inline space="space.100">
                  <Link href={`${data.siteUrl}/browse/${encodeURIComponent(issueDetails.key)}`} openNewTab>
                    Open {issueDetails.key} in Jira
                  </Link>
                  <Button appearance="subtle" onClick={() => setDetail('')}>Close details</Button>
                </Inline>
              </Stack>
            </Box>
          ) : null}
        </Stack>
      ) : null}
    </Stack>
  );
}
