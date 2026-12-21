import React, { useEffect, useState } from 'react';
import { Button, Inline, Link, Lozenge, SectionMessage, Stack, Text } from '@forge/react';
import { rovo } from '@forge/bridge';
import { buildCourtroomCases, historicalFindingsForCourtroom } from '../courtroom/logic.mjs';
import { uniqueReleaseFindings } from '../dashboard/evidence-identity.mjs';

const prompts = [
  ['readiness', 'Can we ship?', 'Can we ship today, and what evidence is missing?'],
  ['blockers', 'What’s blocked?', 'Which exact tickets are blocking this release?'],
  ['history', 'What happened before?', 'Show past risks with Jira and Confluence evidence.'],
  ['rescue', 'Make a rescue plan', 'Propose a rescue plan without changing any Jira or Confluence records.'],
];

export function AdvisorPanel({ graph, blast, history, evidence, verdict, releaseLabel, onOpenCourtroom }) {
  const [tab, setTab] = useState('readiness');
  const [rovoStatus, setRovoStatus] = useState('Checking');
  const [launchError, setLaunchError] = useState('');
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => rovo.isEnabled()).then((enabled) => {
      if (active) setRovoStatus(enabled ? 'Ready' : 'Unavailable on this site');
    }).catch(() => {
      if (active) setRovoStatus('Could not check');
    });
    return () => { active = false; };
  }, []);

  const open = async () => {
    setLaunchError('');
    try {
      await rovo.open({
        type: 'forge',
        agentName: 'Release Verdict Advisor',
        agentKey: 'release-verdict-advisor',
        prompt: 'Project: ' + graph.projectKey + '. Release: ' + releaseLabel
          + '. ' + prompts.find(([id]) => id === tab)[2] + ' Do not change any records.',
      });
    } catch {
      setLaunchError('Could not open Rovo Chat. The evidence below is still available.');
    }
  };
  if (!graph || !blast) return <Text>Waiting for Jira release evidence.</Text>;

  const cases = buildCourtroomCases({ graph, blast, history: historicalFindingsForCourtroom(history) });
  const blockers = blast.findings.activeBlockers;
  const matches = uniqueReleaseFindings(history?.scans).slice(0, 6);
  const datesUncertain = blast.cycles.length > 0 || blast.uncertainReleaseDate;
  const insufficient = evidence?.state !== 'complete' || datesUncertain || !cases.releaseCount || cases.riskLevel === 'UNKNOWN';
  const decision = cases.riskLevel === 'HIGH' ? 'Wait' : insufficient ? 'Need more evidence'
    : cases.actionPlan.recommendedVerdict === 'Approve Release' ? 'Ship' : 'Wait';
  return (
    <Stack space="space.150">
      <Inline space="space.100" shouldWrap>
        <Lozenge appearance={rovoStatus === 'Ready' ? 'success' : 'default'}>Rovo: {rovoStatus}</Lozenge>
        <Text>This local briefing is read-only. Rovo opens in Jira’s chat sidebar.</Text>
      </Inline>
      <Inline space="space.075" shouldWrap>
        {prompts.map(([id, label]) => (
          <Button key={id} appearance={tab === id ? 'primary' : 'subtle'}
            isSelected={tab === id} onClick={() => setTab(id)}>{label}</Button>
        ))}
      </Inline>
      <SectionMessage appearance={decision === 'Ship' ? 'information' : 'warning'} title={decision}>
        <Text>{cases.doneCount} of {cases.releaseCount} selected Jira issues are Done.</Text>
        {insufficient ? <Text>{evidence?.reason || 'Not all release evidence is available yet.'}</Text> : null}
        {datesUncertain ? <Text>Some dependency dates cannot be trusted yet. Review the chain in Blast.</Text> : null}
        {tab === 'readiness' ? <Text>{cases.actionPlan.oneLineRecommendation}</Text> : null}
        {tab === 'blockers' ? (blockers.length ? blockers.slice(0, 8).map((item) => (
          <Link key={item.key} href={graph.siteUrl + '/browse/' + item.key} openNewTab>
            {item.key}: {item.summary} ({item.daysLate} days late)
          </Link>
        )) : <Text>No overdue blockers were found in the visible Jira data.</Text>) : null}
        {tab === 'history' ? (matches.length ? matches.map((item) => item.url
          ? <Link key={item.url} href={item.url} openNewTab>{item.title}</Link>
          : <Text key={item.source + item.id}>{item.title}</Text>
        ) : <Text>No historical matches are available to cite yet.</Text>) : null}
        {tab === 'rescue' ? (
          <>
            <Text>{cases.actionPlan.oneLineRecommendation}</Text>
            <Text>No changes were applied. Review the exact proposed changes in Courtroom.</Text>
          </>
        ) : null}
        {verdict?.status === 'saved' && verdict.url ? (
          <Link href={verdict.url} openNewTab>{verdict.title}</Link>
        ) : null}
      </SectionMessage>
      <Inline space="space.100" shouldWrap>
        <Button appearance="primary" isDisabled={rovoStatus !== 'Ready'} onClick={open}>Open Release Verdict Advisor</Button>
        <Button appearance="subtle" onClick={onOpenCourtroom}>Review Courtroom evidence</Button>
      </Inline>
      {launchError ? <Text>{launchError}</Text> : null}
    </Stack>
  );
}
