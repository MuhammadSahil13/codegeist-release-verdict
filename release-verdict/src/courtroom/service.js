import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { collectReleaseHistoricalRisk } from '../dashboard/service';
import {
  buildCourtroomCases,
  historicalFindingsForCourtroom,
  normalizeVersionId,
} from './logic.mjs';
import { listCourtroomSpaces, publishVerdict } from './confluence';

const isProjectKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/i.test(value);

export async function listCourtroomVersions(projectKey) {
  if (!isProjectKey(projectKey)) throw new Error('Enter a valid Jira project key.');
  return listBlastRadiusVersions(projectKey);
}

export async function loadCourtroomSnapshot({
  projectKey,
  versionId,
  siteUrl = '',
  cloudId = '',
  timeZone,
}) {
  if (!isProjectKey(projectKey)) throw new Error('Enter a valid Jira project key.');
  const selectedVersionId = normalizeVersionId(versionId);
  const versions = await listCourtroomVersions(projectKey);
  if (selectedVersionId && !versions.some((version) => version.id === selectedVersionId)) {
    throw new Error('That Jira release is not available in the selected project.');
  }

  const graph = await loadBlastRadius({
    projectKey: projectKey.toUpperCase(),
    versionId: selectedVersionId,
    siteUrl,
    timeZone,
  });
  const blast = computeBlastRadius(graph);
  const issueKeys = graph.nodes.filter((issue) => issue.inRelease).map((issue) => issue.key);
  const historicalRisk = await collectReleaseHistoricalRisk(issueKeys, siteUrl, {
    versionName: graph.fixVersion || '',
    cloudId,
  });
  const history = historicalFindingsForCourtroom(historicalRisk);
  const snapshot = { graph, blast, history, historicalRisk };
  return { ...snapshot, cases: buildCourtroomCases(snapshot) };
}

export async function saveCourtroomVerdict({
  projectKey,
  versionId,
  siteUrl,
  cloudId,
  timeZone,
  ...decision
}) {
  const snapshot = await loadCourtroomSnapshot({ projectKey, versionId, siteUrl, cloudId, timeZone });
  return publishVerdict({ snapshot, siteUrl, ...decision });
}

export { listCourtroomSpaces };
