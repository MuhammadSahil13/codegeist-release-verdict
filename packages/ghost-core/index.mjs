import {
  analyzeMatch,
  extractAdfText,
  extractKeywords,
  isHistoricalIssueExcluded,
  isLowRelevanceConfluencePage,
  normalizeSearchTerms,
  summarizeRisk,
} from './analysis.mjs';
import { completeExcerpt, countLabel } from './text.mjs';

const isIssueKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(value);

function requireForgeClient(client) {
  if (!client?.api || typeof client.api.asUser !== 'function' || typeof client.route !== 'function') {
    throw new Error('A Forge API client and route helper are required.');
  }
  return client;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function quoteJql(value) {
  const safeValue = String(value).replace(/[\u0000-\u001f\u007f]/g, ' ');
  return `"${safeValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function findingOrder(left, right) {
  return right.score - left.score
    || left.source.localeCompare(right.source)
    || String(left.id).localeCompare(String(right.id));
}

async function readIssueRecord(issueKey, forgeClient) {
  const { api, route } = requireForgeClient(forgeClient);
  if (!isIssueKey(issueKey)) throw new Error('Enter a valid Jira issue key.');
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,labels,components,fixVersions,issuelinks,duedate,assignee,project`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`Jira could not read ${issueKey} (HTTP ${response.status}).`);
  }
  return response.json();
}

export async function readIssue(issueKey, forgeClient) {
  const record = await readIssueRecord(issueKey, forgeClient);
  const fields = record.fields || {};
  const projectKey = fields.project?.key || issueKey.split('-')[0];
  const description = extractAdfText(fields.description);
  const labels = fields.labels || [];
  const components = (fields.components || []).map((component) => component.name);
  const issue = {
    key: record.key,
    projectKey,
    summary: fields.summary || '(No summary)',
    description,
    status: fields.status?.name || 'Unknown',
    priority: fields.priority?.name || 'None',
    assignee: fields.assignee?.displayName || 'Unassigned',
    dueDate: fields.duedate || null,
    labels,
    components,
    fixVersions: (fields.fixVersions || []).map((version) => version.name),
    linkedIssuesCount: (fields.issuelinks || []).length,
  };
  return {
    issue,
    keywords: extractKeywords(issue.summary, description, labels, components),
    fixVersions: fields.fixVersions || [],
  };
}

async function searchPastJiraIssues({
  api,
  route,
  projectKey,
  currentIssueKey,
  keywords,
  siteUrl,
  currentFixVersions = [],
  excludedIssueKeys = [],
  excludedFixVersionNames = [],
}, forgeClient) {
  requireForgeClient(forgeClient || { api, route });
  if (!projectKey || !keywords.length) return { findings: [], status: 'ok', query: '' };
  const excludedVersions = [...new Set([
    ...currentFixVersions.map((version) => version.name),
    ...excludedFixVersionNames,
  ].filter((name) => typeof name === 'string' && name.trim()))];
  const versionClause = excludedVersions.length
    ? ` AND (fixVersion is EMPTY OR fixVersion NOT IN (${excludedVersions.map(quoteJql).join(', ')}))`
    : '';
  const issueClause = currentIssueKey ? ` AND key != "${currentIssueKey}"` : '';
  const safeTerms = keywords.slice(0, 6).map((term) => term.replace(/[^a-z0-9_-]/gi, '')).filter((t) => t.length >= 2);
  const textClause = safeTerms.length
    ? ` AND (${safeTerms.map((term) => `text ~ ${quoteJql(term)}`).join(' OR ')})`
    : '';
  const jql = `project = "${projectKey}"${issueClause}${versionClause}${textClause} ORDER BY updated DESC`;
  const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql,
      maxResults: 40,
      fields: ['summary', 'description', 'status', 'resolution', 'labels', 'updated', 'comment', 'issuetype', 'fixVersions', 'assignee', 'reporter'],
    }),
  });
  if (!response.ok) {
    return { findings: [], status: `unavailable (HTTP ${response.status})`, query: jql };
  }

  const data = await response.json();
  const findings = [];
  const fixVersionIds = currentFixVersions.map((version) => version.id).filter(Boolean);
  const fixVersionNames = [
    ...currentFixVersions.map((version) => version.name),
    ...excludedFixVersionNames,
  ].filter(Boolean);
  for (const item of data.issues || []) {
    if (isHistoricalIssueExcluded(item, {
      currentIssueKey,
      excludedIssueKeys,
      fixVersionIds,
      fixVersionNames,
    })) continue;

    const fields = item.fields || {};
    const summary = fields.summary || '';
    const description = extractAdfText(fields.description);
    const comments = (fields.comment?.comments || [])
      .map((comment) => extractAdfText(comment.body))
      .join(' ');
    const labels = (fields.labels || []).join(' ');
    const analysis = analyzeMatch(`${summary}. ${description} ${comments} ${labels}`, keywords);
    if (!analysis.matchedKeywords.length) continue;
    if (!analysis.matchedRisks.length && analysis.matchedKeywords.length < 2) continue;

    const severity = analysis.matchedRisks.length >= 2
      || (analysis.matchedRisks.length >= 1 && analysis.matchedKeywords.length >= 2)
      ? 'HIGH'
      : analysis.matchedRisks.length ? 'MEDIUM' : 'LOW';
    const contactName = fields.assignee?.displayName || fields.reporter?.displayName || '';
    const contactRole = fields.assignee?.displayName ? 'Assignee' : fields.reporter?.displayName ? 'Reporter' : '';
    findings.push({
      id: item.key,
      graphIssueId: item.id,
      source: 'JIRA',
      title: `${item.key}: ${summary}`,
      status: fields.status?.name || 'Unknown',
      contactName,
      contactRole,
      severity,
      score: analysis.score,
      matchedKeywords: analysis.matchedKeywords,
      matchedRisks: analysis.matchedRisks,
      snippet: analysis.snippet || summary,
      fullSnippet: analysis.fullSnippet,
      url: siteUrl ? `${siteUrl}/browse/${item.key}` : `/browse/${item.key}`,
      updatedAt: fields.updated || null,
    });
  }
  return { findings: findings.sort(findingOrder).slice(0, 5), status: 'ok', query: jql };
}

