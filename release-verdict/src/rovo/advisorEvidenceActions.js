import api, { route } from '@forge/api';
import { loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius, rankStoriesByImpact } from '../blast-radius/graph.mjs';
import { buildCourtroomCases, historicalFindingsForCourtroom } from '../courtroom/logic.mjs';
import { listCourtroomVersions } from '../courtroom/service';
import { collectReleaseHistoricalRisk, getSavedReleaseVerdict } from '../dashboard/service';
import { historicalRiskBatchSize, prioritizeHistoricalIssueKeys } from '../dashboard/history.mjs';
import { getHistoricalRisks } from '../mcp/service';
import { assignedBlastOwners, affectedOwnerTeamLabels } from '../dashboard/presentation.mjs';
import { uniqueReleaseFindings } from '../dashboard/evidence-identity.mjs';

const inputOf = (payload) => payload?.payload || payload || {};
const issueKeyPattern = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const projectKeyPattern = /^[A-Z][A-Z0-9_]*$/;

async function siteOrigin(payload) {
  try {
    let url = payload?.context?.siteUrl || payload?.context?.jira?.url || '';
    if (!url) {
      const response = await api.asUser().requestJira(route`/rest/api/3/serverInfo`);
      if (response.ok) url = (await response.json()).baseUrl || '';
    }
    const { protocol, hostname, origin } = new URL(url);
    return protocol === 'https:' && hostname.endsWith('.atlassian.net') ? origin : '';
  } catch {
    return '';
  }
}

async function snapshot(payload, context = {}) {
  const input = inputOf(payload);
  const projectKey = String(input.projectKey || '').trim().toUpperCase();
  if (!projectKeyPattern.test(projectKey)) throw new Error('Choose a valid Jira project key.');
  const requested = String(input.fixVersion || '').trim();
  const fixVersion = /^all project issues$/i.test(requested) ? '' : requested;
  const versions = await listCourtroomVersions(projectKey);
  const version = fixVersion
    ? versions.find((item) => item.name.toLowerCase() === fixVersion.toLowerCase())
    : null;
  if (fixVersion && !version) throw new Error('That release was not found in the selected Jira project.');
  const graph = await loadBlastRadius({ projectKey, versionId: version?.id || '', siteUrl: await siteOrigin({ ...payload, context: { ...payload?.context, ...context } }), includeTeamworkGraph: true });
  const blast = computeBlastRadius(graph);
  const selection = graph.nodes.filter((issue) => issue.inRelease);
  return { graph, blast, selection, version, versions, projectKey };
}
const issueLink = (siteUrl, key) => (siteUrl || '') + '/browse/' + encodeURIComponent(key);
const graphWarnings = ({ graph, blast }) => [
  ...(graph.partial || graph.limited ? ['Some linked Jira issues could not be accessed.'] : []),
  ...(blast.cycles.length ? ['A dependency loop makes the release date uncertain.'] : []),
  ...(blast.uncertainReleaseDate && !blast.cycles.length ? ['Some dependent work has no usable date.'] : []),
];
const fail = (message) => ({ status: 'unavailable', message });

export async function getReleaseContextAction(payload = {}, context = {}) {
  try {
    const data = await snapshot(payload, context);
    const { graph, selection, version, versions, projectKey } = data;
    return {
      projectKey, release: version?.name || 'All project issues',
      availableReleases: versions.map(({ name, released }) => ({ name, released })),
      issueCount: selection.length, doneCount: selection.filter((issue) => issue.done).length,
      viewedAt: graph.computedAt, partial: graphWarnings(data),
      surfaces: ['Release Verdict Jira project page', 'Past Risk Check on work items', 'Courtroom verdicts in Confluence'],
      accessNote: 'This lists Release Verdict surfaces, not other installed Atlassian apps.',
    };
  } catch {
    return fail('Could not read the Jira release context. Check the project and release and retry.');
  }
}

