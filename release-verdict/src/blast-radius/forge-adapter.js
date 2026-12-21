import api, { route } from '@forge/api';
import { computeBlastRadius } from './graph.mjs';
import { readGraph, readVersions } from './jira-data.mjs';
import { enrichAffectedOwnersWithTeams } from '../teamwork-graph.mjs';

async function jira(action, params) {
  const viewer = api.asUser();
  const res = action === 'versions'
    ? await viewer.requestJira(route`/rest/api/3/project/${params.projectKey}/version?startAt=${params.startAt}&maxResults=100`)
    : await viewer.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  if (!res.ok) throw new Error(`Jira could not load ${action === 'versions' ? 'project releases' : 'issues'} (HTTP ${res.status}). Check your access and retry.`);
  return res.json();
}

export function listBlastRadiusVersions(projectKey) {
  return readVersions(jira, projectKey);
}

export async function loadBlastRadius({
  projectKey,
  versionId,
  siteUrl,
  timeZone,
  includeTeamworkGraph = false,
}) {
  const versions = versionId ? await listBlastRadiusVersions(projectKey) : [];
  const graph = await readGraph(jira, { projectKey, versionId, versions, siteUrl, timeZone });
  if (includeTeamworkGraph) {
    const affectedOwners = computeBlastRadius(graph).findings.affectedOwners;
    const enrichment = await enrichAffectedOwnersWithTeams(affectedOwners.filter((owner) => owner.ownerId || owner.name !== 'Unassigned'));
    graph.teamworkGraph = { ...enrichment.status, owners: enrichment.owners };
  }
  return graph;
}

// Shared caller-authorized Jira data adapter for project-page, Courtroom, and MCP flows.
export async function getBlastRadiusFindings(selection) {
  return computeBlastRadius(await loadBlastRadius(selection)).findings;
}
