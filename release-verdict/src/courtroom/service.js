import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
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
  timeZone,
  historicalRisk = null,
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
  const history = historicalFindingsForCourtroom(historicalRisk);
  const snapshot = { graph, blast, history, historicalRisk };
  return { ...snapshot, cases: buildCourtroomCases(snapshot) };
}

export async function saveCourtroomVerdict({
  projectKey,
  versionId,
  siteUrl,
  timeZone,
  historicalRisk,
  ...decision
}) {
  if (historicalRisk?.contract !== 'HistoricalRisk/v1' || historicalRisk.status === 'scanning') {
    throw new Error('Wait for the shared release history scan to finish before saving a verdict.');
  }
  const snapshot = await loadCourtroomSnapshot({
    projectKey, versionId, siteUrl, timeZone, historicalRisk,
  });
  const expectedKeys = new Set(snapshot.graph.nodes
    .filter((issue) => issue.inRelease)
    .map((issue) => issue.key.toUpperCase()));
  const reportedKeys = new Set([
    ...(historicalRisk.scans || []).map((scan) => String(scan.issueKey || '').toUpperCase()),
    ...(historicalRisk.errors || []).map((item) => String(item.issueKey || '').toUpperCase()),
  ]);
  if (historicalRisk.requestedCount !== expectedKeys.size
    || reportedKeys.size !== expectedKeys.size
    || [...expectedKeys].some((key) => !reportedKeys.has(key))) {
    throw new Error('The live release selection changed during scanning. Refresh evidence before saving a verdict.');
  }
  return publishVerdict({ snapshot, siteUrl, ...decision });
}

export { listCourtroomSpaces };