export async function getBlastRadiusAction(payload = {}, context = {}) {
  try {
    const data = await snapshot(payload, context);
    const { graph, blast, projectKey, version } = data;
    const input = inputOf(payload);
    const key = String(input.issueKey || '').trim().toUpperCase();
    const days = Number(input.slipDays || 0);
    const item = key ? blast.items.find((entry) => entry.key === key) : null;
    if ((key && !item) || !Number.isInteger(days) || days < 0 || days > 60 || (days && !key)) {
      return fail('Choose a work item in this dependency graph and a delay between 0 and 60 days.');
    }
    const shown = days ? computeBlastRadius(graph, { key, days }) : blast;
    const impact = shown.findings;
    const partial = graphWarnings({ graph, blast: shown });
    const attachLink = (entry) => ({ ...entry, url: issueLink(graph.siteUrl, entry.key) });
    return {
      projectKey, release: version?.name || 'All project issues',
      simulation: days ? { issueKey: key, days, changedJira: false } : null,
      selectedIssue: item ? { key, url: issueLink(graph.siteUrl, key), chain: shown.items.find((entry) => entry.key === key)?.chain || [] } : null,
      lateCount: impact.lateIssues.length, blockerCount: impact.activeBlockers.length,
      impactedCount: impact.blockedItems.length, bufferedCount: impact.bufferedItems.length,
      blockers: impact.activeBlockers.slice(0, 12).map(attachLink),
      impacted: impact.blockedItems.slice(0, 12).map(attachLink),
      impactedDetailsShown: Math.min(12, impact.blockedItems.length),
      unassignedTicketKeys: impact.unassignedTicketKeys,
      owners: assignedBlastOwners(impact.affectedOwners).map(({ name, ticketKeys }) => ({ name, ticketKeys })),
      verifiedOwnerTeams: affectedOwnerTeamLabels(impact.affectedOwners, graph.teamworkGraph?.owners),
      teamAvailability: graph.teamworkGraph?.status === 'ready' ? 'Team membership available for the owners listed.' : 'Not all affected Jira assignees have visible team memberships.',
      cyclePaths: shown.cycles, partial,
      projectedShipDate: partial.length ? null : impact.impliedReleaseDate,
      focus: rankStoriesByImpact(shown).slice(0, 5).map(attachLink),
    };
  } catch {
    return fail('Could not check the live dependency chain. Try again from the Release Verdict page.');
  }
}

export async function getPastRiskAction(payload = {}, context = {}) {
  try {
    const key = String(inputOf(payload).issueKey || '').trim().toUpperCase();
    if (!issueKeyPattern.test(key)) return fail('Enter a valid Jira work-item key.');
    const result = await getHistoricalRisks(key, await siteOrigin({ ...payload, context: { ...payload?.context, ...context } }));
    return {
      issue: result.issue, riskLevel: result.riskLevel, scanComplete: result.jiraStatus === 'ok' && result.confluenceStatus === 'ok',
      evidence: uniqueReleaseFindings([{ issueKey: key, findings: result.findings }]).map(({ title, url, source, severity, snippet }) =>
        ({ title, url, source, severity, snippet })),
      note: 'Past matches are evidence to review, not proof that the same problem affects this ticket.',
    };
  } catch {
    return fail('Could not look up past risks for this Jira work item. Check access and retry.');
  }
}

async function releaseEvidence(payload, context) {
  const data = await snapshot(payload, context);
  const { graph, blast, selection, version, projectKey } = data;
  const keys = selection.map(({ key }) => key);
  const priorityKeys = prioritizeHistoricalIssueKeys(keys, blast);
  const sampled = priorityKeys.slice(0, historicalRiskBatchSize);
  const [sample, verdict] = await Promise.all([
    collectReleaseHistoricalRisk(sampled, graph.siteUrl, {
      versionName: version?.name || '', excludedIssueKeys: keys,
    }),
    getSavedReleaseVerdict({ projectKey, fixVersion: version?.name || '', siteUrl: graph.siteUrl }),
  ]);
  const full = sample.scannedCount === keys.length && sample.status !== 'partial'
    && sample.status !== 'unavailable';
  const history = historicalFindingsForCourtroom({
    ...sample, requestedCount: keys.length,
    status: full ? sample.status : 'partial',
  });
  const cases = buildCourtroomCases({ graph, blast, history });
  const partial = graphWarnings(data);
  if (!full) partial.push('Past history checked ' + sample.scannedCount + ' of ' + keys.length + ' selected issues. Open Past Risks for the full scan.');
  if (verdict.status === 'unavailable') partial.push('The saved Confluence verdict could not be checked.');
  return {
    projectKey, release: version?.name || 'All project issues',
    recommendedVerdict: cases.riskLevel === 'HIGH' ? 'Wait'
      : (!selection.length || partial.length || cases.riskLevel === 'UNKNOWN') ? 'Need more evidence'
        : cases.actionPlan.recommendedVerdict === 'Approve Release' ? 'Ship' : 'Wait',
    riskLevel: cases.riskLevel, issueCount: cases.releaseCount, doneCount: cases.doneCount,
    blockers: blast.findings.activeBlockers.map((item) => ({ ...item, url: issueLink(graph.siteUrl, item.key) })),
    impactedCount: blast.findings.blockedItems.length,
    bufferedCount: blast.findings.bufferedItems.length,
    shipEvidence: cases.shipCase, waitEvidence: cases.dontShipCase,
    nextStep: cases.actionPlan.oneLineRecommendation, partial,
    pastEvidence: uniqueReleaseFindings(sample.scans).slice(0, 6).map(({ title, source, severity, url }) => ({ title, source, severity, url })),
    savedVerdict: verdict.status === 'saved' ? { title: verdict.title, url: verdict.url } : { status: verdict.status },
  };
}

export async function getReleaseRiskSummaryAction(payload = {}, context = {}) {
  try {
    return await releaseEvidence(payload, context);
  } catch {
    return fail('Could not assemble live release evidence. Check the release selection and try again.');
  }
}

export async function getCourtroomEvidenceAction(payload = {}, context = {}) {
  return getReleaseRiskSummaryAction(payload, context);
}
