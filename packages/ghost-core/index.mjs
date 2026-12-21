import {
  analyzeMatch,
  evaluateHistoricalEntry,
  extractAdfText,
  extractKeywords,
  isGhostOwnedVerdictPage,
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
  const severityRank = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  return (severityRank[right.severity] || 0) - (severityRank[left.severity] || 0)
    || right.score - left.score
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

function isCompletedJiraRecord(fields) {
  const category = String(fields?.status?.statusCategory?.key || '').trim().toLowerCase();
  if (category && category !== 'undefined') return category === 'done';
  const legacyStatus = String(fields?.status?.name || '').trim();
  if (legacyStatus) return /^(done|closed|resolved|completed)$/i.test(legacyStatus);
  return Boolean(fields?.resolution?.id || fields?.resolution?.name);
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
  const currentJiraWork = [];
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
    const analysis = evaluateHistoricalEntry({ source: 'JIRA', title: summary, text: [description, comments, labels].join(' ') }, keywords);
    // Historical risk is not generic issue similarity: a Jira candidate needs
    // corroborating terms and evidence of a prior problem.
    if (!analysis || analysis.severity === 'LOW' || analysis.matchedKeywords.length < 2) continue;
    if (!isCompletedJiraRecord(fields)) {
      if (isIssueKey(item.key) && currentJiraWork.length < 5) currentJiraWork.push({
        key: item.key,
        title: summary || item.key,
        status: fields.status?.name || '',
        scope: 'active',
        relation: 'Matching current work',
        url: (siteUrl || '') + '/browse/' + encodeURIComponent(item.key),
      });
      continue;
    }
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
      severity: analysis.severity,
      score: analysis.score,
      matchedKeywords: analysis.matchedKeywords,
      matchedRisks: analysis.matchedRisks,
      snippet: analysis.snippet || summary,
      fullSnippet: analysis.fullSnippet,
      url: siteUrl ? `${siteUrl}/browse/${item.key}` : `/browse/${item.key}`,
      updatedAt: fields.updated || null,
    });
  }
  return { findings: findings.sort(findingOrder).slice(0, 5), currentJiraWork, status: 'ok', query: jql };
}

