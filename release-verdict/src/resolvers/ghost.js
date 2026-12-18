import api, { route } from '@forge/api';
import {
  analyzeMatch,
  isGhostOwnedVerdictPage,
  isHistoricalIssueExcluded,
  isLowRelevanceConfluencePage,
} from './ghost-matching.mjs';
import { enrichGhostFindings } from '../teamwork-graph.mjs';
import { completeExcerpt, countLabel } from '../text.mjs';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'have',
  'will', 'should', 'must', 'need', 'needs', 'when', 'where', 'what', 'which',
  'about', 'after', 'before', 'been', 'being', 'also', 'more', 'most', 'some',
  'such', 'than', 'then', 'them', 'they', 'their', 'there', 'these', 'those',
  'add', 'update', 'create', 'make', 'fix', 'new', 'use', 'using', 'work',
  'task', 'story', 'ticket', 'issue', 'feature', 'page', 'app', 'user', 'users',
]);

/**
 * Recursively extracts plain text from Jira Atlassian Document Format (ADF).
 */
export function extractAdfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.text === 'string') return node.text;
  if (Array.isArray(node.content)) {
    return node.content.map(extractAdfText).filter(Boolean).join(' ');
  }
  return '';
}

/**
 * Strips basic HTML tags from Confluence search excerpts.
 */
function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts meaningful domain keywords from ticket summary, description, labels, and components.
 */
export function extractKeywords(summary, descriptionText, labels = [], components = []) {
  const raw = [summary, descriptionText, ...labels, ...components]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const tokens = raw.match(/[a-z0-9]+/g) || [];
  const counts = new Map();

  for (const token of tokens) {
    if (token.length < 3 || STOP_WORDS.has(token) || /^\d+$/.test(token)) {
      continue;
    }
    counts.set(token, (counts.get(token) || 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word]) => word);
}

/**
 * Loads saved mitigation acknowledgement from the Jira issue property.
 */
async function getMitigation(issueKey) {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}/properties/release-verdict-mitigation`, {
        headers: { Accept: 'application/json' },
      });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.value || null;
  } catch {
    return null;
  }
}

/**
 * Saves developer mitigation acknowledgement onto the Jira issue property.
 */
export async function saveMitigation(issueKey, { acknowledged, note }) {
  const payload = {
    acknowledged: Boolean(acknowledged),
    note: (note || '').trim(),
    updatedAt: new Date().toISOString(),
  };

  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}/properties/release-verdict-mitigation`, {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to save mitigation (${res.status}): ${text}`);
  }

  return payload;
}

/**
 * Searches past Jira issues (and their comments) in the same project for historical risk overlap.
 */
function quoteJql(value) {
  const safeValue = String(value).replace(/[\u0000-\u001f\u007f]/g, ' ');
  return `"${safeValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

async function searchPastJiraIssues(
  projectKey,
  currentIssueKey,
  keywords,
  siteUrl,
  currentFixVersions,
  excludedIssueKeys,
  excludedFixVersionNames,
) {
  if (!projectKey || keywords.length === 0) return { findings: [], status: 'ok' };

  const excludedVersions = [...new Set([
    ...(currentFixVersions || []).map((version) => version.name),
    ...(excludedFixVersionNames || []),
  ].filter((name) => typeof name === 'string' && name.trim()))];
  const versionClause = excludedVersions.length
    ? ` AND (fixVersion is EMPTY OR fixVersion NOT IN (${excludedVersions.map(quoteJql).join(', ')}))`
    : '';
  const jql = `project = "${projectKey}" AND key != "${currentIssueKey}"${versionClause} ORDER BY updated DESC`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jql,
      maxResults: 40,
      fields: ['summary', 'description', 'status', 'resolution', 'labels', 'updated', 'comment', 'issuetype', 'fixVersions'],
    }),
  });

  if (!res.ok) {
    console.error('Jira search failed:', res.status, await res.text());
    return { findings: [], status: `unavailable (HTTP ${res.status})` };
  }

  const data = await res.json();
  const issues = data.issues || [];
  const findings = [];
  const excludedVersionIds = (currentFixVersions || [])
    .map((version) => version.id)
    .filter(Boolean);
  const excludedVersionNames = [
    ...(currentFixVersions || []).map((version) => version.name),
    ...(excludedFixVersionNames || []),
  ].filter(Boolean);

  for (const item of issues) {
    if (isHistoricalIssueExcluded(item, {
      currentIssueKey,
      excludedIssueKeys,
      fixVersionIds: excludedVersionIds,
      fixVersionNames: excludedVersionNames,
    })) continue;

    const f = item.fields || {};
    const summary = f.summary || '';
    const descText = extractAdfText(f.description);
    const commentsText = (f.comment?.comments || [])
      .map((c) => extractAdfText(c.body))
      .join(' ');
    const labelsText = (f.labels || []).join(' ');

    const combined = `${summary}. ${descText} ${commentsText} ${labelsText}`;
    const analysis = analyzeMatch(combined, keywords);

    // Must share at least one domain keyword with the current ticket
    if (analysis.matchedKeywords.length === 0) continue;

    // Require either a risk term OR at least 2 overlapping domain keywords
    if (analysis.matchedRisks.length === 0 && analysis.matchedKeywords.length < 2) continue;

    const severity =
      analysis.matchedRisks.length >= 2 || (analysis.matchedRisks.length >= 1 && analysis.matchedKeywords.length >= 2)
        ? 'HIGH'
        : analysis.matchedRisks.length >= 1
          ? 'MEDIUM'
          : 'LOW';

    findings.push({
      id: item.key,
      graphIssueId: item.id,
      source: 'JIRA',
      title: `${item.key}: ${summary}`,
      status: f.status?.name || 'Unknown',
      severity,
      score: analysis.score,
      matchedKeywords: analysis.matchedKeywords,
      matchedRisks: analysis.matchedRisks,
      snippet: analysis.snippet || summary,
      url: siteUrl ? `${siteUrl}/browse/${item.key}` : `/browse/${item.key}`,
      updatedAt: f.updated || null,
    });
  }

  return {
    findings: findings.sort((a, b) => b.score - a.score).slice(0, 5),
    status: 'ok',
  };
}

