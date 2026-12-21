import api from '@forge/api';
import { isGhostOwnedVerdictPage, isLowRelevanceConfluencePage } from './resolvers/ghost-matching.mjs';
import { countLabel } from './text.mjs';

const pageSize = 25;
const maxPages = 5;

const queries = {
  relatedJira: {
    operationName: 'releaseVerdict_relatedJiraWorkItems',
    connection: 'jiraWorkItemHierarchy',
    document: `query releaseVerdict_relatedJiraWorkItems($issueAri: ID!, $first: Int!, $after: String) {
      jiraWorkItemHierarchy(id: $issueAri, kinds: [BLOCKS, BLOCKED_BY, LINKED], first: $first, after: $after) {
        edges {
          node {
            ... on JiraWorkItem {
              id
              key
              summary
              webUrl
              assignee { id name }
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }`,
  },
  linkedPages: {
    operationName: 'releaseVerdict_linkedConfluencePages',
    connection: 'confluencePageLinkedConfluencePages',
    document: `query releaseVerdict_linkedConfluencePages($pageAri: ID!, $first: Int!, $after: String) {
      confluencePageLinkedConfluencePages(id: $pageAri, first: $first, after: $after) {
        edges {
          node {
            ... on ConfluencePage {
              id
              pageId
              title
              webUrl
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }`,
  },
  pageContributors: {
    operationName: 'releaseVerdict_confluencePageContributors',
    connection: 'confluencePageContributors',
    document: `query releaseVerdict_confluencePageContributors($pageAri: ID!, $first: Int!, $after: String) {
      confluencePageContributors(id: $pageAri, first: $first, after: $after) {
        edges {
          node {
            ... on AtlassianUser {
              id
              accountId
              name
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }`,
  },
  userTeams: {
    operationName: 'releaseVerdict_teamsForAffectedOwner',
    connection: 'atlassianUserInTeams',
    document: `query releaseVerdict_teamsForAffectedOwner($userAri: ID!, $first: Int!, $after: String) {
      atlassianUserInTeams(userId: $userAri, first: $first, after: $after) {
        edges {
          node {
            ... on AtlassianTeam {
              id
              displayName
              profileUrl
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }`,
  },
};

function graphRequest(query, variables, operationName) {
  return api.asUser().requestTeamworkGraph(query, variables, operationName);
}

export const teamDataFailureMessage = 'Team data temporarily unavailable';

const transientGraphCodes = new Set([
  'TIMEOUT', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT', 'THROTTLED', 'RATE_LIMITED', 'SERVICE_UNAVAILABLE', 'GATEWAY_TIMEOUT', 'INTERNAL_SERVER_ERROR',
]);
const retryableGraphFailure = (error) => transientGraphCodes.has(error?.code)
  || error?.name === 'TimeoutError' || transientGraphCodes.has(error?.cause?.code);
const retryableGraphStatus = (status) => [408, 429, 500, 502, 503, 504].includes(status);
export async function readGraphConnection({
  queryName,
  variables,
  request = graphRequest,
}) {
  const definition = queries[queryName];
  if (!definition) throw new Error(`Unknown Teamwork Graph query: ${queryName}`);
  if (typeof request !== 'function') throw new Error('Teamwork Graph request function is required.');

  const items = [];
  const cursors = new Set();
  let after;

  let retried = false;
  for (let page = 0; page < maxPages; page += 1) {
    let connection;
    let incomplete = false;
    for (;;) {
      try {
        const response = await request(
          definition.document,
          { ...variables, first: pageSize, ...(after ? { after } : {}) },
          definition.operationName,
        );
        if (!response?.ok) {
          const error = new Error(`Teamwork Graph request failed (HTTP ${response?.status ?? 'unknown'}).`);
          error.transient = retryableGraphStatus(response?.status);
          throw error;
        }
        const body = await response.json();
        connection = body?.data?.[definition.connection];
        const validConnection = Array.isArray(connection?.edges);
        if (body?.errors?.length) {
          if (validConnection && connection.edges.some((edge) => edge?.node)) {
            incomplete = true;
            break;
          }
          const error = new Error(`Teamwork Graph query failed: ${body.errors.map((item) => item.message || 'Unknown GraphQL error').join('; ')}`);
          // Never retry a mixed response containing permission, validation, or other permanent failures.
          error.transient = body.errors.every((item) => transientGraphCodes.has(item?.extensions?.code));
          throw error;
        }
        if (!validConnection) throw new Error(`Teamwork Graph response is missing ${definition.connection}.`);
        break;
      } catch (error) {
        if (!retried && (error?.transient || retryableGraphFailure(error))) {
          retried = true;
          continue;
        }
        if (items.length) return { items, truncated: false, incomplete: true };
        throw error;
      }
    }
    if (incomplete) {
      items.push(...connection.edges.map((edge) => edge?.node).filter(Boolean));
      return { items, truncated: false, incomplete: true };
    }
    items.push(...connection.edges.map((edge) => edge?.node).filter(Boolean));

    if (!connection.pageInfo?.hasNextPage) return { items, truncated: false };
    const nextCursor = connection.pageInfo.endCursor;
    if (typeof nextCursor !== 'string' || !nextCursor || cursors.has(nextCursor)) {
      throw new Error('Teamwork Graph returned an invalid pagination cursor.');
    }
    cursors.add(nextCursor);
    after = nextCursor;
  }

  return { items, truncated: true };
}

