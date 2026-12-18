import api, { route } from '@forge/api';
import { extractAdfText } from '../resolvers/ghost-matching.mjs';
import { completeExcerpt } from '../text.mjs';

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
 * Rovo Action 1: Fetches a Jira ticket's details so the Rovo Agent
 * can understand its meaning and generate smart semantic keywords + synonyms.
 */
export async function fetchTicketForKeywords(payload) {
  const issueKey = (payload?.issueKey || payload?.payload?.issueKey || '').trim().toUpperCase();
  if (!issueKey) {
    return { error: 'Missing required input: issueKey (e.g., EX-5).' };
  }

  const fields = 'summary,description,labels,components,status,issuetype,project';
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=${fields}`, {
      headers: { Accept: 'application/json' },
    });

  if (!res.ok) {
    return { error: `Jira API error (${res.status}): ${await res.text()}` };
  }

  const data = await res.json();
  const f = data.fields || {};

  return {
    issueKey: data.key,
    projectKey: f.project?.key || issueKey.split('-')[0],
    issueType: f.issuetype?.name || 'Unknown',
    status: f.status?.name || 'Unknown',
    summary: f.summary || '',
    description: extractAdfText(f.description).slice(0, 1500),
    labels: f.labels || [],
    components: (f.components || []).map((c) => c.name),
  };
}

/**
 * Rovo Action 2: Takes Rovo-generated semantic keywords, runs a server-side
 * Jira JQL OR-search across the whole project + Confluence CQL search,
 * and returns candidate historical tickets & pages for Rovo to analyze.
 */
export async function searchPastMistakesByKeywords(payload) {
  const raw = payload?.payload || payload || {};
  const projectKey = (raw.projectKey || '').trim().toUpperCase();
  const currentIssueKey = (raw.issueKey || '').trim().toUpperCase();
  const keywordsRaw = raw.keywords || '';

  const keywords = (Array.isArray(keywordsRaw) ? keywordsRaw : String(keywordsRaw).split(','))
    .map((k) => k.trim().replace(/["\\]/g, ''))
    .filter((k) => k.length >= 2)
    .slice(0, 10);

  if (!projectKey || keywords.length === 0) {
    return {
      error: 'Both projectKey and at least one keyword are required.',
    };
  }

  // 1. Server-side Jira JQL search using OR across all Rovo-generated keywords
  const textOrClause = keywords.map((k) => `text ~ "${k}"`).join(' OR ');
  const excludeClause = currentIssueKey ? ` AND key != "${currentIssueKey}"` : '';
  const jql = `project = "${projectKey}"${excludeClause} AND (${textOrClause}) ORDER BY updated DESC`;

  let jiraMatches = [];
  let jiraError = null;

  try {
    const jiraRes = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jql,
        maxResults: 15,
        fields: ['summary', 'description', 'status', 'issuetype', 'labels', 'updated', 'comment'],
      }),
    });

    if (jiraRes.ok) {
      const data = await jiraRes.json();
      jiraMatches = (data.issues || []).map((item) => {
        const f = item.fields || {};
        const comments = (f.comment?.comments || [])
          .slice(-5)
          .map((c) => extractAdfText(c.body))
          .filter(Boolean);

        return {
          key: item.key,
          issueType: f.issuetype?.name || 'Unknown',
          status: f.status?.name || 'Unknown',
          summary: f.summary || '',
          description: extractAdfText(f.description).slice(0, 600),
          comments: comments.map((c) => c.slice(0, 400)),
          labels: f.labels || [],
          updated: f.updated || null,
        };
      });
    } else {
      jiraError = `Jira JQL error (${jiraRes.status}): ${await jiraRes.text()}`;
    }
  } catch (err) {
    jiraError = err?.message || 'Jira search failed.';
  }

  // 2. Server-side Confluence CQL search across postmortems & prior verdicts
  let confluenceMatches = [];
  let confluenceStatus = 'ok';
  const cql = `type = "page" AND (${keywords.slice(0, 6).map((k) => `text ~ "${k}"`).join(' OR ')})`;

  try {
    const confRes = await api
      .asUser()
      .requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=10&excerpt=indexed`, {
        headers: { Accept: 'application/json' },
      });

    if (confRes.ok) {
      const data = await confRes.json();
      confluenceMatches = (data.results || []).map((item) => ({
        id: item.content?.id || null,
        title: item.title || item.content?.title || 'Untitled Page',
        excerpt: completeExcerpt(stripHtml(item.excerpt || ''), 500),
        url: item.content?._links?.webui || item.url || '',
        lastModified: item.lastModified || null,
      }));
    } else {
      confluenceStatus = `unavailable (${confRes.status})`;
    }
  } catch {
    confluenceStatus = 'unavailable';
  }

  return {
    jqlUsed: jql,
    keywordsUsed: keywords,
    jiraMatchCount: jiraMatches.length,
    jiraMatches,
    jiraError,
    confluenceStatus,
    confluenceMatchCount: confluenceMatches.length,
    confluenceMatches,
  };
}
