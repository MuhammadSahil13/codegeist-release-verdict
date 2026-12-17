import api, { route } from '@forge/api';
import {
  deriveSearchTerms,
  evaluateHistoricalEntry,
  extractDocumentText,
  normalizeSearchTerms,
  summarizeRisk,
} from './analysis.mjs';

const isIssueKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(value);
const isProjectKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/i.test(value);

function cleanExcerpt(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function readIssue(issueKey) {
  if (!isIssueKey(issueKey)) throw new Error('Enter a valid Jira issue key.');
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,labels,components,fixVersions,issuelinks,duedate,assignee,project`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new Error(`Jira could not read ${issueKey} (HTTP ${response.status}).`);

  const record = await response.json();
  const fields = record.fields || {};
  const projectKey = fields.project?.key || issueKey.split('-')[0];
  const issue = {
    key: record.key,
    projectKey,
    summary: fields.summary || '(No summary)',
    description: extractDocumentText(fields.description),
    status: fields.status?.name || 'Unknown',
    priority: fields.priority?.name || 'None',
    assignee: fields.assignee?.displayName || 'Unassigned',
    labels: fields.labels || [],
    components: (fields.components || []).map((component) => component.name),
    fixVersions: (fields.fixVersions || []).map((version) => version.name),
    linkedIssuesCount: (fields.issuelinks || []).length,
  };
  return { issue, keywords: deriveSearchTerms([issue.summary, issue.description, ...issue.labels, ...issue.components]) };
}

async function findJiraHistory(projectKey, issueKey, keywords, siteUrl) {
  if (!keywords.length) return { query: '', entries: [] };
  const clauses = [`project = "${projectKey}"`];
  if (issueKey) clauses.push(`key != "${issueKey}"`);
  clauses.push(`(${keywords.map((word) => `text ~ "${word}"`).join(' OR ')})`);
  const query = `${clauses.join(' AND ')} ORDER BY updated DESC`;
  const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql: query,
      maxResults: 40,
      fields: ['summary', 'description', 'status', 'labels', 'updated', 'comment'],
    }),
  });
  if (!response.ok) throw new Error(`Jira history search failed (HTTP ${response.status}).`);

  const data = await response.json();
  const entries = (data.issues || []).map((item) => {
    const fields = item.fields || {};
    const commentItems = Array.isArray(fields.comment)
      ? fields.comment
      : fields.comment?.comments || [];
    const comments = commentItems.map((comment) => extractDocumentText(comment.body)).join(' ');
    const text = [
      extractDocumentText(fields.description),
      comments,
      ...(fields.labels || []),
    ].join(' ');
    return {
      id: item.key,
      source: 'JIRA',
      title: `${item.key}: ${fields.summary || 'Untitled issue'}`,
      text,
      status: fields.status?.name || 'Unknown',
      updatedAt: fields.updated || null,
      url: `${siteUrl}/browse/${encodeURIComponent(item.key)}`,
    };
  });
  return { query, entries };
}

async function findConfluenceHistory(keywords, siteUrl) {
  if (!keywords.length) return { entries: [], status: 'ok' };
  const cql = `type = "page" AND (${keywords.slice(0, 5)
    .map((word) => `text ~ "${word}"`).join(' OR ')})`;
  try {
    const response = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=15&excerpt=indexed`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return { entries: [], status: `unavailable (HTTP ${response.status})` };
    const data = await response.json();
    return {
      entries: (data.results || []).map((item) => {
        const content = item.content || {};
        const title = item.title || content.title || 'Untitled page';
        const excerpt = cleanExcerpt(item.excerpt);
        const webui = content._links?.webui || item.url || '';
        const url = webui.startsWith('http')
          ? webui
          : `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`;
        return {
          id: content.id || title,
          source: 'CONFLUENCE',
          title,
          text: excerpt,
          status: 'Confluence page',
          updatedAt: item.lastModified || null,
          url,
        };
      }),
      status: 'ok',
    };
  } catch (error) {
    return { entries: [], status: `unavailable (${error?.message || 'request failed'})` };
  }
}

export async function searchHistoricalRecords({ projectKey, issueKey = '', keywords, siteUrl = '' }) {
  if (!isProjectKey(projectKey)) throw new Error('Enter a valid Jira project key.');
  if (issueKey && !isIssueKey(issueKey)) throw new Error('Enter a valid Jira issue key.');
  const terms = normalizeSearchTerms(keywords);
  const [jiraHistory, confluenceHistory] = await Promise.all([
    findJiraHistory(projectKey.toUpperCase(), issueKey.toUpperCase(), terms, siteUrl),
    findConfluenceHistory(terms, siteUrl),
  ]);
  const findings = [...jiraHistory.entries, ...confluenceHistory.entries]
    .map((entry) => evaluateHistoricalEntry(entry, terms))
    .filter(Boolean)
    .sort((left, right) => right.score - left.score)
    .slice(0, 8);
  return {
    keywords: terms,
    query: jiraHistory.query,
    findings,
    confluenceStatus: confluenceHistory.status,
    riskLevel: summarizeRisk(findings, confluenceHistory.status),
  };
}

async function readMitigation(issueKey) {
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/ghost-of-projects-past-mitigation`,
    { headers: { Accept: 'application/json' } },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Jira could not read the mitigation note (HTTP ${response.status}).`);
  const result = await response.json();
  return result.value || null;
}

export async function saveMitigation(issueKey, input = {}) {
  if (!isIssueKey(issueKey)) throw new Error('Enter a valid Jira issue key.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 500) throw new Error('Mitigation notes must be 500 characters or fewer.');
  const value = {
    acknowledged: Boolean(input.acknowledged),
    note,
    updatedAt: new Date().toISOString(),
  };
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/ghost-of-projects-past-mitigation`,
    {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    },
  );
  if (!response.ok) throw new Error(`Jira could not save the mitigation note (HTTP ${response.status}).`);
  return value;
}

export async function scanIssueHistory(issueKey, siteUrl = '') {
  const { issue, keywords } = await readIssue(issueKey);
  const [history, mitigation] = await Promise.all([
    searchHistoricalRecords({ projectKey: issue.projectKey, issueKey, keywords, siteUrl }),
    readMitigation(issue.key),
  ]);
  const top = history.findings[0];
  const headline = top
    ? `Found ${history.findings.length} relevant historical match(es). Review "${top.title}" before proceeding.`
    : history.riskLevel === 'UNKNOWN'
      ? 'No Jira matches were found, but Confluence history could not be checked.'
      : 'No relevant historical matches were found for this issue.';
  return {
    issue,
    ...history,
    headline,
    actionPrompt: top
      ? 'Confirm the related failure mode is covered by a regression test or documented mitigation.'
      : 'Review the ticket’s tests and release checklist before shipping.',
    mitigation,
  };
}