async function searchConfluencePages(keywords, siteUrl, forgeClient) {
  const { api, route } = requireForgeClient(forgeClient);
  if (!keywords.length) return { findings: [], status: 'ok' };
  const topKeywords = keywords.slice(0, 5)
    .map((keyword) => keyword.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  if (!topKeywords.length) return { findings: [], status: 'ok' };

  const cql = `type = "page" AND (${topKeywords.map((keyword) => `text ~ "${keyword}"`).join(' OR ')})`;
  try {
    const response = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=15&excerpt=indexed`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) return { findings: [], status: `unavailable (${response.status})` };
    const data = await response.json();
    const findings = new Map();
    for (const item of data.results || []) {
      const content = item.content || {};
      const title = item.title || content.title || 'Untitled Page';
      if (isLowRelevanceConfluencePage(title)) continue;
      const id = content.id || title;
      if (findings.has(id)) continue;
      const excerpt = completeExcerpt(stripHtml(item.excerpt || ''));
      const analysis = analyzeMatch(`${title}. ${excerpt}`, keywords);
      if (!analysis.matchedKeywords.length) continue;
      if (!analysis.matchedRisks.length && analysis.matchedKeywords.length < 2) continue;
      const severity = analysis.matchedRisks.length
        ? 'HIGH'
        : 'MEDIUM';
      const webui = content._links?.webui || item.url || '';
      const url = webui.startsWith('http')
        ? webui
        : siteUrl
          ? `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`
          : `/wiki${webui}`;
      findings.set(id, {
        id,
        source: 'CONFLUENCE',
        title,
        status: 'Confluence Page',
        severity,
        score: analysis.score,
        matchedKeywords: analysis.matchedKeywords,
        matchedRisks: analysis.matchedRisks,
        snippet: analysis.snippet || excerpt || 'Matching Confluence document found.',
        fullSnippet: analysis.fullSnippet || excerpt,
        url,
        updatedAt: item.lastModified || null,
      });
    }
    return { findings: [...findings.values()].sort(findingOrder).slice(0, 5), status: 'ok' };
  } catch (error) {
    return { findings: [], status: `unavailable (${error?.message || 'request failed'})` };
  }
}

export async function searchHistoricalRecords(input, forgeClient) {
  const {
    projectKey,
    issueKey = '',
    keywords,
    siteUrl = '',
    currentFixVersions = [],
    excludedIssueKeys = [],
    excludedFixVersionNames = [],
  } = input;
  const client = requireForgeClient(forgeClient);
  if (typeof projectKey !== 'string' || !/^[A-Z][A-Z0-9_]*$/i.test(projectKey)) {
    throw new Error('Enter a valid Jira project key.');
  }
  if (issueKey && !isIssueKey(issueKey)) throw new Error('Enter a valid Jira issue key.');
  const terms = normalizeSearchTerms(keywords);
  const [jiraHistory, confluenceHistory] = await Promise.all([
    searchPastJiraIssues({
      ...client,
      projectKey: projectKey.toUpperCase(),
      currentIssueKey: issueKey.toUpperCase(),
      keywords: terms,
      siteUrl,
      currentFixVersions,
      excludedIssueKeys,
      excludedFixVersionNames,
    }),
    searchConfluencePages(terms, siteUrl, client),
  ]);
  const findings = [...jiraHistory.findings, ...confluenceHistory.findings]
    .sort(findingOrder)
    .slice(0, 10);
  return {
    keywords: terms,
    query: jiraHistory.query,
    findings,
    jiraStatus: jiraHistory.status,
    confluenceStatus: confluenceHistory.status,
    riskLevel: summarizeRisk(findings, jiraHistory.status, confluenceHistory.status),
  };
}

async function readMitigation(issueKey, forgeClient) {
  const { api, route } = requireForgeClient(forgeClient);
  for (const propertyKey of [
    'release-verdict-mitigation',
    'ghost-of-projects-past-mitigation',
  ]) {
    try {
      const response = await api.asUser().requestJira(
        route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`,
        { headers: { Accept: 'application/json' } },
      );
      if (response.status === 404) continue;
      if (!response.ok) return null;
      const data = await response.json();
      return data?.value || null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveMitigation(issueKey, input = {}, forgeClient) {
  const { api, route } = requireForgeClient(forgeClient);
  if (!isIssueKey(issueKey)) throw new Error('Enter a valid Jira issue key.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 500) throw new Error('Mitigation notes must be 500 characters or fewer.');
  const value = {
    acknowledged: Boolean(input.acknowledged),
    ignored: Boolean(input.ignored),
    note,
    updatedAt: new Date().toISOString(),
  };
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/release-verdict-mitigation`,
    {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    },
  );
  if (!response.ok) throw new Error(`Jira could not save the mitigation note (HTTP ${response.status}).`);
  return value;
}

export async function scanGhostHistory(issueKey, siteUrl = '', options = {}) {
  const {
    excludedIssueKeys = [],
    excludedFixVersionNames = [],
    issueData,
  } = options;
  const forgeClient = requireForgeClient(options);
  const record = issueData || await readIssueRecord(issueKey, forgeClient);
  const fields = record.fields || {};
  const projectKey = fields.project?.key || issueKey.split('-')[0];
  const summary = fields.summary || '(No summary)';
  const description = extractAdfText(fields.description);
  const labels = fields.labels || [];
  const components = (fields.components || []).map((component) => component.name);
  const keywords = extractKeywords(summary, description, labels, components);
  const [history, mitigation] = await Promise.all([
    searchHistoricalRecords({
      projectKey,
      issueKey,
      keywords,
      siteUrl,
      currentFixVersions: fields.fixVersions || [],
      excludedIssueKeys,
      excludedFixVersionNames,
    }, forgeClient),
    readMitigation(issueKey, forgeClient),
  ]);
  const allFindings = history.findings;
  const headline = allFindings.length
    ? `${countLabel(allFindings.length, 'related past issue or doc', 'related past issues or docs')} found — review below before shipping.`
    : history.riskLevel === 'UNKNOWN'
      ? 'Past Risk Check is incomplete; retry to verify all sources.'
      : 'No past incident risks found for this ticket.';
  return {
    issue: {
      key: record.key,
      projectKey,
      summary,
      status: fields.status?.name || 'Unknown',
      priority: fields.priority?.name || 'None',
      assignee: fields.assignee?.displayName || 'Unassigned',
      dueDate: fields.duedate || null,
      labels,
      fixVersions: (fields.fixVersions || []).map((version) => version.name),
      linkedIssuesCount: (fields.issuelinks || []).length,
    },
    keywords,
    riskLevel: history.riskLevel,
    headline,
    findings: allFindings,
    findingsCount: allFindings.length,
    jiraStatus: history.jiraStatus,
    confluenceStatus: history.confluenceStatus,
    mitigation,
  };
}