// Explains, in plain words, why a graph status is not "ready". `subject` names
// what was looked up, e.g. "team membership".
function describeGraphGap({ requested, succeeded, empty, failed, truncated, sourceCount }, subject) {
  if (requested === 0) return `No ${subject} lookups could be made.`;
  const parts = [];
  if (failed) parts.push(`${countLabel(failed, 'lookup')} failed`);
  if (empty) parts.push(`${empty} of ${countLabel(requested, 'lookup')} returned no ${subject}`);
  if (truncated) parts.push('results were truncated at the page limit');
  if (!parts.length && sourceCount === 0) parts.push(`no ${subject} was returned`);
  return parts.length ? `${parts.join('; ')}.` : '';
}

function makeGraphStatus({ requested, succeeded, empty, failed, truncated, sourceCount, errors = [] }, subject = 'related source') {
  const status = requested === 0
    ? errors.length ? 'unavailable' : 'ready'
    : succeeded === 0
      ? 'unavailable'
      : failed || empty || truncated || sourceCount === 0
      ? 'partial'
      : 'ready';
  const reason = status === 'ready'
    ? ''
    : describeGraphGap({ requested, succeeded, empty, failed, truncated, sourceCount }, subject);
  return {
    status,
    requested,
    succeeded,
    empty,
    failed,
    truncated,
    sourceCount,
    errors,
    failureMessage: failed && subject === 'team membership' ? teamDataFailureMessage : '',
    // Concrete reason for a partial/unavailable status, shown next to the counts.
    reason: status === 'ready'
      ? ''
      : [reason, ...errors].filter(Boolean).join(' '),
    message: status === 'ready'
      ? ''
      : 'Teamwork Graph unavailable/partial; Jira and Confluence REST results remain visible, and empty graph results are not treated as a clean bill of health.',
  };
}

function pageAri(cloudId, id) {
  return typeof cloudId === 'string' && cloudId.trim()
    && typeof id === 'string' && /^\d+$/.test(id)
    ? `ari:cloud:confluence:${cloudId}:page/${id}`
    : '';
}

function issueAri(cloudId, id) {
  return typeof cloudId === 'string' && cloudId.trim()
    && (typeof id === 'string' || typeof id === 'number') && /^\d+$/.test(String(id))
    ? `ari:cloud:jira:${cloudId}:issue/${id}`
    : '';
}

function pageUrl(page, siteUrl) {
  if (typeof page.webUrl === 'string' && page.webUrl.startsWith('https://')) return page.webUrl;
  const id = page.pageId || page.id?.match(/\/page\/(\d+)$/)?.[1];
  return id && siteUrl ? `${siteUrl}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(id)}` : '';
}

function secureUrl(value) {
  return typeof value === 'string' && value.startsWith('https://') ? value : '';
}

async function lookup(queryName, variables, metrics, request) {
  metrics.requested += 1;
  try {
    const result = await readGraphConnection({ queryName, variables, request });
    metrics.succeeded += 1;
    if (result.incomplete) metrics.failed += 1;
    if (!result.items.length) metrics.empty += 1;
    if (result.truncated) metrics.truncated += 1;
    return result.items;
  } catch {
    metrics.failed += 1;
    return [];
  }
}

