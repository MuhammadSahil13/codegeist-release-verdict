import React, { useEffect, useState } from 'react';
import { Button, Inline, Label, Link, Lozenge, SectionMessage, Stack, Text, TextArea } from '@forge/react';
import { rovo } from '@forge/bridge';
import { buildCourtroomCases, historicalFindingsForCourtroom } from '../courtroom/logic.mjs';
import {
  affectedOwnerTeamLabels,
  assignedBlastOwners,
  blastImpactSummary,
  projectedShipDate,
} from '../dashboard/presentation.mjs';
import { advisorSurface } from '../dashboard/operator.mjs';
import { evidenceSpaceLabel, groupConfluenceEvidence } from '../dashboard/evidence-identity.mjs';

const prompts = [
  ['readiness', 'Can we ship?', 'Can we ship today, and what evidence is missing?'],
  ['blockers', 'What is blocked?', 'Which exact tickets are blocking this release?'],
  ['history', 'What happened before?', 'Show past risks with Jira and Confluence evidence.'],
  ['owners', 'Who owns risky work?', 'Who owns the blockers and which teams can this site verify?'],
  ['verdict', 'Saved verdict', 'Show the Courtroom decision and link its saved Confluence page.'],
  ['setup', 'Prepare demo', 'Plan the Shopping App v2.0 demo setup. Read the destination and preview only; do not create or reset records.'],
  ['rescue', 'Make a rescue plan', 'Propose the smallest safe rescue plan without changing records.'],
];

const agentName = 'Release Verdict Agent';
const agentKey = 'release-verdict-advisor';

export function AdvisorPanel(props) {
  if (!props.visible) return null;
  const scope = JSON.stringify([props.sourcePanel, props.graph?.projectKey, props.releaseLabel]);
  return <ScopedAdvisorPanel key={scope} {...props} />;
}

