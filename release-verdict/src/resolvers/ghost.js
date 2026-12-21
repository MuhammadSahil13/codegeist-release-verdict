import api, { route } from '@forge/api';
import {
  scanGhostHistory as scanSharedGhostHistory,
  saveMitigation as saveSharedMitigation,
} from '@codegeist/ghost-core';
import { loadBlastRadius } from '../blast-radius/forge-adapter';
import { computeBlastRadius } from '../blast-radius/graph.mjs';
import { enrichGhostFindings } from '../teamwork-graph.mjs';
import { enrichGhostWithinBudget } from './ghost-enrichment.mjs';

function quoteJql(value) {
  const safeValue = String(value).replace(/[\u0000-\u001f\u007f]/g, ' ');
  return `"${safeValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

async function lookupIssueAssignees(keys) {
  const valid = [...new Set(keys)].filter((key) => /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(key));
  if (!valid.length) return new Map();
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql: `key in (${valid.map(quoteJql).join(', ')})`,
        maxResults: Math.min(valid.length, 50),
        fields: ['assignee', 'reporter'],
      }),
    });
    if (!response.ok) return new Map();
    const data = await response.json();
    return new Map((data.issues || []).map((issue) => [
      String(issue.key).toUpperCase(),
      {
        assignee: issue.fields?.assignee?.displayName || '',
        reporter: issue.fields?.reporter?.displayName || '',
      },
    ]));
  } catch {
    return new Map();
  }
}

function findingOrder(left, right) {
  const severityRank = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  return (severityRank[right.severity] || 0) - (severityRank[left.severity] || 0)
    || right.score - left.score
    || left.source.localeCompare(right.source)
    || String(left.id).localeCompare(String(right.id));
}

async function computeTicketBlastImpact(issueKey, projectKey, siteUrl) {
  if (!issueKey || !projectKey) return null;
  try {
    const graph = await loadBlastRadius({ projectKey, versionId: '', siteUrl });
    const blast = computeBlastRadius(graph);
    const node = blast.items.find((item) => item.key.toUpperCase() === issueKey.toUpperCase());
    if (!node) return null;
    const affectsCount = node.downstreamCount || 0;
    const impactTier = affectsCount >= 2 || (node.state === 'late' && affectsCount >= 1)
      ? 'MAIN'
      : affectsCount === 1
        ? 'SUPPORTING'
        : 'STANDALONE';
    const priorityGuidance = impactTier === 'MAIN'
      ? `Main / High-Impact Story — chain reaches ${affectsCount} downstream ${affectsCount === 1 ? 'ticket' : 'tickets'}. Finish first to prevent cascading delays.`
      : impactTier === 'SUPPORTING'
        ? `Chain reaches 1 downstream ticket (${node.downstream.join(', ')}). Watch dependencies closely.`
        : '0 downstream dependencies — standard priority (does not block other stories).';
    return {
      affectsCount,
      directBlocks: node.downstream || [],
      blockedBy: node.upstream || [],
      state: node.state,
      daysLate: node.daysLate || 0,
      impactTier,
      priorityGuidance,
    };
  } catch {
    return null;
  }
}

export async function scanGhostHistory(issueKey, siteUrl, options = {}) {
  // Shared Ghost excludes the ticket and its own fix versions, without depending on dashboard selection.
  const data = await scanSharedGhostHistory(issueKey, siteUrl, { issueData: options.issueData, api, route });
  const jiraFindings = data.findings.filter((finding) => finding.source === 'JIRA');
  const confluenceFindings = data.findings.filter((finding) => finding.source === 'CONFLUENCE');
  const [graph, blastImpact] = await Promise.all([
    enrichGhostWithinBudget({
      jiraFindings,
      confluenceFindings,
      cloudId: options.cloudId || '',
      siteUrl,
      excludedIssueKeys: data.issue?.key ? [data.issue.key] : [],
      currentIssueKey: issueKey,
      lookupAssignees: lookupIssueAssignees,
    }, enrichGhostFindings),
    options.includeBlastImpact ? computeTicketBlastImpact(issueKey, data.issue?.projectKey, siteUrl) : Promise.resolve(null),
  ]);
  const findings = [...graph.confluenceFindings, ...graph.jiraFindings].sort(findingOrder);
  return {
    ...data,
    findings,
    findingsCount: findings.length,
    teamworkGraph: graph.status,
    ...(blastImpact ? { blastImpact } : {}),
  };
}

export async function saveMitigation(issueKey, input = {}) {
  return saveSharedMitigation(issueKey, input, { api, route });
}
