import api, { route } from '@forge/api';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'have',
  'will', 'should', 'must', 'need', 'needs', 'when', 'where', 'what', 'which',
  'about', 'after', 'before', 'been', 'being', 'also', 'more', 'most', 'some',
  'such', 'than', 'then', 'them', 'they', 'their', 'there', 'these', 'those',
  'add', 'update', 'create', 'make', 'fix', 'new', 'use', 'using', 'work',
  'task', 'story', 'ticket', 'issue', 'feature', 'page', 'app', 'user', 'users',
]);

const RISK_TERMS = [
  'rollback', 'rolled back', 'revert', 'reverted', 'incident', 'postmortem',
  'post-mortem', 'outage', 'double', 'charge', 'charged', 'duplicate',
  'regression', 'hotfix', 'broken', 'failure', 'failed', 'crash', 'crashed',
  'security', 'leak', 'timeout', 'corrupt', 'verdict', 'delay', 'delayed',
  'blocked', 'bug', 'defect', 'sev1', 'sev2', 'p0', 'p1',
];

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
 * Finds matched keywords and risk signals inside candidate text, plus a readable snippet.
 */
function analyzeMatch(candidateText, keywords) {
  const lower = (candidateText || '').toLowerCase();
  const matchedKeywords = keywords.filter((kw) => lower.includes(kw));
  const matchedRisks = RISK_TERMS.filter((term) => lower.includes(term));

  // Score: domain overlap + risk signal boost
  const score = matchedKeywords.length * 2 + matchedRisks.length * 3;

  // Pick the most informative sentence for the snippet
  const sentences = (candidateText || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);

  let bestSnippet = sentences[0] || (candidateText || '').slice(0, 180);
  let bestSentenceScore = -1;

  for (const sentence of sentences) {
    const sLower = sentence.toLowerCase();
    const sScore =
      matchedRisks.filter((r) => sLower.includes(r)).length * 3 +
      matchedKeywords.filter((k) => sLower.includes(k)).length * 2;
    if (sScore > bestSentenceScore) {
      bestSentenceScore = sScore;
      bestSnippet = sentence;
    }
  }

  if (bestSnippet.length > 220) {
    bestSnippet = `${bestSnippet.slice(0, 217)}...`;
  }

  return { matchedKeywords, matchedRisks, score, snippet: bestSnippet };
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
async function searchPastJiraIssues(projectKey, currentIssueKey, keywords, siteUrl) {
  if (!projectKey || keywords.length === 0) return [];

  const jql = `project = "${projectKey}" AND key != "${currentIssueKey}" ORDER BY updated DESC`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jql,
      maxResults: 40,
      fields: ['summary', 'description', 'status', 'resolution', 'labels', 'updated', 'comment', 'issuetype'],
    }),
  });

  if (!res.ok) {
    console.error('Jira search failed:', res.status, await res.text());
    return [];
  }

  const data = await res.json();
  const issues = data.issues || [];
  const findings = [];

  for (const item of issues) {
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

  return findings.sort((a, b) => b.score - a.score).slice(0, 5);
}

/**
 * Searches Confluence pages (incident reports, postmortems, and prior Release Verdict pages).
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
    const findings = [];

    for (const item of results) {
      const content = item.content || {};
      const title = item.title || content.title || 'Untitled Page';
      const excerpt = stripHtml(item.excerpt || '');
      const combined = `${title}. ${excerpt}`;
      const analysis = analyzeMatch(combined, keywords);

      const isPriorVerdict =
        title.toLowerCase().includes('release verdict') ||
        title.toLowerCase().includes('verdict:');

      const severity = isPriorVerdict
        ? 'HIGH'
        : analysis.matchedRisks.length >= 1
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

      findings.push({
        id: content.id || title,
        source: isPriorVerdict ? 'VERDICT' : 'CONFLUENCE',
        title,
        status: isPriorVerdict ? 'Saved Verdict' : 'Confluence Page',
        severity,
        score: analysis.score + (isPriorVerdict ? 10 : 0),
        matchedKeywords: analysis.matchedKeywords,
        matchedRisks: analysis.matchedRisks,
        snippet: analysis.snippet || excerpt || 'Matching Confluence document found.',
        url: fullUrl,
        updatedAt: item.lastModified || null,
      });
    }

    return {
      findings: findings.sort((a, b) => b.score - a.score).slice(0, 5),
      status: 'ok',
    };
  } catch (err) {
    console.warn('Confluence search skipped:', err?.message);
    return { findings: [], status: 'unavailable' };
  }
}

/**
 * Main Ghost of Projects Past scanner for a single Jira issue.
 */
export async function scanGhostHistory(issueKey, siteUrl) {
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

  const [jiraFindings, confluenceRes, mitigation] = await Promise.all([
    searchPastJiraIssues(projectKey, issueKey, keywords, siteUrl),
    searchConfluencePages(keywords, siteUrl),
    getMitigation(issueKey),
  ]);

  const allFindings = [...confluenceRes.findings, ...jiraFindings].sort(
    (a, b) => b.score - a.score
  );

  const highCount = allFindings.filter((x) => x.severity === 'HIGH').length;
  const mediumCount = allFindings.filter((x) => x.severity === 'MEDIUM').length;

  let riskLevel = 'LOW';
  if (highCount > 0) riskLevel = 'HIGH';
  else if (mediumCount > 0) riskLevel = 'MEDIUM';

  let headline = 'No concerning past incidents found for this ticket.';
  if (allFindings.length > 0) {
    const top = allFindings[0];
    const riskSummary =
      top.matchedRisks.length > 0
        ? ` (${top.matchedRisks.slice(0, 3).join(', ')})`
        : '';
    headline = `Found ${allFindings.length} historical match${allFindings.length > 1 ? 'es' : ''}. Top warning from "${top.title}"${riskSummary}: "${top.snippet}" — Has this been addressed?`;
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
    confluenceStatus: confluenceRes.status,
    mitigation,
  };
}