export async function enrichGhostFindings({
  jiraFindings,
  confluenceFindings,
  cloudId,
  siteUrl,
  excludedIssueKeys = [],
  currentIssueKey = '',
  request = graphRequest,
  lookupAssignees = null,
}) {
  const metrics = {
    requested: 0, succeeded: 0, empty: 0, failed: 0, truncated: 0, sourceCount: 0, errors: [],
  };
  const jira = [...jiraFindings];
  const pages = [...confluenceFindings];

  if (!cloudId) {
    for (const finding of jira) delete finding.graphIssueId;
    return {
      jiraFindings: jira,
      confluenceFindings: pages,
      status: makeGraphStatus({
        ...metrics,
        requested: 1,
        failed: 1,
        errors: ['Cloud ID is unavailable for Teamwork Graph enrichment.'],
      }),
    };
  }

  const jiraTargets = jira
    .filter((finding) => finding.graphIssueId)
    .slice(0, 1)
    .map((finding) => ({ finding, graphIssueId: finding.graphIssueId }));
  const pageTargets = pages.filter((finding) => /^\d+$/.test(String(finding.id))).slice(0, 1);
  for (const finding of jira) delete finding.graphIssueId;
  for (const { finding, graphIssueId } of jiraTargets) {
    const ari = issueAri(cloudId, graphIssueId);
    if (!ari) continue;
    const related = await lookup('relatedJira', { issueAri: ari }, metrics, request);
    const excludedKeys = new Set([currentIssueKey, ...excludedIssueKeys]
      .filter(Boolean)
      .map((key) => String(key).toUpperCase()));
    const relatedJiraWorkItems = related
      .filter((item) => item.key && !excludedKeys.has(String(item.key).toUpperCase()))
      .map((item) => ({
        key: item.key,
        summary: item.summary || item.key,
        url: secureUrl(item.webUrl) || (siteUrl
          ? `${siteUrl}/browse/${encodeURIComponent(item.key)}`
          : ''),
        assignee: item.assignee?.name || '',
      }));
    // The graph often omits the assignee; fill it from Jira REST (as the viewer)
    // so every related link shows who owns it. No match stays visibly "Unassigned".
    const missingPeople = relatedJiraWorkItems.filter((item) => !item.assignee);
    if (missingPeople.length && typeof lookupAssignees === 'function') {
      try {
        const people = await lookupAssignees(missingPeople.map((item) => item.key));
        for (const item of missingPeople) {
          const found = people.get(String(item.key).toUpperCase());
          if (found?.assignee) item.assignee = found.assignee;
          if (found?.reporter) item.reporter = found.reporter;
        }
      } catch {
        // Keep the graph-only data; the UI labels missing people explicitly.
      }
    }
    metrics.sourceCount += relatedJiraWorkItems.length;
    finding.teamworkGraph = { relatedJiraWorkItems };
  }
  for (const finding of pageTargets) {
    const ari = pageAri(cloudId, String(finding.id));
    if (!ari) continue;
    const linked = await lookup('linkedPages', { pageAri: ari }, metrics, request);
    const contributors = await lookup('pageContributors', { pageAri: ari }, metrics, request);
    const linkedConfluencePages = linked
      .filter((page) => page.title
        && !isGhostOwnedVerdictPage(page.title)
        && !isLowRelevanceConfluencePage(page.title))
      .map((page) => ({
        title: page.title,
        url: pageUrl(page, siteUrl),
      }));
    const pageContributors = contributors
      .map((user) => user.name)
      .filter(Boolean);
    metrics.sourceCount += linkedConfluencePages.length + pageContributors.length;
    finding.teamworkGraph = { linkedConfluencePages, contributors: pageContributors };
  }

  return {
    jiraFindings: jira,
    confluenceFindings: pages,
    status: makeGraphStatus(metrics),
  };
}

export async function enrichAffectedOwnersWithTeams(owners, { request = graphRequest } = {}) {
  const ownerList = Array.isArray(owners) ? owners : [];
  const eligible = ownerList.filter((owner) => owner.ownerId);
  const metrics = {
    requested: 0, succeeded: 0, empty: 0, failed: 0, truncated: 0, sourceCount: 0, errors: [],
  };
  if (ownerList.length && !eligible.length) {
    metrics.errors.push('No affected owner account IDs were available for team lookup.');
  }

  await Promise.all(eligible.map(async (owner) => {
    const userAri = `ari:cloud:identity::user/${owner.ownerId}`;
    const teams = await lookup('userTeams', { userAri }, metrics, request);
    owner.teams = teams
      .filter((team) => team.displayName)
      .map((team) => ({ name: team.displayName, url: secureUrl(team.profileUrl) }));
    metrics.sourceCount += owner.teams.length;
  }));

  return {
    owners: ownerList,
    status: makeGraphStatus(metrics, 'team membership'),
  };
}