/**
 * Searches Confluence pages for historical incidents and postmortems.
 */
async function searchConfluencePages(keywords, siteUrl) {
  if (keywords.length === 0) {
    return { findings: [], status: 'ok' };
  }

  // Build CQL matching any of the top 5 domain keywords in Confluence pages
  const topKeywords = keywords.slice(0, 5).map((k) => k.replace(/[^a-z0-9]/g, '')).filter(Boolean);
  if (topKeywords.length === 0) {
    return { findings: [], status: 'ok' };
  }

  const textClauses = topKeywords.map((k) => `text ~ "${k}"`).join(' OR ');
  const cql = `type = "page" AND (${textClauses})`;

  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=15&excerpt=indexed`, {
        headers: { Accept: 'application/json' },
      });

    if (!res.ok) {
      const errText = await res.text();
      console.warn('Confluence search non-OK:', res.status, errText);
      return { findings: [], status: `unavailable (${res.status})` };
    }

    const data = await res.json();
    const results = data.results || [];

    const findingsById = new Map();

    for (const item of results) {
      const content = item.content || {};
      const title = item.title || content.title || 'Untitled Page';
      if (isGhostOwnedVerdictPage(title)) continue;
      // Blueprint templates ("Template - Meeting notes") are low-relevance noise.
      if (isLowRelevanceConfluencePage(title)) continue;
      const id = content.id || title;
      if (findingsById.has(id)) continue;
      // Confluence truncates excerpts itself, sometimes mid-word; repair that.
      const excerpt = completeExcerpt(stripHtml(item.excerpt || ''));
      const combined = `${title}. ${excerpt}`;
      const analysis = analyzeMatch(combined, keywords);
      // A page that shares no keyword with this ticket is not evidence for it.
      if (analysis.matchedKeywords.length === 0) continue;

      const severity = analysis.matchedRisks.length >= 1
        ? 'HIGH'
        : analysis.matchedKeywords.length >= 2
          ? 'MEDIUM'
          : 'LOW';

      const webui = content._links?.webui || item.url || '';
      const fullUrl = webui.startsWith('http')
        ? webui
        : siteUrl
          ? `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`
          : `/wiki${webui}`;

      findingsById.set(id, {
        id,
        source: 'CONFLUENCE',
        title,
        status: 'Confluence Page',
        severity,
        score: analysis.score,
        matchedKeywords: analysis.matchedKeywords,
        matchedRisks: analysis.matchedRisks,
        snippet: analysis.snippet || excerpt || 'Matching Confluence document found.',
        url: fullUrl,
        updatedAt: item.lastModified || null,
      });
    }

    return {
      findings: [...findingsById.values()].sort((a, b) => b.score - a.score).slice(0, 5),
      status: 'ok',
    };
  } catch (err) {
    console.warn('Confluence search skipped:', err?.message);
    return { findings: [], status: 'unavailable' };
  }
}

/**
 * Looks up the assignee and reporter of related Jira work items as the viewer.
 * Teamwork Graph does not always return the assignee, so this fills the gap
 * from Jira REST. Failures return an empty map; the caller keeps what it has.
 */
async function lookupIssueAssignees(keys) {
  const valid = [...new Set(keys)].filter((key) => /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(key));
  if (!valid.length) return new Map();
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql: `key in (${valid.map(quoteJql).join(', ')})`,
        maxResults: Math.min(valid.length, 50),
        fields: ['assignee', 'reporter'],
      }),
    });
    if (!res.ok) return new Map();
    const data = await res.json();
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

/**
 * Main Ghost of Projects Past scanner for a single Jira issue.
 */
export async function scanGhostHistory(issueKey, siteUrl, {
  excludedIssueKeys = [],
  excludedFixVersionNames = [],
  cloudId = '',
} = {}) {
  const fields =
    'summary,description,status,priority,labels,components,fixVersions,issuelinks,duedate,assignee,project';

  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fields}`, {
      headers: { Accept: 'application/json' },
    });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Jira API error (${response.status}): ${text}`);
  }

  const data = await response.json();
  const f = data.fields || {};
  const projectKey = f.project?.key || issueKey.split('-')[0];
  const summary = f.summary || '(No summary)';
  const descriptionText = extractAdfText(f.description);
  const labels = f.labels || [];
  const components = (f.components || []).map((c) => c.name);

  const keywords = extractKeywords(summary, descriptionText, labels, components);

  const [jiraRes, confluenceRes, mitigation] = await Promise.all([
    searchPastJiraIssues(
      projectKey,
      issueKey,
      keywords,
      siteUrl,
      f.fixVersions || [],
      excludedIssueKeys,
      excludedFixVersionNames,
    ),
    searchConfluencePages(keywords, siteUrl),
    getMitigation(issueKey),
  ]);

  const graphEnrichment = await enrichGhostFindings({
    jiraFindings: jiraRes.findings,
    confluenceFindings: confluenceRes.findings,
    cloudId,
    siteUrl,
    excludedIssueKeys,
    currentIssueKey: issueKey,
    lookupAssignees: lookupIssueAssignees,
  });
  const allFindings = [...graphEnrichment.confluenceFindings, ...graphEnrichment.jiraFindings].sort(
    (a, b) => b.score - a.score
  );

  const highCount = allFindings.filter((x) => x.severity === 'HIGH').length;
  const mediumCount = allFindings.filter((x) => x.severity === 'MEDIUM').length;

  let riskLevel = jiraRes.status === 'ok' && confluenceRes.status === 'ok' ? 'LOW' : 'UNKNOWN';
  if (highCount > 0) riskLevel = 'HIGH';
  else if (mediumCount > 0) riskLevel = 'MEDIUM';
  else if (graphEnrichment.status.status !== 'ready') riskLevel = 'UNKNOWN';

  let headline = riskLevel === 'UNKNOWN'
    ? 'Historical evidence is incomplete; no findings is not a low-risk result.'
    : 'No concerning past incidents found for this ticket.';
  if (allFindings.length > 0) {
    const top = allFindings[0];
    const riskSummary =
      top.matchedRisks.length > 0
        ? ` (${top.matchedRisks.slice(0, 3).join(', ')})`
        : '';
    headline = `Found ${countLabel(allFindings.length, 'historical match', 'historical matches')} to review. Top warning from "${top.title}"${riskSummary}: "${top.snippet}" — Has this been addressed?`;
  }

  return {
    issue: {
      key: data.key,
      projectKey,
      summary,
      status: f.status?.name || 'Unknown',
      priority: f.priority?.name || 'None',
      assignee: f.assignee?.displayName || 'Unassigned',
      dueDate: f.duedate || null,
      labels,
      fixVersions: (f.fixVersions || []).map((v) => v.name),
      linkedIssuesCount: (f.issuelinks || []).length,
    },
    keywords,
    riskLevel,
    headline,
    findings: allFindings,
    // One number used by every surface (panel heading, headline, dashboard).
    findingsCount: allFindings.length,
    jiraStatus: jiraRes.status,
    confluenceStatus: confluenceRes.status,
    teamworkGraph: graphEnrichment.status,
    mitigation,
  };
}
