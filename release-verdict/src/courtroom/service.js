import api, { route } from '@forge/api';
import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import {
  buildCourtroomCases,
  historicalFindingsForCourtroom,
  normalizeVersionId,
} from './logic.mjs';
import { listCourtroomSpaces, publishVerdict } from './confluence';

const isProjectKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/i.test(value);
const isIssueKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(value);
const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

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
    dashboard: true,
  });
  const blast = computeBlastRadius(graph);
  const history = historicalFindingsForCourtroom(historicalRisk);
  const snapshot = { graph, blast, history, historicalRisk };
  return { ...snapshot, cases: buildCourtroomCases(snapshot) };
}

export async function saveCourtroomVerdict({
  confirmed,
  projectKey,
  versionId,
  siteUrl,
  timeZone,
  historicalRisk,
  ...decision
}) {
  if (confirmed !== true) throw new Error('Confirm the exact Confluence verdict before saving.');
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

/**
 * Human-confirmed Cut & Ship action: removes specified blocked/late tickets
 * from a Jira fixVersion so the remaining release tickets can ship cleanly.
 */
export async function deferIssuesFromRelease({ versionId, issueKeys, confirmed }) {
  if (confirmed !== true) throw new Error('Confirm the exact release removals first.');
  const normalizedVersionId = normalizeVersionId(versionId);
  if (!normalizedVersionId) throw new Error('Select a specific Jira fixVersion before removing tickets.');
  const validKeys = [...new Set((issueKeys || []).map((k) => String(k || '').trim().toUpperCase()))]
    .filter(isIssueKey)
    .slice(0, 10);
  if (!validKeys.length) throw new Error('Provide at least one valid Jira issue key to remove.');

  const updated = [];
  const failed = [];
  for (const key of validKeys) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        update: {
          fixVersions: [{ remove: { id: normalizedVersionId } }],
        },
      }),
    });
    if (res.ok) updated.push(key);
    else failed.push({ key, status: res.status });
  }
  return { versionId: normalizedVersionId, updated, failed };
}

/**
 * Human-confirmed Schedule Compression action: updates Jira due dates
 * for tickets confirmed in the compression plan.
 */
export async function applyScheduleCompression({ updates, confirmed }) {
  if (confirmed !== true) throw new Error('Confirm the exact due date changes first.');
  const validUpdates = (Array.isArray(updates) ? updates : [])
    .filter((item) => isIssueKey(item?.key) && isIsoDate(item?.proposedDueDate))
    .slice(0, 15);
  if (!validUpdates.length) throw new Error('Provide at least one valid { key, proposedDueDate } update.');

  const updated = [];
  const failed = [];
  for (const item of validUpdates) {
    const key = item.key.trim().toUpperCase();
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=duedate`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) { failed.push({ key, status: response.status }); continue; }
    const current = (await response.json()).fields?.duedate || null;
    if (current === item.proposedDueDate) continue;
    if (Object.hasOwn(item, 'expectedDueDate') && current !== item.expectedDueDate) {
      failed.push({ key, status: 409 });
      continue;
    }
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: { duedate: item.proposedDueDate },
      }),
    });
    if (res.ok) updated.push({ key, dueDate: item.proposedDueDate });
    else failed.push({ key, status: res.status });
  }
  return { updated, failed };
}

export { listCourtroomSpaces };

export { previewCourtroomVerdictUpdate, updateCourtroomVerdict } from './confluence';
