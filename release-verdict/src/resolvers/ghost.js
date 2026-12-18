import api, { route } from '@forge/api';
import {
  scanGhostHistory as scanSharedGhostHistory,
  saveMitigation as saveSharedMitigation,
} from '@codegeist/ghost-core';
import { enrichGhostFindings } from '../teamwork-graph.mjs';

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
  return right.score - left.score
    || left.source.localeCompare(right.source)
    || String(left.id).localeCompare(String(right.id));
}

export async function scanGhostHistory(issueKey, siteUrl, options = {}) {
  const data = await scanSharedGhostHistory(issueKey, siteUrl, { ...options, api, route });
  const jiraFindings = data.findings.filter((finding) => finding.source === 'JIRA');
  const confluenceFindings = data.findings.filter((finding) => finding.source === 'CONFLUENCE');
  const graph = await enrichGhostFindings({
    jiraFindings,
    confluenceFindings,
    cloudId: options.cloudId || '',
    siteUrl,
    excludedIssueKeys: options.excludedIssueKeys,
    currentIssueKey: issueKey,
    lookupAssignees: lookupIssueAssignees,
  });
  const findings = [...graph.confluenceFindings, ...graph.jiraFindings].sort(findingOrder);
  return {
    ...data,
    findings,
    findingsCount: findings.length,
    teamworkGraph: graph.status,
  };
}

export async function saveMitigation(issueKey, input = {}) {
  return saveSharedMitigation(issueKey, input, { api, route });
}
