import api, { route } from '@forge/api';
import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius, rankStoriesByImpact } from '../blast-radius/graph.mjs';
import { buildCourtroomCases, historicalFindingsForCourtroom } from '../courtroom/logic.mjs';
import { collectReleaseHistoricalRisk, getSavedReleaseVerdict } from '../dashboard/service';
import { historyCoverage, scanAgentHistory, prioritizeHistoricalIssueKeys } from '../dashboard/history.mjs';
import { scanGhostHistory } from '@codegeist/ghost-core';
import { assignedBlastOwners, affectedOwnerTeamLabels, blastImpactSummary, projectedShipDate } from '../dashboard/presentation.mjs';
import { uniqueReleaseFindings } from '../dashboard/evidence-identity.mjs';

const inputOf = (payload) => payload?.payload || payload || {};
const issueKeyPattern = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const projectKeyPattern = /^[A-Z][A-Z0-9_]*$/;

async function readWithin(milliseconds, read) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(read),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Read deadline reached.')), milliseconds); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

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

function releaseScope(payload) {
  const input = inputOf(payload);
  const projectKey = String(input.projectKey || '').trim().toUpperCase();
  if (!projectKeyPattern.test(projectKey)) throw new Error('Choose a valid Jira project key.');
  const requested = String(input.fixVersion || '').trim();
  return { projectKey, fixVersion: /^all project issues$/i.test(requested) ? '' : requested };
}

async function snapshot(payload, context = {}, { includeTeamworkGraph = false } = {}) {
  const { projectKey, fixVersion } = releaseScope(payload);
  const version = fixVersion
    ? (await readWithin(6500, () => listBlastRadiusVersions(projectKey))).find((item) => item.name.toLowerCase() === fixVersion.toLowerCase())
    : null;
  if (fixVersion && !version) throw new Error('That release was not found in the selected Jira project.');
  const siteUrl = await readWithin(2500, () => siteOrigin({
    ...payload, context: { ...payload?.context, ...context },
  })).catch(() => '');
  const requestedTimeZone = String(inputOf(payload).timeZone || '').slice(0, 80);
  let timeZone = 'UTC';
  try { timeZone = new Intl.DateTimeFormat('en', { timeZone: requestedTimeZone }).resolvedOptions().timeZone; }
  catch { /* Direct Agent calls default to UTC when no usable zone was supplied. */ }
  const graph = await loadBlastRadius({
    timeZone,
    projectKey, versionId: version?.id || '', siteUrl, includeTeamworkGraph, dashboard: true,
  });
  const blast = computeBlastRadius(graph);
  const selection = graph.nodes.filter((issue) => issue.inRelease);
  return { graph, blast, selection, version, projectKey, timeZone };
}
const issueLink = (siteUrl, key) => (siteUrl || '') + '/browse/' + encodeURIComponent(key);
const graphWarnings = ({ graph, blast }) => [
  ...(graph.budgetLimited ? ['The Jira dependency scan reached its time limit. Counts reflect only retrieved issues.']
    : graph.partial || graph.limited ? ['Some linked Jira issues could not be accessed.'] : []),
  ...(blast.cycles.length ? ['A dependency loop makes the release date uncertain.'] : []),
  ...(blast.uncertainReleaseDate && !blast.cycles.length ? ['Some dependent work has no usable date.'] : []),
];
const fail = (message) => ({ status: 'unavailable', message });

export async function getReleaseContextAction(payload = {}) {
  let scope;
  try { scope = releaseScope(payload); }
  catch { return fail('Choose a valid Jira project key.'); }
  const { projectKey, fixVersion } = scope;
  try {
    const versions = await readWithin(6500, () => listBlastRadiusVersions(projectKey));
    const availableReleases = versions.map(({ name, released }) => ({ name, released }));
    const version = fixVersion && versions.find((item) => item.name.toLowerCase() === fixVersion.toLowerCase());
    if (fixVersion && !version) {
      return { ...fail('That release was not found in the selected Jira project.'), projectKey, availableReleases };
    }
    return {
      status: 'ready', projectKey, release: version?.name || 'All project issues',
      availableReleases, issueCount: null, doneCount: null,
      viewedAt: new Date().toISOString(), partial: ['This context lists visible releases only. Run Read Release Risk Summary for issue counts and release evidence.'],
      surfaces: ['Release Verdict Jira project page', 'Past Risk Check on work items', 'Courtroom verdicts in Confluence'],
      accessNote: 'This lists Release Verdict surfaces, not other installed Atlassian apps.',
    };
  } catch {
    return { ...fail('Could not list Jira releases for this project. Check project access in Jira and retry.'), projectKey };
  }
}

