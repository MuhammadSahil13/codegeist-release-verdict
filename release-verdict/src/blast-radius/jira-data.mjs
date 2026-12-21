import { blockingLinks, normalizeIssue } from './graph.mjs';

const fields = ['summary', 'status', 'priority', 'duedate', 'assignee', 'issuelinks', 'components', 'labels', 'fixVersions', 'project', 'updated', 'timeestimate', 'timeoriginalestimate'];
const batchSize = 50;
const maxExternal = 500;
const isIssueKey = (key) => typeof key === 'string' && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(key);
const isProjectKey = (key) => typeof key === 'string' && /^[A-Z][A-Z0-9_]*$/i.test(key);
const isId = (value) => typeof value === 'string' && /^\d+$/.test(value);

export class JiraReadBudgetExceeded extends Error {}

export function withReadDeadline(task, milliseconds) {
  if (milliseconds <= 0) return Promise.reject(new JiraReadBudgetExceeded('The Jira read budget was reached.'));
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new JiraReadBudgetExceeded('The Jira read budget was reached.')), milliseconds);
  });
  return Promise.race([deadline, Promise.resolve().then(task)]).finally(() => clearTimeout(timer));
}

export function boundedJiraReader(request, { milliseconds, maxRequests, now = Date.now }) {
  const deadline = now() + milliseconds;
  let count = 0;
  return (action, params) => {
    if (count >= maxRequests) throw new JiraReadBudgetExceeded('The Jira read budget was reached.');
    count += 1;
    return withReadDeadline(() => request(action, params), deadline - now());
  };
}

export async function readVersions(request, projectKey) {
  if (!isProjectKey(projectKey)) throw new Error('Select a valid Jira project.');
  const versions = [];
  let startAt = 0;
  for (;;) {
    const page = await request('versions', { projectKey, startAt });
    const values = page.values ?? [];
    versions.push(...values.filter((v) => !v.archived && isId(v.id)));
    startAt += values.length;
    if (page.isLast || !values.length || (Number.isFinite(page.total) && startAt >= page.total)) break;
  }
  return versions.map(({ id, name, released, archived, releaseDate }) => ({ id, name, released, ...(archived ? { archived: true } : {}), releaseDate: releaseDate ?? null }));
}

export function defaultVersion(versions) {
  return versions.filter((version) => !version.released)
    .sort((a, b) => (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999'))[0]?.id ?? '';
}

async function searchAll(request, jql) {
  const issues = new Map();
  const tokens = new Set();
  let nextPageToken;
  do {
    let page;
    try {
      page = await request('search', {
        jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}),
      });
    } catch (error) {
      if (nextPageToken && issues.size && error instanceof JiraReadBudgetExceeded) {
        return { issues: [...issues.values()], limited: true };
      }
      throw error;
    }
    for (const issue of page.issues ?? []) {
      if (isIssueKey(issue.key)) issues.set(issue.key, issue);
    }
    nextPageToken = page.isLast ? undefined : page.nextPageToken;
    if (nextPageToken && tokens.has(nextPageToken)) throw new Error('Jira returned a repeated page. Retry to refresh.');
    tokens.add(nextPageToken);
  } while (nextPageToken);
  return { issues: [...issues.values()], limited: false };
}

export async function readGraph(request, { projectKey, versionId, versions, siteUrl, now = new Date(), timeZone }) {
  if (!isProjectKey(projectKey)) throw new Error('Select a valid Jira project.');
  const version = versionId ? versions.find((v) => v.id === versionId && isId(v.id)) : null;
  if (versionId && !version) throw new Error('That release is not available in the selected project.');

  const { issues: base, limited: baseLimited } = await searchAll(request, `project = "${projectKey}"${version ? ` AND fixVersion = ${version.id}` : ''} ORDER BY key ASC`);
  const inRelease = new Set(base.map(({ key }) => key));
  const visible = new Map(base.map((issue) => [issue.key, issue]));
  const attempted = new Set(inRelease);
  const edges = [];
  const pending = new Set();
  const addLinks = (issue) => {
    for (const edge of blockingLinks(issue)) {
      edges.push(edge);
      for (const key of edge) if (isIssueKey(key) && !attempted.has(key)) pending.add(key);
    }
  };
  base.forEach(addLinks);
  let requests = 0;
  let limited = false;
  let partial = false;
  let budgetLimited = baseLimited;
  while (!budgetLimited && pending.size) {
    if (requests >= maxExternal) {
      limited = true;
      break;
    }
    const keys = [...pending].slice(0, Math.min(batchSize, maxExternal - requests));
    for (const key of keys) {
      pending.delete(key);
      attempted.add(key);
    }
    requests += keys.length;
    // Rehydrate every linked ticket as the viewer. Embedded link stubs are not
    // sufficient proof the caller can browse that issue or see its metadata.
    let linked;
    try {
      const result = await searchAll(request, `key in (${keys.map((key) => `"${key}"`).join(', ')})`);
      linked = result.issues;
      budgetLimited = result.limited;
    } catch (error) {
      if (error instanceof JiraReadBudgetExceeded) {
        budgetLimited = true;
        break;
      }
      partial = true;
      continue;
    }
    const requested = new Set(keys);
    for (const issue of linked) {
      if (!requested.has(issue.key) || visible.has(issue.key)) continue;
      visible.set(issue.key, issue);
      addLinks(issue);
    }
  }
  let today = now.toISOString().slice(0, 10);
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(now);
      const part = (type) => parts.find((value) => value.type === type).value;
      today = `${part('year')}-${part('month')}-${part('day')}`;
    } catch {
      // Invalid or absent viewer timezone falls back to UTC.
    }
  }
  return {
    projectKey, fixVersion: version?.name ?? null, releaseDate: version?.releaseDate ?? null,
    computedAt: now.toISOString(), today, siteUrl,
    releaseCount: base.length, limited: limited || budgetLimited, partial,
    ...(budgetLimited ? { budgetLimited: true, baseLimited } : {}),
    nodes: Array.from(visible.values(), (issue) => normalizeIssue(issue, inRelease.has(issue.key))),
    edges: edges.filter(([from, to]) => visible.has(from) && visible.has(to)),
  };
}