function ScopedAdvisorPanel({ visible, sourcePanel, graph, blast, history, evidence, verdict,
  releaseLabel, onOpenCourtroom, onPrepareDemo }) {
  const origin = advisorSurface(sourcePanel);
  const [selectedTab, setTab] = useState(null);
  const [rescueDismissed, setRescueDismissed] = useState(false);
  const tab = selectedTab || origin.tab;
  const [rovoStatus, setRovoStatus] = useState('Checking');
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [question, setQuestion] = useState('');
  const [opening, setOpening] = useState(false);
  const [launchError, setLaunchError] = useState('');
  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    Promise.resolve().then(() => rovo.isEnabled()).then((enabled) => {
      if (active) setRovoStatus(enabled ? 'Ready' : 'Unavailable on this site');
    }).catch(() => {
      if (active) setRovoStatus('Could not check');
    });
    return () => { active = false; };
  }, [statusAttempt, visible]);

  const open = async () => {
    if (!graph?.projectKey || rovoStatus !== 'Ready' || opening) return;
    setLaunchError('');
    setOpening(true);
    try {
      await rovo.open({
        type: 'forge', agentName, agentKey,
      });
    } catch {
      setLaunchError('Could not open the Agent in Rovo Chat. Nothing changed. Try again, or use the read-only briefing below.');
    } finally {
      setOpening(false);
    }
  };
  if (!visible) return null;
  if (!graph || !blast) return <Text>Waiting for Jira release evidence.</Text>;

  const releaseKeys = graph.nodes.filter((node) => node.inRelease).map(({ key }) => key);
  const scopedHistory = historicalFindingsForCourtroom(history, releaseKeys);
  const cases = buildCourtroomCases({ graph, blast, history: scopedHistory });
  const blockers = blast.findings.activeBlockers;
  const matches = groupConfluenceEvidence([...scopedHistory.jiraFindings, ...scopedHistory.confluenceFindings]).slice(0, 6);
  const datesUncertain = Boolean(graph.partial || graph.limited || blast.cycles.length || blast.uncertainReleaseDate);
  const projected = projectedShipDate(graph, blast);
  const insufficient = evidence?.state !== 'complete' || datesUncertain || !cases.releaseCount || cases.riskLevel === 'UNKNOWN';
  const decision = cases.riskLevel === 'HIGH' ? 'Wait' : insufficient ? 'Need more evidence'
    : cases.actionPlan.recommendedVerdict === 'Approve Release' ? 'Ship' : 'Wait';
  const briefingTitle = {
    readiness: decision,
    blockers: 'Overdue dependency blockers',
    history: 'Historical evidence for this release',
    owners: 'Risk owners and team evidence',
    verdict: 'Saved Confluence verdict',
    setup: 'Plan the demo setup',
    rescue: 'Proposed release changes',
  }[tab];
  const owners = assignedBlastOwners(blast.findings.affectedOwners);
  const impactSummary = blastImpactSummary(blast.findings);
  const teamLookupFailed = Boolean(graph.teamworkGraph?.failed);
  const teams = affectedOwnerTeamLabels(blast.findings.affectedOwners, graph.teamworkGraph?.owners);
  const rescue = cases.actionPlan;
  const namedRelease = releaseLabel && releaseLabel !== 'All project issues';
  const proposedDeferrals = namedRelease ? rescue.deferKeys : [];
  const proposedDates = datesUncertain ? [] : (rescue.compressionPlan?.proposedUpdates || [])
    .filter(({ currentDueDate, proposedDueDate }) => proposedDueDate && currentDueDate !== proposedDueDate);
  const saved = verdict?.status === 'saved' && verdict.url;
  const questionFor = (id) => ('Jira project ' + graph.projectKey + '. Release: '
    + (releaseLabel || 'All project issues') + '. '
    + (prompts.find(([preset]) => preset === id)?.[2] || prompts[0][2])
    + ' Read only. Do not change records.').slice(0, 800);
  const suggestedQuestion = questionFor(tab);
  const choosePreset = (id) => {
    setTab(id);
    setQuestion(questionFor(id));
    setLaunchError('');
    setRescueDismissed(false);
  };
  const visibleDates = proposedDates.slice(0, 6);
  return (
    <Stack space="space.150">
      <Inline space="space.100" shouldWrap>
        <Lozenge appearance={rovoStatus === 'Ready' ? 'success' : 'default'}>Rovo: {rovoStatus}</Lozenge>
        <Text>{origin.label} · {graph.projectKey} · {releaseLabel}</Text>
        <Text>The Advisor briefing is read-only. Open Rovo Chat does not send a prompt; review and send any question in Rovo Chat yourself. Any write still requires separate confirmation.</Text>
      </Inline>
      {rovoStatus === 'Could not check' ? (
        <Button onClick={() => { setRovoStatus('Checking'); setStatusAttempt((value) => value + 1); }}>Check Rovo again</Button>
      ) : null}
      <Inline space="space.075" shouldWrap>
        {prompts.map(([id, label]) => (
          <Button key={id} appearance={tab === id ? 'primary' : 'subtle'}
            isSelected={tab === id} onClick={() => choosePreset(id)}>{label}</Button>
        ))}
      </Inline>
      <SectionMessage appearance={tab === 'readiness' && decision !== 'Ship' ? 'warning' : 'information'} title={briefingTitle}>
        {cases.releaseCount ? <Text>{cases.doneCount} of {cases.releaseCount} selected Jira issues are Done.</Text>
          : <Text>No issues are visible in this release selection.</Text>}
        <Text>{impactSummary}</Text>
        <Text>Dependency reach is structural; buffer-absorbed work is not projected-delay impacted.</Text>
        {insufficient ? <Text>{evidence?.reason || 'Not all release evidence is available yet.'}</Text> : null}
        {datesUncertain ? <Text>Some dependency dates cannot be trusted yet. Review the chain in Blast.</Text> : null}
        {tab === 'readiness' ? <Stack space="space.050">
          <Text>{insufficient ? 'Review the missing evidence before deciding whether to ship.' : cases.actionPlan.oneLineRecommendation}</Text>
          <Text>{projected ? 'Projected ship date: ' + projected : 'No reliable projected ship date is available.'}</Text>
          {evidence?.coverageLabel ? <Text>Ghost history: {evidence.coverageLabel}</Text> : null}
        </Stack> : null}
        {tab === 'blockers' ? (blockers.length ? blockers.slice(0, 8).map((item) => (
          <Link key={item.key} href={graph.siteUrl + '/browse/' + item.key} openNewTab>
            {item.key}: {item.summary} ({item.daysLate} {item.daysLate === 1 ? 'day' : 'days'} late)
          </Link>
        )) : <Text>No overdue blockers were found in the visible Jira data.</Text>) : null}
        {tab === 'history' ? (matches.length ? matches.map((item) => (
          <Stack key={item.source + item.id} space="space.050">
            <Text>{item.title}</Text>
            {item.url ? <Link href={item.url} openNewTab>{'Open source' + (evidenceSpaceLabel(item) ? ' · ' + evidenceSpaceLabel(item) : '')}</Link> : null}
            {(item.evidenceCopies || []).map((copy) => copy.url ? (
              <Link key={copy.url} href={copy.url} openNewTab>{'Open related copy' + (evidenceSpaceLabel(copy) ? ' · ' + evidenceSpaceLabel(copy) : '')}</Link>
            ) : null)}
          </Stack>
        )) : <Text>No historical matches are available to cite yet.</Text>) : null}
        {tab === 'owners' ? (
          <>
            {teamLookupFailed ? <Text>Team data temporarily unavailable. Jira assignees are still listed.</Text> : null}
            {owners.length ? owners.map((owner) => {
              const verified = teams.find((entry) => entry.ownerId === owner.ownerId);
              return <Text key={owner.ownerId || owner.name}>{owner.name}: {owner.ticketKeys.join(', ')}{verified ? ' | ' + verified.teams.join(', ') : teamLookupFailed ? '' : ' | No team verified by Teamwork Graph'}</Text>;
            }) : <Text>No affected Jira assignees are visible.</Text>}
            {blast.findings.unassignedTicketKeys.length ? <Text>Unassigned affected issues: {blast.findings.unassignedTicketKeys.join(', ')}</Text> : null}
          </>
        ) : null}
        {tab === 'setup' ? (
          <Stack space="space.075">
            <Text>Preview which sample records are missing in the current Jira project and your chosen Confluence space. The preview does not write records.</Text>
            <Button appearance="subtle" onClick={onPrepareDemo}>Open demo setup review</Button>
          </Stack>
        ) : null}
        {tab === 'rescue' ? (
          <Text>This is a read-only proposal, not a decision to ship. No Jira or Confluence records changed.</Text>
        ) : null}
        {tab === 'verdict' && !saved ? <Text>No saved verdict link is available for this selection.</Text> : null}
        {tab === 'verdict' && saved ? (
          <Stack space="space.050">
            <Text>{verdict.decision?.label ? 'Saved decision: ' + verdict.decision.label : 'Open the saved page to read its decision.'}</Text>
            <Link href={verdict.url} openNewTab>{verdict.title}</Link>
            <Text>This record is from its save time. The live recommendation is not written back automatically.</Text>
          </Stack>
        ) : null}
      </SectionMessage>
      {tab === 'rescue' && !rescueDismissed ? (
        <SectionMessage appearance={insufficient ? 'warning' : 'information'} title="Rescue plan preview">
          <Stack space="space.100">
            {insufficient ? <Text>Some evidence is missing. Check the sources before acting on this plan.</Text> : null}
            {!namedRelease ? <Text>Select a named Jira release to preview removing issues from its scope.</Text> : null}
            {datesUncertain ? <Text>Date changes are withheld because the dependency dates cannot be verified.</Text> : null}
            {!proposedDeferrals.length && !proposedDates.length ? (
              <Stack space="space.050">
                <Text>No safe scope or due-date edits can be proposed from this evidence. Resolve or verify these dependencies first:</Text>
                {blockers.slice(0, 5).map((blocker) => (
                  <Text key={blocker.key}>{blocker.key}: {blocker.summary}. Review with its Jira assignee; blocks {blocker.blocks.join(', ')}.</Text>
                ))}
              </Stack>
            ) : null}
            {proposedDeferrals.map((key) => (
              <Stack key={'defer-' + key} space="space.050">
                <Link href={graph.siteUrl + '/browse/' + key} openNewTab>{key}</Link>
                <Text>Before: Included in {releaseLabel}. After: Removed from {releaseLabel}.</Text>
                <Text>This reduces release scope. Recheck the remaining release before deciding to ship.</Text>
              </Stack>
            ))}
            {visibleDates.map(({ key, currentDueDate, proposedDueDate }) => (
              <Stack key={'date-' + key} space="space.050">
                <Link href={graph.siteUrl + '/browse/' + key} openNewTab>{key}</Link>
                <Text>Before: {currentDueDate ? 'Due ' + currentDueDate : 'No due date'}. After: Due {proposedDueDate}.</Text>
                <Text>Check the new date with the owner. A schedule change does not resolve the blocker.</Text>
              </Stack>
            ))}
            {proposedDates.length > visibleDates.length ? (
              <Text>Showing {visibleDates.length} of {proposedDates.length} proposed date changes. Review the full proposal in Courtroom.</Text>
            ) : null}
            <Text>Review these options in Courtroom. This preview cannot apply changes.</Text>
            <Button appearance="subtle" onClick={() => setRescueDismissed(true)}>Dismiss rescue preview</Button>
          </Stack>
        </SectionMessage>
      ) : null}
      {rovoStatus === 'Ready' ? (
        <Stack space="space.050">
          <Label labelFor="release-agent-question">Draft question for Rovo (optional)</Label>
          <TextArea id="release-agent-question" name="release-agent-question" value={question}
            maxLength={800} onChange={(event) => setQuestion(event.target.value)} />
          <Text>{question.length}/800 characters. Opening Rovo does not send this draft.</Text>
          <Text>Suggested read-only question: {suggestedQuestion}</Text>
          {question ? <Button appearance="subtle" onClick={() => setQuestion('')}>Clear draft</Button> : null}
          <Text>Review the draft, then type or paste the question into Rovo Chat yourself.</Text>
        </Stack>
      ) : null}
      <Inline space="space.100" shouldWrap>
        <Button appearance="primary" isDisabled={rovoStatus !== 'Ready' || opening} onClick={open}>
          {opening ? 'Opening Rovo Chat without a prompt…' : 'Open Rovo Chat (no prompt sent)'}
        </Button>
        <Button appearance="subtle" onClick={onOpenCourtroom}>Review Courtroom evidence</Button>
      </Inline>
      {launchError ? <SectionMessage appearance="warning" title="Agent unavailable"><Text>{launchError}</Text></SectionMessage> : null}
    </Stack>
  );
}