export async function getBlastRadiusAction(payload = {}, context = {}) {
  try {
    const data = await snapshot(payload, context, { includeTeamworkGraph: true });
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
      impactSummary: blastImpactSummary(impact),
      blockers: impact.activeBlockers.slice(0, 12).map(attachLink),
      impacted: impact.blockedItems.slice(0, 12).map(attachLink),
      impactedDetailsShown: Math.min(12, impact.blockedItems.length),
      unassignedTicketKeys: impact.unassignedTicketKeys,
      owners: assignedBlastOwners(impact.affectedOwners).map(({ name, ticketKeys }) => ({ name, ticketKeys })),
      verifiedOwnerTeams: affectedOwnerTeamLabels(impact.affectedOwners, graph.teamworkGraph?.owners),
      teamAvailability: graph.teamworkGraph?.status === 'ready' ? 'Team membership available for the owners listed.' : 'Not all affected Jira assignees have visible team memberships.',
      cyclePaths: shown.cycles, partial,
      projectedShipDate: projectedShipDate(graph, shown),
      calculationDate: graph.today, timeZone: data.timeZone,
      focus: rankStoriesByImpact(shown).slice(0, 5).map(attachLink),
    };
  } catch {
    return fail('Could not check the live dependency chain. Try again from the Release Verdict page.');
  }
}

function sourceReadStatus(httpStatus) {
  if (httpStatus === 401 || httpStatus === 403) return 'access-required';
  if (httpStatus === 404) return 'not-visible';
  if (httpStatus === 429) return 'rate-limited';
  return 'unavailable';
}

function historyStatus(value) {
  if (value === 'ok') return 'ok';
  const httpStatus = /^unavailable \((?:HTTP )?(\d{3})\)$/.exec(value || '')?.[1];
  return sourceReadStatus(Number(httpStatus));
}

export async function getPastRiskAction(payload = {}, context = {}) {
  const key = String(inputOf(payload).issueKey || '').trim().toUpperCase();
  if (!issueKeyPattern.test(key)) return fail('Enter a valid Jira work-item key.');
  let record;
  let issueRead = 'unavailable';
  try {
    await readWithin(6000, async () => {
      const response = await api.asUser().requestJira(
        route`/rest/api/3/issue/${key}?fields=summary,status,project,description,labels,components,fixVersions,issuelinks`,
        { headers: { Accept: 'application/json' } },
      );
      if (!response.ok) { issueRead = sourceReadStatus(response.status); return; }
      const candidate = await response.json();
      if (candidate?.key === key && typeof candidate.fields?.summary === 'string' && candidate.fields.summary.trim()) {
        record = candidate;
        issueRead = 'ok';
      }
    });
  } catch (error) {
    if (error?.code === 'NEEDS_AUTHENTICATION_ERR') issueRead = 'access-required';
  }
  if (issueRead !== 'ok' || !record) {
    console.warn('rovo.past-risk.issue-read', { status: issueRead });
    const message = issueRead === 'access-required' ? 'The Agent is not authorized to read this Jira issue. Check Jira authorization and project permissions.'
      : issueRead === 'not-visible' ? 'This issue was not found or is not visible to the Agent.'
        : issueRead === 'rate-limited' ? 'Jira is limiting requests. Wait a moment and retry.'
          : 'The Agent could not verify this Jira issue. Retry from the work item.';
    return { ...fail(message), issueRead };
  }
  const siteUrl = await readWithin(2500, () => siteOrigin({ ...payload, context: { ...payload?.context, ...context } })).catch(() => '');
  const issue = { key, summary: record.fields.summary, status: record.fields.status?.name || null, url: issueLink(siteUrl, key) };
  try {
    const result = await readWithin(15000, () => scanGhostHistory(key, siteUrl, { api, route, issueData: record }));
    const sources = { jiraHistory: historyStatus(result.jiraStatus), confluenceHistory: historyStatus(result.confluenceStatus) };
    const scanComplete = Object.values(sources).every((status) => status === 'ok');
    if (!scanComplete) console.warn('rovo.past-risk.history', sources);
    return {
      status: scanComplete ? 'ready' : 'partial', issueRead: 'ok', issue, sources,
      riskLevel: scanComplete || result.riskLevel === 'HIGH' ? result.riskLevel : 'UNKNOWN', scanComplete,
      evidence: uniqueReleaseFindings([{ issueKey: key, findings: result.findings }]).map(({ title, url, source, severity, snippet }) =>
        ({ title, url, source, severity, snippet })),
      note: scanComplete ? 'Past matches are evidence to review, not proof that the same problem affects this ticket.'
        : 'The historical scan could not check every source. Do not interpret missing evidence as low risk.',
    };
  } catch {
    console.warn('rovo.past-risk.history', { status: 'unavailable' });
    return {
      status: 'partial', issueRead: 'ok', issue, riskLevel: 'UNKNOWN', scanComplete: false,
      sources: { jiraHistory: 'unavailable', confluenceHistory: 'unavailable' }, evidence: [],
      note: 'The Jira issue was verified, but historical evidence could not be checked. Retry from the issue’s Past Risk Check.',
    };
  }
}