async function searchConfluencePages(keywords, siteUrl, forgeClient, upstream = []) {
  const { api, route } = requireForgeClient(forgeClient);
  const topKeywords = keywords.slice(0, 5);
  const incidentTerms = [...new Set([
    ...upstream.flatMap((item) => item.keywords.slice(0, 4)), ...keywords,
  ])].slice(0, 12);
  if (!incidentTerms.length) return { findings: [], status: 'ok' };
  const termsQuery = (terms) => terms.map((keyword) => `text ~ "${keyword}"`).join(' OR ');
  const read = async (cql) => {
    try {
      const response = await api.asUser().requestConfluence(
        route`/wiki/rest/api/search?cql=${cql}&limit=15&excerpt=indexed`,
        { headers: { Accept: 'application/json' } },
      );
      if (!response.ok) return { rows: [], status: `unavailable (${response.status})` };
      return { rows: (await response.json()).results || [], status: 'ok' };
    } catch {
      return { rows: [], status: 'unavailable (request failed)' };
    }
  };
  const broad = topKeywords.length
    ? read(`type = "page" AND (${termsQuery(topKeywords)})`)
    : Promise.resolve({ rows: [], status: 'ok' });
  // A generic text search can fill all result slots with plans and reference pages.
  const incident = read('type = "page" AND (title ~ "incident" OR title ~ "postmortem" OR title ~ "outage" OR title ~ "rollback")'
    + ` AND (${termsQuery(incidentTerms)})`);
  const searches = await Promise.all([broad, incident]);
  const status = searches.find((result) => result.status !== 'ok')?.status || 'ok';
  const findings = new Map();
  let expanded = 0;
  // Score incident candidates first, so generic hits don't consume the body-read budget.
  for (const item of [...searches[1].rows, ...searches[0].rows]) {
    const content = item.content || {};
    const title = item.title || content.title || 'Untitled Page';
    // Release Verdict pages are generated from this app's own current-risk
    // snapshot. They are useful saved records, not independent historical
    // evidence, so including them would make a verdict reinforce itself.
    if (isLowRelevanceConfluencePage(title) || isGhostOwnedVerdictPage(title)) continue;
    const id = content.id || title;
    if (findings.has(id)) continue;
    const excerpt = completeExcerpt(stripHtml(item.excerpt || ''));
    const entry = { source: 'CONFLUENCE', title, text: excerpt };
    let direct = evaluateHistoricalEntry(entry, keywords);
    if (direct?.severity === 'MEDIUM' && expanded < 2
      && /^\d+$/.test(String(content.id)) && /\b(?:incident|postmortem|outage|rollback)\b/i.test(title)) {
      expanded++;
      try {
        const body = await api.asUser().requestConfluence(
          route`/wiki/api/v2/pages/${content.id}?body-format=storage`,
          { headers: { Accept: 'application/json' } },
        );
        if (body.ok) {
          const html = (await body.json()).body?.storage?.value || '';
          if (html) {
            entry.text = stripHtml(html).slice(0, 12000);
            direct = evaluateHistoricalEntry(entry, keywords);
          }
        }
      } catch {
        // The visible search excerpt remains valid if the richer page read fails.
      }
    }
    const inherited = direct?.severity === 'HIGH' ? null : upstream.map(({ key, keywords: terms }) => {
      const match = evaluateHistoricalEntry(entry, terms);
      return match?.severity === 'HIGH' ? { key, match } : null;
    }).filter(Boolean).sort((left, right) => right.match.score - left.match.score)[0];
    const analysis = inherited?.match || direct;
    if (!analysis) continue;
    const context = inherited ? `Via upstream blocker ${inherited.key}: ` : '';
    // A source body can explain why it matched even when the title has more risk terms.
    const bodyEvidence = entry.text !== excerpt
      ? analyzeMatch(entry.text, inherited?.match.matchedKeywords || keywords) : null;
    const detail = bodyEvidence?.matchedKeywords.length && bodyEvidence.matchedRisks.length
      ? bodyEvidence : analysis;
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
      severity: analysis.severity,
      score: analysis.score,
      matchedKeywords: analysis.matchedKeywords,
      matchedRisks: analysis.matchedRisks,
      snippet: context + (detail.snippet || excerpt || 'Matching Confluence document found.'),
      fullSnippet: context + (detail.fullSnippet || excerpt),
      url,
      updatedAt: item.lastModified || null,
    });
  }
  return { findings: [...findings.values()].sort(findingOrder).slice(0, 5), status };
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
    upstream = [],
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
    searchConfluencePages(terms, siteUrl, client, upstream),
  ]);
  const findings = [...jiraHistory.findings, ...confluenceHistory.findings]
    .sort(findingOrder)
    .slice(0, 10);
  return {
    keywords: terms,
    query: jiraHistory.query,
    currentJiraWork: jiraHistory.currentJiraWork || [],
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
  // Use only currently visible immediate blockers, not generic "relates to" links.
  const upstream = (fields.issuelinks || []).flatMap(({ type, inwardIssue }) => {
    if (type?.inward?.trim().toLowerCase() !== 'is blocked by' || !isIssueKey(inwardIssue?.key)
      || inwardIssue.fields?.status?.statusCategory?.key === 'done') return [];
    const words = extractKeywords(inwardIssue.fields?.summary, '');
    return words.length >= 2 ? [{ key: inwardIssue.key, keywords: words }] : [];
  }).slice(0, 3);
  const currentReleaseLinks = (fields.issuelinks || []).flatMap(({ inwardIssue, outwardIssue, type }) =>
    [[inwardIssue, type?.inward], [outwardIssue, type?.outward]].flatMap(([linked, relation]) =>
      isIssueKey(linked?.key) ? [{
        key: linked.key,
        title: linked.fields?.summary || linked.key,
        relation: relation || 'Linked work',
        scope: 'linked',
        status: linked.fields?.status?.name || '',
        url: (siteUrl || '') + '/browse/' + encodeURIComponent(linked.key),
      }] : []));
  const [history, mitigation] = await Promise.all([
    searchHistoricalRecords({
      projectKey,
      issueKey,
      keywords,
      siteUrl,
      currentFixVersions: fields.fixVersions || [],
      upstream,
      excludedIssueKeys: [...excludedIssueKeys, ...currentReleaseLinks.map((item) => item.key)],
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
    currentReleaseLinks: [...currentReleaseLinks, ...history.currentJiraWork],
    findingsCount: allFindings.length,
    jiraStatus: history.jiraStatus,
    confluenceStatus: history.confluenceStatus,
    mitigation,
  };
}
