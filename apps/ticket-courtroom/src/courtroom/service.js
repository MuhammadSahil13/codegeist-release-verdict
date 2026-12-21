import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { collectHistoricalRisks } from './history';
import { buildCourtroomCases, isConfirmedVerdict } from './logic.mjs';
import { publishVerdict } from './confluence';

const isProjectKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/i.test(value);
const isVersionId = (value) => typeof value === 'string' && (value === '' || /^\d+$/.test(value));

export async function loadCourtroomSnapshot({ projectKey, versionId, siteUrl = '', timeZone }) {
  if (!isProjectKey(projectKey)) throw new Error('Enter a valid Jira project key.');
  if (!isVersionId(versionId)) throw new Error('Select a valid Jira fix version.');

  const graph = await loadBlastRadius({ projectKey, versionId, siteUrl, timeZone });
  const blast = computeBlastRadius(graph);
  const history = await collectHistoricalRisks(graph, siteUrl);
  const snapshot = { graph, blast, history };
  return { ...snapshot, cases: buildCourtroomCases(snapshot) };
}

export async function saveCourtroomVerdict({ projectKey, versionId, siteUrl, timeZone, confirmed, ...decision }) {
  if (!isConfirmedVerdict(confirmed)) throw new Error('Review the exact verdict before saving it.');
  const snapshot = await loadCourtroomSnapshot({ projectKey, versionId, siteUrl, timeZone });
  return publishVerdict({ snapshot, siteUrl, ...decision });
}

export async function getReleaseBrief(request) {
  const payload = request?.payload && typeof request.payload === 'object'
    ? request.payload
    : request || {};
  const context = request?.context || {};
  try {
    const snapshot = await loadCourtroomSnapshot({
      projectKey: payload.projectKey,
      versionId: String(payload.versionId || ''),
      siteUrl: context.siteUrl || '',
    });
    return {
      ...snapshot.cases,
      keywords: snapshot.history.keywords,
      jiraQuery: snapshot.history.jiraQuery,
      historicalFindings: [
        ...snapshot.cases.historicalFindings,
      ],
      confluenceStatus: snapshot.history.confluenceStatus,
    };
  } catch (error) {
    return { error: error?.message || 'Could not build the release readiness brief.' };
  }
}

export async function listCourtroomVersions(projectKey) {
  if (!isProjectKey(projectKey)) throw new Error('Enter a valid Jira project key.');
  return listBlastRadiusVersions(projectKey);
}
