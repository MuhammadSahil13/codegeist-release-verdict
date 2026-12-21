import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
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
  dashboardHistoricalIssueKeys,
  evidenceStatus,
  historicalRiskReason,
  prioritizeHistoricalIssueKeys,
  reusableHistoryRecords,
  scanHistoricalIssuesInBatches,
} from '../dashboard/history.mjs';
import { historicalFindingsForCourtroom, buildCourtroomCases, preferredCourtroomSpaceKey, reviewedVerdictScope } from '../courtroom/logic.mjs';
import { courtroomRiskBadge } from '../dashboard/risk.mjs';
import {
  blastCountLabels,
  blastImpactSummary,
  blastStoryRisk,
  cleanEvidenceSnippet,
  compareSavedVerdict,
  releaseStoryRows,
  scopedIssueText,
  dashboardVersionSelection,
  verdictDecisionLabel,
  verifiedVerdictState,
  defaultSpaceKey,
  ghostStoryRisk,
  projectedShipDate,
  releaseFeedState,
  releaseRiskSentence,
  spaceOptionLabel,
  toolsStoryRisk,
} from '../dashboard/presentation.mjs';
import { operatorTrace } from '../dashboard/operator.mjs';
import { countLabel } from '../text.mjs';
import { BlastRadiusPanel } from './blast-radius';
import { EvidenceNotice } from './evidence';
import { AdvisorPanel } from './advisor';
import { evidenceSpaceLabel, groupConfluenceEvidence, pastRiskTicketRows, sourceIdentity } from '../dashboard/evidence-identity.mjs';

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
    title: 'Blast Radius',
    name: 'Butterfly Effect',
    glyph: 'project',
  },
  {
    id: 'ghost',
    title: 'Past Risk Check',
    name: 'Ghost of Projects Past',
    glyph: 'warning',
  },
  {
    id: 'courtroom',
    title: 'Ticket Courtroom',
    name: "Ship / Don't Ship",
    glyph: 'release',
  },
  {
    id: 'advisor',
    title: 'Release Verdict Advisor',
    name: 'Evidence & Next Steps',
    glyph: 'person',
  },
  {
    id: 'judge-tools',
    title: 'Demo Seeder',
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
  if (!contract || contract.status === 'unavailable') return 'Past-risk check unavailable';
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

const isDuplicateTitleSnippet = (title, snippet) => {
  const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const t = clean(title);
  const sn = clean(snippet);
  return !sn || sn === t || t.endsWith(sn);
};

function HistoricalRiskPanel({ contract, loading, siteUrl, evidence, releaseIssueKeys }) {
  const [localStatus, setLocalStatus] = useState({});
  const [mitigationPreview, setMitigationPreview] = useState(null);
  const [savingKey, setSavingKey] = useState('');
  const [mitigationError, setMitigationError] = useState('');

  const handleMitigateFromDashboard = async (issueKey, acknowledged, ignored, note) => {
    setSavingKey(issueKey);
    setMitigationError('');
    try {
      const res = await invoke('saveMitigation', {
        issueKey, acknowledged, ignored, confirmed: true,
        note: note.trim(),
      });
      if (res?.error || !res?.mitigation) throw new Error('No mitigation confirmation.');
      setLocalStatus((prev) => ({
        ...prev,
        [issueKey]: res.mitigation,
      }));
    } catch (err) {
      setMitigationError(`Could not update ${issueKey}. Try again.`);
    } finally {
      setSavingKey('');
    }
  };

  if (loading) return <EvidenceNotice evidence={evidence} />;

  if (!contract || contract.status === 'unavailable') {
    const message = 'No result yet. Try again. If it keeps failing, ask your Jira admin to check your access.';
    return (
      <Stack space="space.100">
        <SectionMessage appearance="information" title="Past Risk Check is unavailable">
          <Text>{message}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  if (contract.status === 'empty') {
    return <Text>No Jira issues are in the selected release.</Text>;
  }

  const allScans = contract.scans || [];
  const rows = pastRiskTicketRows(allScans, releaseIssueKeys || allScans.map((scan) => scan.issueKey));
  const flaggedScans = rows.filter((scan) => scan.historicalSourceCount > 0 || scan.riskLevel !== 'LOW');
  const cleanCount = rows.length - flaggedScans.length;

  return (
    <Stack space="space.150">
      <Text color="color.text.subtle">
        Checks similar past Jira stories and relevant Confluence incident docs so you do not repeat old mistakes.
      </Text>
      <EvidenceNotice evidence={evidence} title="Past Risk Check scan is partial" />
      {mitigationError ? (
        <SectionMessage appearance="error" title="Could not save mitigation">
          <Text>{mitigationError}</Text>
        </SectionMessage>
      ) : null}
      {mitigationPreview ? (
        <SectionMessage appearance="warning" title="Confirm past-risk status change">
          <Text>{mitigationPreview.issueKey}: {mitigationPreview.before} → {mitigationPreview.after}.</Text>
          <Text>No Jira status, due date, or release will change.</Text>
          <Label labelFor="past-risk-note">Mitigation note (optional)</Label>
          <Textfield id="past-risk-note" value={mitigationPreview.note}
            onChange={(event) => setMitigationPreview((previous) => ({ ...previous, note: event.target.value }))} />
          <Inline space="space.100">
            <Button onClick={() => setMitigationPreview(null)}>Cancel</Button>
            <Button appearance="primary" onClick={() => {
              const { issueKey, acknowledged, ignored, note } = mitigationPreview;
              setMitigationPreview(null);
              handleMitigateFromDashboard(issueKey, acknowledged, ignored, note);
            }}>Confirm risk status</Button>
          </Inline>
        </SectionMessage>
      ) : null}
      {flaggedScans.length ? flaggedScans.map((scan) => {
        const mitigation = localStatus[scan.issueKey] || scan.mitigation;
        const isAddressed = Boolean(mitigation?.acknowledged);
        const isIgnored = Boolean(mitigation?.ignored) && !isAddressed;
        const before = isAddressed ? 'Addressed' : isIgnored ? 'Ignored' : 'Open';
        const visibleFindings = scan.historicalSources;
        return (
          <Box key={scan.issueKey} xcss={panelStyle}>
            <Stack space="space.100">
              <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
                <Inline space="space.100" alignBlock="center" shouldWrap>
                  <Link href={`${siteUrl}/browse/${encodeURIComponent(scan.issueKey)}`} openNewTab>
                    {scan.issueKey}: {scan.summary}
                  </Link>
                  <Lozenge appearance={isAddressed ? 'success' : isIgnored ? 'default' : riskAppearance(scan.riskLevel)}>
                    {isAddressed ? 'ADDRESSED' : isIgnored ? 'IGNORED' : scan.riskLevel}
                  </Lozenge>
                </Inline>
                <Inline space="space.075">
                  <Button
                    appearance={isAddressed || isIgnored ? 'subtle' : 'primary'}
                    spacing="compact"
                    isDisabled={savingKey === scan.issueKey}
                    onClick={() => setMitigationPreview({ issueKey: scan.issueKey, before,
                      after: isAddressed || isIgnored ? 'Open' : 'Addressed', acknowledged: !isAddressed && !isIgnored, ignored: false, note: mitigation?.note || '' })}
                  >
                    {isAddressed || isIgnored ? 'Re-open' : 'Mark Addressed'}
                  </Button>
                  {!isAddressed && !isIgnored ? (
                    <Button
                      appearance="subtle"
                      spacing="compact"
                      isDisabled={savingKey === scan.issueKey}
                      onClick={() => setMitigationPreview({ issueKey: scan.issueKey, before,
                        after: 'Ignored', acknowledged: false, ignored: true, note: mitigation?.note || '' })}
                    >
                      Ignore
                    </Button>
                  ) : null}
                </Inline>
              </Inline>
              <Text>{scan.historicalSourceCount} historical {scan.historicalSourceCount === 1 ? 'source' : 'sources'}</Text>
              {mitigation?.note ? <Text>Mitigation note: {mitigation.note}</Text> : null}
              {scan.currentReleaseLinks.length ? (
                <Stack space="space.050">
                  <Text>Current Jira work (not historical evidence)</Text>
                  {scan.currentReleaseLinks.map((item) => (
                    <Link key={item.key} href={item.url || siteUrl + '/browse/' + encodeURIComponent(item.key)} openNewTab>
                      {item.key}: {item.title || item.summary || item.key}{item.relation ? ' · ' + item.relation : ''}{item.status ? ' · ' + item.status : ''}
                    </Link>
                  ))}
                </Stack>
              ) : null}
              {visibleFindings.map((finding) => (
                <Stack key={`${scan.issueKey}-${sourceIdentity(finding)}`} space="space.050">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    {finding.url
                      ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                      : <Text>{finding.title}</Text>}
                    <Lozenge appearance={finding.source === 'CONFLUENCE' ? 'inprogress' : 'default'}>
                      {finding.source === 'CONFLUENCE' ? 'Confluence' : finding.source === 'VERDICT' ? 'Prior Verdict' : 'Past Jira Story'}
                    </Lozenge>
                    <Lozenge appearance={riskAppearance(finding.severity)}>{finding.severity}</Lozenge>
                  </Inline>
                  <Text color="color.text.subtle">
                    {finding.source === 'CONFLUENCE' || finding.source === 'VERDICT'
                      ? 'Have you read this relevant Confluence doc explaining a past issue related to this ticket?'
                      : 'Have you addressed the issue that occurred on this similar past Jira story?'}
                  </Text>
                  {!isDuplicateTitleSnippet(finding.title, finding.snippet) ? (
                    <Tooltip content={finding.fullSnippet || finding.snippet}>
                      <Text>{cleanEvidenceSnippet(finding.snippet)}</Text>
                    </Tooltip>
                  ) : null}
                  {finding.contactName ? (
                    <Text>Contact to ask: {finding.contactName}{finding.contactRole ? ` (${finding.contactRole})` : ''}</Text>
                  ) : null}
                  {finding.teamworkGraph?.contributors?.length ? (
                    <Text>Teamwork Graph contributors: {finding.teamworkGraph.contributors.join(', ')}</Text>
                  ) : null}
                </Stack>
              ))}
            </Stack>
          </Box>
        );
      }) : (
        <SectionMessage appearance="confirmation" title="No past incident risks flagged">
          <Text>All {contract.scannedCount} scanned stories are clear of matching past incidents.</Text>
        </SectionMessage>
      )}
      {cleanCount > 0 ? (
        <Text color="color.text.subtle">
          {countLabel(cleanCount, 'other release story', 'other release stories')} scanned with no past risk matches.
        </Text>
      ) : null}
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
  onRefresh,
  onVerdictSaved,
  onDeclined,
}) {
  const [spaces, setSpaces] = useState([]);
  const [spaceKey, setSpaceKey] = useState('');
  const [decision, setDecision] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [rationale, setRationale] = useState('');
  const [overrideRecommendation, setOverrideRecommendation] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  useEffect(() => { setConfirmation(null); }, [projectKey, versionId]);
  const [actionNotice, setActionNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedPage, setSavedPage] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setSpaces([]);
    setSpaceKey('');
    invoke('listCourtroomSpaces').then((availableSpaces) => {
      if (!active) return;
      if (availableSpaces?.error) {
        setError('Could not load the Confluence spaces you can access.');
        setSpaces([]);
      } else {
        setSpaces(availableSpaces);
        setSpaceKey(preferredCourtroomSpaceKey(availableSpaces, projectKey));
      }
    }).catch((loadError) => {
      if (active) setError('Could not load Courtroom data. Try again.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [projectKey]);

  const history = historicalFindingsForCourtroom(historicalRisk, graph?.nodes?.filter((issue) => issue.inRelease).map(({ key }) => key));
  const snapshot = graph && blast
    ? {
      graph,
      blast,
      history,
      historicalRisk,
      cases: buildCourtroomCases({ graph, blast, history }),
    }
    : null;
  const actionPlan = snapshot?.cases?.actionPlan || null;

  useEffect(() => {
    if (!actionPlan) return;
    setDecision((current) => current || actionPlan.recommendedVerdict);
    setRationale((current) => current || actionPlan.recommendedRationale);
  }, [actionPlan?.recommendedVerdict, actionPlan?.recommendedRationale]);

  async function reviewNewVerdict() {
    if (saving) return;
    setSaving(true);
    setError('');
    setSavedPage(null);
    try {
      const preview = await invoke('previewCourtroomVerdict', {
        projectKey,
        versionId,
        spaceKey,
        verdict: decision,
        targetDate,
        rationale,
        overrideRecommendation,
        historicalRisk,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (preview?.error) throw new Error(preview.error);
      setConfirmation({
        kind: 'verdict',
        title: 'Review live Confluence verdict',
        args: { preview },
        rows: [
          `Confluence destination: ${preview.spaceKey}`,
          `Courtroom recommendation: ${preview.decision.recommendedLabel}`,
          `Decision: ${preview.decision.label}${preview.decision.overridesRecommendation ? ' (reviewed override)' : ''}`,
          `Target date or conditions: ${preview.targetDate}`,
          `Rationale: ${preview.rationale}`,
          `Snapshot: ${preview.counts.doneCount}/${preview.counts.releaseCount} Done; ${countLabel(preview.counts.blockerCount, 'active blocker')}; ${countLabel(preview.counts.highRiskCount, 'high-risk historical match', 'high-risk historical matches')}.`,
          `Dependency impact: ${preview.impactSummary}`,
          ...preview.issues.filter((issue) => issue.linkable).map((issue) => `${issue.key}: ${issue.scope}`),
          `Excluded blocker keys: ${preview.issues.filter((issue) => !issue.linkable).map(({ key }) => key).join(', ') || 'None'}`,
        ],
        boundary: 'Creates one new Confluence page from this exact live snapshot. Existing pages and Jira work items stay unchanged.',
      });
    } catch (previewError) {
      setError(previewError.message || 'Could not build a live verdict preview.');
    } finally {
      setSaving(false);
    }
  }

  const submitVerdict = async ({ preview } = {}) => {
    setError('');
    setSavedPage(null);
    setSaving(true);
    try {
      const scope = reviewedVerdictScope(preview, projectKey, versionId);
      const result = await invoke('saveCourtroomVerdict', {
        ...scope,
        preview,
        historicalRisk,
        confirmed: true,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (result?.error) throw new Error(result.error);
      setSavedPage(result);
      const verified = verifiedVerdictState(result);
      if (verified) onVerdictSaved(verified);
    } catch (saveError) {
      const detail = saveError?.message || '';
      if (/^The Jira project or release changed\.|^The live release selection changed\b|^The live verdict evidence or reviewed decision changed\b|^Review a fresh verdict\b/.test(detail)) {
        setError(detail);
      } else if (/^Could not save the verdict page \(HTTP (?:401|403)\)\.$/.test(detail)) {
        setError('Confluence refused to create the verdict. Ask a space admin to check your permission to create pages in the selected space.');
      } else {
        setError('The verdict was not verified. Check the target space for an existing page before retrying.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCutAndShip = async (draft) => {
    if (!draft.versionId || !draft.issueKeys.length) return;
    setActionBusy(true);
    setError('');
    setActionNotice('');
    try {
      const res = await invoke('deferIssuesFromRelease', {
        ...draft,
        confirmed: true,
      });
      if (res?.error) throw new Error(res.error);
      const failed = (res.failed || []).map((item) => item.key);
      setActionNotice(res.updated.length ? `Removed ${res.updated.join(', ')} from this release.` : '');
      if (failed.length) setError(`Could not remove ${failed.join(', ')}. They were not changed by this action.`);
      if (onRefresh) onRefresh();
    } catch (err) {
      setError('Could not remove those tickets from the release. Try again.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCompressSchedule = async (draft) => {
    if (!draft.updates.length) return;
    setActionBusy(true);
    setError('');
    setActionNotice('');
    try {
      const res = await invoke('applyScheduleCompression', {
        updates: draft.updates,
        confirmed: true,
      });
      if (res?.error) throw new Error(res.error);
      const failed = (res.failed || []).map((item) => item.key);
      setActionNotice(res.updated.length ? `Updated ${res.updated.map((u) => `${u.key} (${u.dueDate})`).join(', ')}.` : '');
      if (failed.length) setError(`Could not update ${failed.join(', ')}. Their due dates were not changed by this action.`);
      if (onRefresh) onRefresh();
    } catch (err) {
      setError('Could not update the due dates. Try again.');
    } finally {
      setActionBusy(false);
    }
  };

  const confirmAction = () => {
    const preview = confirmation;
    setConfirmation(null);
    if (!preview) return;
    if (preview.kind === 'defer') handleCutAndShip(preview.args);
    if (preview.kind === 'compress') handleCompressSchedule(preview.args);
    if (preview.kind === 'verdict') submitVerdict(preview.args);
  };

  const dontShipCase = snapshot?.cases?.dontShipCase || [];
  const historicalFindings = [...history.jiraFindings, ...history.confluenceFindings];
  const historicalGroups = groupConfluenceEvidence(historicalFindings);
  const comparison = compareSavedVerdict(verdict, snapshot?.cases, evidence?.isComplete);

  return (
    <Stack space="space.150">
      {loading ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading Confluence spaces...</Text>
        </Inline>
      ) : null}
      <EvidenceNotice evidence={evidence} />
      {confirmation ? (
        <SectionMessage appearance="warning" title={confirmation.title}>
          {confirmation.rows.map((row) => <Text key={row}>{row}</Text>)}
          <Text>{confirmation.boundary}</Text>
          <Inline space="space.100">
            <Button onClick={() => {
              setConfirmation(null);
              onDeclined?.();
            }}>Decline · no changes</Button>
            <Button appearance="primary" isDisabled={actionBusy || saving || !confirmation.rows.length}
              onClick={confirmAction}>Confirm exact changes</Button>
          </Inline>
        </SectionMessage>
      ) : null}
      {error ? (
        <SectionMessage appearance="error" title="Courtroom could not complete this action">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      {comparison ? (
        <SectionMessage appearance="warning" title={comparison.title}>
          {comparison.savedCounts ? (
            <Stack space="space.050">
              <Text>Saved: {comparison.savedDecision}; {comparison.savedCounts.doneCount}/{comparison.savedCounts.releaseCount} Done; {comparison.savedCounts.blockerCount} blockers; {comparison.savedCounts.highRiskCount} high-risk sources.</Text>
              <Text>Live: {comparison.liveDecision}; {comparison.liveCounts.doneCount}/{comparison.liveCounts.releaseCount} Done; {comparison.liveCounts.blockerCount} blockers; {comparison.liveCounts.highRiskCount} high-risk sources.</Text>
            </Stack>
          ) : null}
          <Text>{comparison.detail}</Text>
        </SectionMessage>
      ) : null}
      {snapshot ? (
        <>
          {/* 1. One-Line Recommendation */}
          {actionPlan ? (
            <SectionMessage
              appearance={snapshot.cases.riskLevel === 'HIGH' ? 'warning' : 'confirmation'}
              title={actionPlan.oneLineRecommendation}
            >
              {actionPlan.cutAndShipSuggestion ? <Text>{actionPlan.cutAndShipSuggestion}</Text> : null}
              <Inline space="space.100" shouldWrap>
                {versionId && actionPlan.deferKeys?.length ? (
                  <Button appearance="warning" isDisabled={actionBusy || historyLoading} onClick={() => setConfirmation({
                    kind: 'defer', title: 'Review release scope changes',
                    args: { versionId, issueKeys: [...actionPlan.deferKeys] },
                    rows: actionPlan.deferKeys.map((key) => key + ': In ' + snapshot.cases.fixVersion + ' → Removed from this release'),
                    boundary: 'This removes release membership only. No ticket is deleted or closed.',
                  })}>
                    {actionBusy ? 'Updating Jira...' : 'Review tickets to remove from release'}
                  </Button>
                ) : null}
                {actionPlan.compressionPlan?.proposedUpdates?.some((item) => item.currentDueDate !== item.proposedDueDate) ? (
                  <Button appearance="subtle" isDisabled={actionBusy || historyLoading} onClick={() => {
                    const updates = actionPlan.compressionPlan.proposedUpdates.filter((item) => item.currentDueDate !== item.proposedDueDate).map((item) => ({
                      ...item, expectedDueDate: graph.nodes.find((issue) => issue.key === item.key)?.plannedDate || null,
                    }));
                    setConfirmation({ kind: 'compress', title: 'Review due date changes', args: { updates },
                      rows: updates.map((item) => item.key + ': ' + (item.expectedDueDate || 'No due date') + ' → ' + item.proposedDueDate),
                      boundary: 'Only these due dates will change. Ticket status and release membership will stay the same.' });
                  }}>
                    Tighten Downstream Dates
                  </Button>
                ) : null}
              </Inline>
            </SectionMessage>
          ) : null}

          {actionNotice ? (
            <SectionMessage appearance="success" title="Release plan updated">
              <Text>{actionNotice}</Text>
            </SectionMessage>
          ) : null}

          {/* 2. Why This Release Is At Risk */}
          <Box xcss={panelStyle}>
            <Stack space="space.100">
              <Heading size="small">Ship: evidence in favor</Heading>
              {snapshot.cases.shipCase.length
                ? snapshot.cases.shipCase.map((item, index) => <Text key={'ship-' + index}>{item}</Text>)
                : <Text>No positive release evidence is available yet.</Text>}
              <Heading size="small">Don't Ship: blocking evidence</Heading>
              {dontShipCase.length
                ? dontShipCase.map((item, index) => <Text key={`delay-${index}`}>{item}</Text>)
                : <Text>No blockers were found in the evidence that was available.</Text>}
              <Text>{blastImpactSummary(blast.findings)}</Text>
              {snapshot.cases.caveats.map((item, index) => <Text key={'limit-' + index}>{item}</Text>)}
              {verdict?.status === 'saved' && verdict.url
                ? <Link href={verdict.url} openNewTab>Latest saved verdict: {verdict.title}</Link>
                : null}
            </Stack>
          </Box>

          {/* 3. Record Release Decision */}
          <Box xcss={panelStyle}>
            <Stack space="space.100">
              <Heading size="small">Record release decision</Heading>
              <Inline space="space.100" alignBlock="end" shouldWrap>
                <Select
                  inputId="courtroom-decision"
                  options={[
                    listOption('Ship', 'Approve Release'),
                    listOption("Don't Ship — Delay", 'Delay Release'),
                    listOption('Ship with Conditions', 'Ship with Conditions'),
                  ]}
                  value={listOption(verdictDecisionLabel(decision), decision)}
                  onChange={(option) => {
                    const next = option?.value || 'Delay Release';
                    setDecision(next);
                    if (next === actionPlan?.recommendedVerdict) setOverrideRecommendation(false);
                  }}
                />
                <Textfield
                  placeholder="Target (Delay to Monday or 2026-12-22)"
                  value={targetDate}
                  onChange={(event) => setTargetDate(event.target.value)}
                />
                <Button
                  appearance="primary"
                  isDisabled={saving || loading || historyLoading || !historicalRisk
                    || historicalRisk.status === 'scanning' || !spaceKey
                    || (decision !== actionPlan?.recommendedVerdict && !overrideRecommendation)}
                  onClick={() => {
                    reviewNewVerdict();
                  }}
                >
                  {saving ? 'Checking live evidence...' : 'Review live verdict before saving'}
                </Button>
              </Inline>
              <Textfield
                placeholder="Rationale (pre-filled from live evidence)"
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
              />
              <Inline space="space.150" alignBlock="center" shouldWrap>
                <Select
                  inputId="courtroom-space"
                  options={spaces.map((space) => listOption(spaceOptionLabel(space), space.key))}
                  value={spaces.find((space) => space.key === spaceKey)
                    ? listOption(spaceOptionLabel(spaces.find((space) => space.key === spaceKey)), spaceKey)
                    : null}
                  onChange={(option) => setSpaceKey(option?.value || '')}
                />
                {decision !== actionPlan?.recommendedVerdict ? (
                  <Checkbox
                    label={`I intentionally override the Courtroom recommendation (${verdictDecisionLabel(actionPlan?.recommendedVerdict || '')})`}
                    isChecked={overrideRecommendation}
                    onChange={() => setOverrideRecommendation((value) => !value)}
                  />
                ) : null}
              </Inline>
              {savedPage ? (
                <SectionMessage
                  appearance={savedPage.verified ? 'success' : 'warning'}
                  title={savedPage.verified ? 'Verdict saved and verified' : 'Confluence accepted the save; readback not verified'}
                >
                  {savedPage.pageUrl
                    ? <Link href={savedPage.pageUrl} openNewTab>{savedPage.title}</Link>
                    : <Text>{savedPage.title}</Text>}
                </SectionMessage>
              ) : null}
            </Stack>
          </Box>

          {/* 4. Impacting Stories to Focus On First */}
          {actionPlan?.focusQueue?.length ? (
            <Box xcss={panelStyle}>
              <Stack space="space.075">
                <Heading size="small">Impacting stories to focus on first</Heading>
                {actionPlan.focusQueue.map((item, idx) => (
                  <Inline key={item.key} space="space.100" alignBlock="center" shouldWrap>
                    <Lozenge appearance={item.impactTier === 'MAIN' ? 'removed' : item.downstreamCount ? 'moved' : 'default'}>
                      #{idx + 1} · {item.impactTier}
                    </Lozenge>
                    <Link href={`${siteUrl}/browse/${encodeURIComponent(item.key)}`} openNewTab>
                      {item.key} · {item.summary}
                    </Link>
                    <Text>
                      {item.status} · Due: {item.plannedDate ?? 'No date'}
                      {item.downstreamCount ? ` · Blocks ${item.downstreamCount} downstream` : ''}
                      {item.upstream?.length ? ` · Blocked by ${item.upstream.join(', ')}` : ''}
                    </Text>
                  </Inline>
                ))}
              </Stack>
            </Box>
          ) : null}

          {/* 5. Historical Risks Found */}
          {historicalFindings.length > 0 || historyLoading || evidence?.state === 'partial' ? (
            <Box xcss={panelStyle}>
              <Stack space="space.100">
                <Heading size="small">Historical risks found ({historicalFindings.length} evidence sources)</Heading>
                {historicalGroups.length ? historicalGroups.map((finding) => (
                  <Inline key={finding.evidenceGroup} space="space.100" shouldWrap>
                    {finding.url
                      ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                      : <Text>{finding.title}</Text>}
                    {finding.evidenceCopies.filter((copy) => copy.url).map((copy) => (
                      <Link key={sourceIdentity(copy)} href={copy.url} openNewTab>{evidenceSpaceLabel(copy)}</Link>
                    ))}
                    {[finding, ...finding.evidenceCopies].some(({ matchedIssueKeys }) => matchedIssueKeys?.length) ? (
                      <Text>Matches: {[...new Set([finding, ...finding.evidenceCopies].flatMap(({ matchedIssueKeys }) => matchedIssueKeys || []))].join(', ')}</Text>
                    ) : null}
                    <Lozenge appearance={riskAppearance(finding.severity)}>{finding.severity}</Lozenge>
                    {!isDuplicateTitleSnippet(finding.title, finding.snippet) ? (
                      <Tooltip content={finding.fullSnippet || finding.snippet}>
                        <Text>{cleanEvidenceSnippet(finding.snippet)}</Text>
                      </Tooltip>
                    ) : null}
                  </Inline>
                )) : historyLoading
                  ? <Text>Scanning historical Jira &amp; Confluence evidence...</Text>
                  : <Text>Historical scan was incomplete; review the warning above.</Text>}
              </Stack>
            </Box>
          ) : null}
        </>
      ) : !loading && !error ? (
        <Text>{doneCount} of {releaseCount} selected Jira issues are Done. Refresh evidence to continue.</Text>
      ) : null}
    </Stack>
  );
}

function JudgeToolsPanel({ graph, projectKey, siteUrl, doneCount, releaseCount,
  spaceKey, setSpaceKey, onDeclined, onSeeded }) {
  const [spaces, setSpaces] = useState([]);
  const [loadingSpaces, setLoadingSpaces] = useState(true);
  const [createFreshSpace, setCreateFreshSpace] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedPreview, setSeedPreview] = useState(null);
  const [loadingSeedPreview, setLoadingSeedPreview] = useState(false);
  const [seedError, setSeedError] = useState('');
  const [seedResult, setSeedResult] = useState(null);

  useEffect(() => {
    let active = true;
    invoke('listCourtroomSpaces').then((result) => {
      if (!active) return;
      if (result?.error) throw new Error(result.error);
      setSpaces(result);
      setSpaceKey((current) => result.some((space) => space.key === current) ? current : defaultSpaceKey(result));
    }).catch((error) => {
      if (active) setSeedError('Could not load Confluence spaces. Try again.');
    }).finally(() => {
      if (active) setLoadingSpaces(false);
    });
    return () => { active = false; };
  }, [setSpaceKey]);

  const previewSeed = async () => {
    setLoadingSeedPreview(true);
    setSeedPreview(null);
    setSeedError('');
    try {
      const result = await invoke('previewShoppingScenario', { projectKey, spaceKey, createFreshSpace });
      if (result?.error || !result?.preview) throw new Error('Preview unavailable');
      setSeedPreview(result);
    } catch {
      setSeedError('Could not check the exact sample data to create. Try again.');
    } finally {
      setLoadingSeedPreview(false);
    }
  };

  const seedScenario = async (draft) => {
    setSeeding(true);
    setSeedError('');
    setSeedResult(null);
    try {
      const result = await invoke('seedShoppingScenario', { ...draft, confirmed: true, createFreshSpace });
      if (result?.error) throw new Error(result.error);
      setSeedResult(result);
      if (onSeeded) onSeeded(result);
    } catch (error) {
      setSeedError('Could not seed the Shopping App scenario. Try again.');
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
        <Text>
          Shopping App v2.0: creates a clean dedicated Jira &amp; Confluence demo space (or reuses the
          selected space) with 20 linked Jira issues and three incident/launch pages.
        </Text>
        <Checkbox
          label="Create a fresh dedicated Jira & Confluence space (clean demo)"
          isChecked={createFreshSpace}
          onChange={() => {
            setCreateFreshSpace((value) => !value);
            setSeedPreview(null);
          }}
        />
        <Label labelFor="seeder-space">
          {createFreshSpace ? 'Fallback Confluence space (if space creation is restricted)' : 'Confluence space'}
        </Label>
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
          isDisabled={loadingSpaces || loadingSeedPreview || seeding || !spaceKey || !projectKey}
          onClick={previewSeed}
        >
          {seeding ? 'Creating sample scenario...' : loadingSeedPreview ? 'Checking missing sample data...' : 'Review sample scenario (Shopping App v2.0)'}
        </Button>
      </Stack>
      {seedPreview ? (
        <SectionMessage appearance="warning" title="Confirm sample data creation">
          <Text>Jira: {seedPreview.projectKey}. Confluence: {seedPreview.spaceKey}.</Text>
          <Text>Existing sample records will be reused. Existing content is not overwritten.</Text>
          {seedPreview.createVersion ? <Text>Create release: Shopping App v2.0.</Text> : null}
          {seedPreview.createIssues.map((item) => <Text key={item.title}>Create Jira issue: {item.title} (due {item.due})</Text>)}
          {seedPreview.createPages.map((title) => <Text key={title}>Create Confluence page: {title}</Text>)}
          {seedPreview.createDependencies.map((title) => <Text key={title}>Add dependency: {title}</Text>)}
          {!seedPreview.createVersion && !seedPreview.createIssues.length && !seedPreview.createPages.length
            && !seedPreview.createDependencies.length ? <Text>Nothing is missing. No changes are needed.</Text> : null}
          <Inline space="space.100">
            <Button onClick={() => { setSeedPreview(null); onDeclined?.(); }}>Decline · no changes</Button>
            <Button appearance="primary" isDisabled={seeding || !(
              seedPreview.createVersion || seedPreview.createIssues.length || seedPreview.createPages.length || seedPreview.createDependencies.length
            )} onClick={() => {
              const { projectKey: target, spaceKey: space, preview } = seedPreview;
              setSeedPreview(null);
              seedScenario({ projectKey: target, spaceKey: space, preview });
            }}>Confirm sample data</Button>
          </Inline>
        </SectionMessage>
      ) : null}
      {seedError ? (
        <SectionMessage appearance="error" title="Seeder could not complete">
          <Text>{seedError}</Text>
        </SectionMessage>
      ) : null}
      {seedResult ? (
        <SectionMessage appearance="success" title={`Shopping App sample scenario is ready in ${seedResult.projectName || seedResult.projectKey}`}>
          <Text>
            Created {seedResult.createdIssues} Jira issues in {seedResult.projectKey} and {seedResult.createdPages} Confluence
            pages in {seedResult.spaceName || seedResult.spaceKey}; reused {seedResult.existingIssues} existing marked issues.
          </Text>
          <Inline space="space.150" shouldWrap>
            {seedResult.jiraSpaceUrl ? (
              <Link href={seedResult.jiraSpaceUrl} openNewTab>Open Jira Space ({seedResult.projectKey})</Link>
            ) : null}
            {seedResult.confluenceSpaceUrl ? (
              <Link href={seedResult.confluenceSpaceUrl} openNewTab>Open Confluence Space ({seedResult.spaceKey})</Link>
            ) : null}
          </Inline>
        </SectionMessage>
      ) : null}
      <SectionMessage appearance="information" title="Configured MCP tools">
        <Text>
          Rovo MCP configures check-release-readiness, get-historical-risks, get-priority-sprint-stories,
          and match-active-story (read-only), plus start-or-update-story (writes to Jira).
          Live external access requires separate Atlassian authorization; this list does not verify a connection.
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
  const [scopeResolved, setScopeResolved] = useState(false);
  const [teamLookup, setTeamLookup] = useState(null);
  const [graph, setGraph] = useState(null);
  const [historicalRisk, setHistoricalRisk] = useState(null);
  const [verdict, setVerdict] = useState({ status: 'no-release', title: '', url: '' });
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [verdictLoading, setVerdictLoading] = useState(false);
  const [error, setError] = useState('');
  const [activePanel, setActivePanelValue] = useState('');
  const setActivePanel = (panel) => {
    if (panel !== activePanel) setOperatorOutcome(null);
    setActivePanelValue(panel);
  };
  const [advisorPinned, setAdvisorPinned] = useState(false);
  const [demoSpaceKey, setDemoSpaceKey] = useState('');
  const [operatorRun, setOperatorRun] = useState(null);
  const [operatorOutcome, setOperatorOutcome] = useState(null);
  const requestSequence = useRef(0);
  const historyCache = useRef(new Map());

  const loadProject = useCallback(async (key, selectedVersionId, forceHistoryRefresh = false) => {
    const requestId = ++requestSequence.current;
    setProjectKey(key);
    setLoading(true);
    setTeamLookup(null);
    if (selectedVersionId == null) setScopeResolved(false);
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
      setVersions(availableVersions);
      setVersionId(selectedId);
      setScopeResolved(true);
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const currentGraph = await invoke('loadBlastRadius', {
        projectKey: key,
        versionId: selectedId,
        timeZone,
      });
      if (requestId !== requestSequence.current) return;
      if (currentGraph?.error) throw new Error(currentGraph.error);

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
      const orderedKeys = dashboardHistoricalIssueKeys(
        prioritizeHistoricalIssueKeys(issueKeys, currentBlast, previouslyCached), currentGraph,
      );
      if (forceHistoryRefresh) {
        issueKeys.forEach((issueKey) => historyCache.current.delete(cacheKey(issueKey)));
      }
      const selectionCache = new Map(forceHistoryRefresh ? [] : previouslyCached);
      const needsScan = orderedKeys.some((issueKey) => !selectionCache.has(issueKey));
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
        message: 'Could not check for a saved Confluence verdict.',
        title: '',
        url: '',
        lastModified: null,
      })).then((verdictResult) => {
        if (requestId !== requestSequence.current) return;
        setVerdict(verdictResult);
        setVerdictLoading(false);
      });

      const historyRecords = await scanHistoricalIssuesInBatches(orderedKeys, {
        cache: selectionCache,
        maxDurationMs: orderedKeys.length < issueKeys.length ? 45000 : null,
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
              || 'The past-risk check returned no result.',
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
        historyRecords, issueKeys.length, historyRecords.length, { finished: true },
      ));
      setHistoryLoading(false);
      await verdictRequest;
    } catch (requestError) {
      if (requestId === requestSequence.current) {
        setError('Could not load live Jira release data. Try again.');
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
          setError('Could not read the Jira project context. Try again.');
        }
      });
    return () => {
      active = false;
      requestSequence.current += 1;
    };
  }, [loadProject]);

  const blast = useMemo(() => graph ? computeBlastRadius(graph) : null, [graph]);
  const releaseIssues = graph?.nodes.filter((issue) => issue.inRelease) || [];
  const releaseCount = releaseIssues.length;
  const releaseIssueKeys = releaseIssues.map(({ key }) => key);
  const doneCount = releaseIssues.filter((issue) => issue.done).length;
  const selectedVersion = scopeResolved
    ? versions.find((version) => version.id === versionId)?.name || 'All project issues'
    : 'Loading release scope';
  const refreshedAt = formatRefreshTime(graph?.computedAt);
  const siteUrl = graph?.siteUrl || '';

  const liveHistory = historicalFindingsForCourtroom(historicalRisk, releaseIssueKeys);
  const ghostFindings = [...liveHistory.jiraFindings, ...liveHistory.confluenceFindings];
  const quickCases = graph && blast ? buildCourtroomCases({ graph, blast, history: liveHistory }) : null;
  const storyRows = releaseStoryRows(graph?.nodes, blast?.findings.activeBlockers);
  const historyScanLimit = graph && dashboardHistoricalIssueKeys(releaseIssueKeys, graph).length;
  const feedItems = [
    ...(blast?.findings.activeBlockers || []).map((blocker) => ({
      id: `blocker-${blocker.key}`,
      module: 'butterfly',
      priority: 3,
      title: `Overdue blocker: ${blocker.key}`,
      detail: `${blocker.summary} is ${blocker.daysLate} day(s) late and blocks ${blocker.blocks.join(', ')}.`,
      outsideSelection: !releaseIssueKeys.includes(blocker.key),
      issueKey: blocker.key,
    })),
    ...ghostFindings.filter((finding) =>
      (finding.severity === 'HIGH' || finding.severity === 'MEDIUM')
      && !(verdict.status === 'saved' && verdict.url
        && sourceIdentity(finding) === sourceIdentity({ source: 'VERDICT', url: verdict.url })))
      .map((finding) => ({
        id: 'ghost-' + sourceIdentity(finding),
        module: 'ghost',
        priority: finding.severity === 'HIGH' ? 3 : 2,
        title: 'Historical ' + finding.severity.toLowerCase() + ' risk: ' + cleanEvidenceSnippet(finding.title),
        detail: 'Matched during the past-risk scan for '
          + (finding.matchedIssueKeys || [finding.issueKey]).filter(Boolean).join(', ')
          + '. ' + cleanEvidenceSnippet(finding.snippet),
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
    advisor: toolsStoryRisk({ loading, error, graph }),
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
  const alertCount = feedState === 'loading' ? null : feedItems.length;

  const counts = blastCountLabels(blast?.findings);
  const statuses = {
    butterfly: loading
      ? 'Loading live Jira data...'
      : blast
        ? graph.limited || graph.partial ? 'Partial Jira data · open Blast for loaded results'
          : [counts.late, counts.blockers, blastImpactSummary(blast.findings)].filter(Boolean).join(' · ')
        : 'Live Jira data unavailable',
    ghost: historicalStatus(historicalRisk, historyLoading, evidence),
    courtroom: verdictStatus(verdict, verdictLoading, doneCount, releaseCount),
    advisor: loading ? 'Checking release evidence...' : 'Read-only briefing and Rovo Chat',
    'judge-tools': graph
      ? `Seeder available · 5 MCP tools configured (4 read, 1 write) · ${releaseCount} selected issues`
      : 'Waiting for live Jira data',
  };

  const isAdvisorVisible = activePanel === 'advisor' || advisorPinned;
  const reviewCurrent = operatorRun?.projectKey === projectKey && operatorRun?.versionId === versionId;
  const trace = reviewCurrent ? operatorTrace({
    graph, blast, evidence, verdict, loading, verdictLoading, error, quickCases,
    teamStatus: teamLookup?.graph === graph ? teamLookup.status : undefined,
  }) : null;
  const guidedStep = operatorRun?.step ?? 0;
  const guidedFinished = trace?.finished && guidedStep === trace.steps.length - 1;
  const onTeamLookupStatus = useCallback((status) => setTeamLookup({ graph, status }), [graph]);
  const beginReview = () => {
    if (!projectKey || loading || !graph) return;
    setOperatorRun({ projectKey, versionId, step: 0 });
    setOperatorOutcome(null);
    setActivePanel('butterfly');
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
            <Heading size="medium">Release Verdict</Heading>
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
            placeholder="Loading release scope..."
            value={scopeResolved ? listOption(selectedVersion, versionId) : null}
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
          ['ghost', 'Past Risks', 'warning'],
          ['courtroom', 'Courtroom', 'release'],
          ['advisor', 'Advisor', 'person'],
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

      <Inline space="space.100" shouldWrap>
        {activePanel !== 'advisor' ? <Button appearance="subtle" onClick={() => setAdvisorPinned((value) => !value)}>
          {advisorPinned ? 'Hide Advisor briefing' : 'Open Advisor here'}
        </Button> : null}
        <Button appearance="subtle" isDisabled={loading || !graph} onClick={beginReview}>Start guided release review</Button>
      </Inline>

      <AdvisorPanel visible={isAdvisorVisible} sourcePanel={activePanel} graph={graph} blast={blast}
        history={historicalRisk} evidence={evidence} verdict={verdict} releaseLabel={selectedVersion}
        onOpenCourtroom={() => { setAdvisorPinned(true); setActivePanel('courtroom'); }}
        onPrepareDemo={() => { setAdvisorPinned(true); setActivePanel('judge-tools'); }} />

      {trace ? (
        <SectionMessage appearance={trace.partial ? 'warning' : 'information'}
          title={guidedFinished ? (trace.partial ? 'Review finished with gaps' : 'Release review finished') : 'Release review in progress'}>
          <Stack space="space.075">
            <Text>{projectKey} · {selectedVersion}. This review only reads records.</Text>
            {trace.steps.map(({ label, state, panel, detail }) => (
              <Inline key={panel} space="space.075" shouldWrap>
                <Text>{label}: {state}{detail ? ' · ' + detail : ''}</Text>
                <Button appearance="subtle" onClick={() => setActivePanel(panel)}>Open {moduleCards.find((card) => card.id === panel).title}</Button>
              </Inline>
            ))}
            <Text>{'Step ' + (guidedStep + 1) + '/' + trace.steps.length + ' · ' + trace.steps[guidedStep].label}</Text>
            {guidedStep < trace.steps.length - 1 ? (
              <Button onClick={() => {
                const next = guidedStep + 1;
                setOperatorRun({ ...operatorRun, step: next });
                setActivePanel(trace.steps[next].panel);
              }}>{'Next: ' + moduleCards.find((card) => card.id === trace.steps[guidedStep + 1].panel).title}</Button>
            ) : null}
            {trace.gaps.map((gap) => <Text key={gap}>{gap}</Text>)}
            {guidedFinished ? (
              <Text>{trace.partial ? 'Review the gaps before relying on these results.' : 'The displayed Jira and Confluence reads finished. Review Courtroom for the decision.'}</Text>
            ) : null}
            {verdict.status === 'saved' && verdict.url ? <Link href={verdict.url} openNewTab>Open saved Confluence verdict</Link> : null}
            <Button appearance="subtle" onClick={() => setOperatorRun(null)}>Close review trace</Button>
          </Stack>
        </SectionMessage>
      ) : null}
      {operatorOutcome?.projectKey === projectKey && operatorOutcome?.versionId === versionId ? (
        <SectionMessage appearance={operatorOutcome.partial ? 'warning' : 'information'} title={operatorOutcome.title}>
          <Text>{operatorOutcome.detail}</Text>
          {operatorOutcome.url ? <Link href={operatorOutcome.url} openNewTab>Open saved Confluence verdict</Link> : null}
          <Button appearance="subtle" onClick={() => setOperatorOutcome(null)}>Dismiss result</Button>
        </SectionMessage>
      ) : null}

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
          <Heading size="medium">Pre-Flight Release Cockpit</Heading>
          {graph && storyRows.length ? (
            <Box xcss={panelStyle}>
              <Stack space="space.100">
                <Heading size="small">Release stories and blockers</Heading>
                <Text>{scopedIssueText(doneCount, releaseCount, graph.nodes.length)}</Text>
                <Text>Overdue blockers are shown first, even if they are outside the selected release.</Text>
                <Inline space="space.150" shouldWrap>
                  {storyRows.map((issue) => (
                    <Stack key={issue.key} space="space.050">
                      <Link href={siteUrl + '/browse/' + issue.key} openNewTab>{issue.key}: {issue.summary}</Link>
                      <Text>{[issue.status, issue.outsideSelection ? 'Outside selected release · dependency blocker' : 'Selected release issue'].join(' · ')}</Text>
                    </Stack>
                  ))}
                </Inline>
              </Stack>
            </Box>
          ) : null}
          {quickCases ? (
              <SectionMessage
                appearance={quickCases.riskLevel === 'HIGH' ? 'warning' : 'information'}
                title={evidence.state === 'scanning' || evidence.state === 'pending'
                  ? 'Still checking release evidence'
                  : quickCases.riskLevel === 'HIGH' ? 'Wait before shipping'
                    : !evidence.isComplete || blast.cycles.length || !releaseCount || quickCases.riskLevel === 'UNKNOWN'
                      ? 'Need more evidence' : quickCases.actionPlan.recommendedVerdict === 'Approve Release'
                        ? 'Ship: review the evidence' : 'Wait before shipping'}
              >
                <Text>{evidence.state === 'scanning' || evidence.state === 'pending'
                  ? 'Jira is loaded. Wait for the historical scan before treating a recommendation as final.'
                  : quickCases.actionPlan.oneLineRecommendation}</Text>
                <Text>{blastImpactSummary(blast.findings)} · {counts.blockers}{evidence.reason ? ' · ' + evidence.reason : ''}</Text>
                <Inline space="space.100" shouldWrap>
                  <Button appearance="primary" onClick={() => setActivePanel('courtroom')}>
                    Open Courtroom &amp; Actions
                  </Button>
                  <Button appearance="subtle" onClick={() => setActivePanel('butterfly')}>
                    View blockers
                  </Button>
                  <Button appearance="subtle" onClick={() => setActivePanel('advisor')}>Ask Advisor</Button>
                </Inline>
              </SectionMessage>
          ) : null}
          {graph && blast ? (
            <Inline space="space.150" alignBlock="start" shouldWrap>
              <Box xcss={panelStyle}>
                <Stack space="space.075">
                  <Heading size="small">Schedule &amp; delay risk</Heading>
                  <Text>{counts.blockers} · {blastImpactSummary(blast.findings)}</Text>
                  <Text>{'Jira target: ' + (graph.releaseDate || 'No target set')}</Text>
                  <Text>{'Projected ship date: ' + (projectedShipDate(graph, blast) || 'Not enough data to set a date')}</Text>
                  <Button appearance="subtle" onClick={() => setActivePanel('butterfly')}>See Blast Radius</Button>
                </Stack>
              </Box>
              <Box xcss={panelStyle}>
                <Stack space="space.075">
                  <Heading size="small">Historical evidence</Heading>
                  <Text>{evidence.progressLabel || evidence.coverageLabel || 'Waiting for past-risk evidence'}</Text>
                  <Text>{evidence.isComplete
                    ? countLabel(ghostFindings.length, 'distinct historical source')
                    : 'Past-risk evidence is not complete.'}</Text>
                  <Button appearance="subtle" onClick={() => setActivePanel('ghost')}>Open Past Risk Check</Button>
                </Stack>
              </Box>
            </Inline>
          ) : null}
          <Heading size="medium">Release feed</Heading>
          {feedState !== 'loading' ? <Text>{countLabel(feedItems.length, 'feed entry', 'feed entries')}</Text> : null}
          {historyScanLimit < releaseCount ? (
            <SectionMessage appearance="warning" title="Historical scan is capped">
              <Text>{'Checking up to ' + historyScanLimit + ' of ' + releaseCount + ' selected issues. This is partial evidence; choose a narrower release for full coverage.'}</Text>
            </SectionMessage>
          ) : null}
          {feedState === 'loading' ? (
            <Box role="status">
              <Stack space="space.100">
                <Text>Scanning live Ghost history and release alerts...</Text>
                <FeedSkeleton />
              </Stack>
            </Box>
          ) : null}
          {feedState === 'unavailable' ? (
            <SectionMessage appearance="warning" title="Some pre-flight evidence is unavailable">
              <Text>
                Refresh and check the module status before treating the cockpit as complete.
              </Text>
            </SectionMessage>
          ) : null}
          {feedState === 'partial' ? (
            <SectionMessage appearance="warning" title="Pre-flight check is based on partial evidence">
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
                  {item.outsideSelection ? <Text>Outside the selected release; included because it blocks release work.</Text> : null}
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
              onTeamLookupStatus={onTeamLookupStatus}
            />
          ) : null}
          {activePanel === 'ghost' ? (
            <HistoricalRiskPanel
              contract={historicalRisk}
              releaseIssueKeys={releaseIssueKeys}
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
              onRefresh={refresh}
              onVerdictSaved={(saved) => {
                setVerdict(saved);
                setOperatorOutcome({ projectKey, versionId, title: 'Verdict published', detail: saved.title, url: saved.url });
              }}
              onDeclined={() => setOperatorOutcome({
                projectKey, versionId, title: 'Change declined', detail: 'No Jira or Confluence records changed.',
              })}
            />
          ) : null}
          {activePanel === 'judge-tools' ? (
            <JudgeToolsPanel
              spaceKey={demoSpaceKey}
              setSpaceKey={setDemoSpaceKey}
              graph={graph}
              projectKey={projectKey}
              siteUrl={siteUrl}
              doneCount={doneCount}
              releaseCount={releaseCount}
              onDeclined={() => setOperatorOutcome({ projectKey, versionId, title: 'Demo setup declined', detail: 'No Jira or Confluence records changed.' })}
              onSeeded={(result) => {
                const targetProject = result?.projectKey || projectKey;
                const seededVersionId = result.versionId ? String(result.versionId) : versionId;
                setOperatorOutcome({
                  projectKey: targetProject,
                  versionId: seededVersionId,
                  title: `Demo setup finished in ${result.projectName || targetProject}`,
                  detail: `Created ${result.createdIssues} Jira issues and ${result.createdPages} Confluence pages in ${result.spaceName || result.spaceKey}.`,
                  url: result.jiraSpaceUrl || '',
                });
                setActivePanel('');
                loadProject(targetProject, seededVersionId, true);
              }}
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