async function releaseEvidence(payload, context) {
  const data = await snapshot(payload, context);
  const { graph, blast, selection, version, projectKey } = data;
  const keys = selection.map(({ key }) => key);
  const priorityKeys = prioritizeHistoricalIssueKeys(keys, blast);
  const [sampleResult, verdictResult] = await Promise.allSettled([
    scanAgentHistory(priorityKeys, (batch) => collectReleaseHistoricalRisk(batch, graph.siteUrl, {
      versionName: version?.name || '', excludedIssueKeys: keys,
    })),
    readWithin(12500, () => getSavedReleaseVerdict({ projectKey, fixVersion: version?.name || '', siteUrl: graph.siteUrl })),
  ]);
  const sample = sampleResult.status === 'fulfilled' ? sampleResult.value : { status: 'unavailable', scannedCount: 0, scans: [] };
  const verdict = verdictResult.status === 'fulfilled' ? verdictResult.value : { status: 'unavailable' };
  const coverage = historyCoverage(sample, keys.length);
  const full = coverage.complete;
  const history = historicalFindingsForCourtroom({
    ...sample, requestedCount: keys.length,
    status: full ? sample.status : 'partial',
  }, keys);
  const cases = buildCourtroomCases({ graph, blast, history });
  const partial = graphWarnings(data);
  if (!full) partial.push('Ghost history checked ' + coverage.scannedCount + ' of ' + coverage.requestedCount
    + ' retrieved issues; the Agent scan did not finish all sources. Open Past Risks for the full scan.');
  if (verdict.status === 'unavailable') partial.push('The saved Confluence verdict could not be checked.');
  return {
    projectKey, release: version?.name || 'All project issues',
    recommendedVerdict: cases.riskLevel === 'HIGH' ? 'Wait'
      : (!selection.length || partial.length || cases.riskLevel === 'UNKNOWN') ? 'Need more evidence'
        : cases.actionPlan.recommendedVerdict === 'Approve Release' ? 'Ship' : 'Wait',
    riskLevel: cases.riskLevel, issueCount: cases.releaseCount, doneCount: cases.doneCount,
    historyCoverage: coverage, calculationDate: graph.today, timeZone: data.timeZone,
    projectedShipDate: projectedShipDate(graph, blast),
    blockers: blast.findings.activeBlockers.map((item) => ({ ...item, url: issueLink(graph.siteUrl, item.key) })),
    impactedCount: blast.findings.blockedItems.length,
    bufferedCount: blast.findings.bufferedItems.length,
    impactSummary: blastImpactSummary(blast.findings),
    shipEvidence: cases.shipCase, waitEvidence: cases.dontShipCase,
    nextStep: partial.length
      ? 'Review the missing evidence before making a ship decision.'
      : cases.actionPlan.oneLineRecommendation,
    partial,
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
