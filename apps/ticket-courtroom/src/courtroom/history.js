import api, { route } from '@forge/api';
import { isCourtroomDecision } from './logic.mjs';

const stopWords = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'have',
  'will', 'should', 'must', 'need', 'when', 'where', 'what', 'which', 'about',
  'after', 'before', 'been', 'also', 'more', 'some', 'such', 'than', 'then',
  'them', 'they', 'their', 'there', 'these', 'those', 'add', 'update', 'create',
  'make', 'fix', 'new', 'use', 'using', 'work', 'task', 'story', 'ticket',
  'issue', 'feature', 'page', 'app', 'user', 'users',
]);

const riskTerms = [
  'rollback', 'revert', 'incident', 'postmortem', 'outage', 'double', 'charge',
  'duplicate', 'regression', 'hotfix', 'broken', 'failure', 'failed', 'crash',
  'security', 'leak', 'timeout', 'corrupt', 'verdict', 'delay', 'delayed',
  'blocked', 'bug', 'defect', 'sev1', 'sev2', 'p0', 'p1',
];

function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.text === 'string') return node.text;
  if (Array.isArray(node.content)) return node.content.map(adfText).filter(Boolean).join(' ');
  return '';
}

function getReleaseKeywords(graph) {
  const words = graph.nodes
    .filter((issue) => issue.inRelease)
    .flatMap((issue) => [issue.summary, ...issue.groups])
    .join(' ')
    .toLowerCase()
    .match(/[a-z0-9]+/g) || [];
  const counts = new Map();
  for (const word of words) {
    if (word.length < 3 || stopWords.has(word) || /^\d+$/.test(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 8)
    .map(([word]) => word);
}

function inspectText(text, keywords) {
  const lower = text.toLowerCase();
  const matchedKeywords = keywords.filter((keyword) => lower.includes(keyword));
  const matchedRisks = riskTerms.filter((term) => lower.includes(term));
  return {
    matchedKeywords,
    matchedRisks,
    score: matchedKeywords.length * 2 + matchedRisks.length * 3,
  };
}

function snippet(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 220 ? `${clean.slice(0, 217)}...` : clean;
}

function severityFor(match) {
  if (match.matchedRisks.length >= 2
    || (match.matchedRisks.length > 0 && match.matchedKeywords.length >= 2)) return 'HIGH';
  if (match.matchedRisks.length) return 'MEDIUM';
  return 'LOW';
}

export async function collectHistoricalRisks(graph, siteUrl) {
  const keywords = getReleaseKeywords(graph);
  if (!keywords.length) {
    return {
      keywords,
      jiraQuery: '',
      jiraFindings: [],
      confluenceFindings: [],
      confluenceStatus: 'ok',
    };
  }

  const jiraQuery = `project = "${graph.projectKey}" AND (${keywords.map((word) => `text ~ "${word}"`).join(' OR ')}) ORDER BY updated DESC`;
  const jiraResponse = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql: jiraQuery,
      maxResults: 50,
      fields: ['summary', 'description', 'status', 'labels', 'updated', 'comment'],
    }),
  });
  if (!jiraResponse.ok) {
    throw new Error(`Jira historical search failed (HTTP ${jiraResponse.status}).`);
  }

  const currentKeys = new Set(graph.nodes.filter((issue) => issue.inRelease).map((issue) => issue.key));
  const jiraData = await jiraResponse.json();
  const jiraFindings = (jiraData.issues || [])
    .filter((issue) => !currentKeys.has(issue.key))
    .map((issue) => {
      const fields = issue.fields || {};
      const comments = (fields.comment?.comments || []).map((comment) => adfText(comment.body)).join(' ');
      const body = [
        fields.summary || '',
        adfText(fields.description),
        comments,
        ...(fields.labels || []),
      ].join(' ');
      const match = inspectText(body, keywords);
      return {
        id: issue.key,
        source: 'JIRA',
        title: `${issue.key}: ${fields.summary || 'Untitled issue'}`,
        severity: severityFor(match),
        score: match.score,
        snippet: snippet(body),
        matchedKeywords: match.matchedKeywords,
        matchedRisks: match.matchedRisks,
        url: `${siteUrl}/browse/${encodeURIComponent(issue.key)}`,
      };
    })
    .filter((finding) => finding.matchedKeywords.length
      && (finding.matchedRisks.length || finding.matchedKeywords.length >= 2))
    .sort((left, right) => right.score - left.score)
    .slice(0, 5);

  const cql = `type = "page" AND (${keywords.slice(0, 5).map((word) => `text ~ "${word}"`).join(' OR ')})`;
  let confluenceFindings = [];
  let confluenceStatus = 'ok';
  try {
    const response = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=10&excerpt=indexed`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) {
      confluenceStatus = `unavailable (HTTP ${response.status})`;
    } else {
      const data = await response.json();
      confluenceFindings = (data.results || []).filter((item) => !isCourtroomDecision(item.title || item.content?.title)).map((item) => {
        const content = item.content || {};
        const title = item.title || content.title || 'Untitled page';
        const excerpt = (item.excerpt || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const match = inspectText(`${title} ${excerpt}`, keywords);
        const webui = content._links?.webui || item.url || '';
        const url = webui.startsWith('http')
          ? webui
          : `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`;
        const priorVerdict = /release verdict|verdict:/i.test(title);
        return {
          id: content.id || title,
          source: priorVerdict ? 'VERDICT' : 'CONFLUENCE',
          title,
          severity: priorVerdict || match.matchedRisks.length ? 'HIGH'
            : match.matchedKeywords.length >= 2 ? 'MEDIUM' : 'LOW',
          score: match.score + (priorVerdict ? 10 : 0),
          snippet: snippet(excerpt || title),
          matchedKeywords: match.matchedKeywords,
          matchedRisks: match.matchedRisks,
          url,
        };
      }).filter((finding) => finding.matchedKeywords.length)
        .sort((left, right) => right.score - left.score)
        .slice(0, 5);
    }
  } catch (error) {
    confluenceStatus = `unavailable (${error?.message || 'request failed'})`;
  }

  return { keywords, jiraQuery, jiraFindings, confluenceFindings, confluenceStatus };
}
