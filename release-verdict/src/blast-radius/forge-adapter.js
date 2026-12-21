import api, { route } from '@forge/api';
import { computeBlastRadius } from './graph.mjs';
import { boundedJiraReader, readGraph, readVersions, withReadDeadline } from './jira-data.mjs';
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

const dashboardJiraBudget = { milliseconds: 15000, maxRequests: 16 };

export function listBlastRadiusVersions(projectKey, { dashboard = false } = {}) {
  return readVersions(dashboard ? boundedJiraReader(jira, dashboardJiraBudget) : jira, projectKey);
}

export async function loadBlastRadius({
  projectKey,
  versionId,
  siteUrl,
  timeZone,
  includeTeamworkGraph = false,
  dashboard = false,
}) {
  const request = dashboard ? boundedJiraReader(jira, dashboardJiraBudget) : jira;
  const versions = versionId ? await readVersions(request, projectKey) : [];
  const graph = await readGraph(request, { projectKey, versionId, versions, siteUrl, timeZone });
  if (includeTeamworkGraph) {
    const affectedOwners = computeBlastRadius(graph).findings.affectedOwners;
    const owners = affectedOwners.filter((owner) => owner.ownerId || owner.name !== 'Unassigned');
    const enrich = () => enrichAffectedOwnersWithTeams(owners);
    if (dashboard && (graph.limited || owners.length > 12)) {
      graph.teamworkGraph = { status: 'partial', failed: true, owners: [] };
    } else {
      const enrichment = dashboard ? await withReadDeadline(enrich, 3000).catch(() => null) : await enrich();
      graph.teamworkGraph = enrichment ? { ...enrichment.status, owners: enrichment.owners }
        : { status: 'partial', failed: true, owners: [] };
    }
  }
  return graph;
}

// Shared caller-authorized Jira data adapter for project-page, Courtroom, and MCP flows.
export async function getBlastRadiusFindings(selection) {
  return computeBlastRadius(await loadBlastRadius(selection)).findings;
}
