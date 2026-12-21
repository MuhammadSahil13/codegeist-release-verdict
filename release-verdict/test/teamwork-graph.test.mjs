import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichAffectedOwnersWithTeams,
  enrichGhostFindings,
  readGraphConnection,
} from '../src/teamwork-graph.mjs';

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test('Teamwork Graph connection follows Relay cursors and names the operation', async () => {
  const calls = [];
  const result = await readGraphConnection({
    queryName: 'relatedJira',
    variables: { issueAri: 'ari:cloud:jira:site:issue/42' },
    request: async (query, variables, operationName) => {
      calls.push({ query, variables, operationName });
      return calls.length === 1
        ? response({
          data: {
            jiraWorkItemHierarchy: {
              edges: [{ node: { key: 'KAN-2' } }],
              pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
            },
          },
        })
        : response({
          data: {
            jiraWorkItemHierarchy: {
              edges: [{ node: { key: 'KAN-3' } }],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        });
    },
  });

  assert.deepEqual(result.items.map((item) => item.key), ['KAN-2', 'KAN-3']);
  assert.equal(result.truncated, false);
  assert.equal(calls[0].operationName, 'releaseVerdict_relatedJiraWorkItems');
  assert.match(calls[0].operationName, /^[A-Za-z0-9]{3,}_[A-Za-z0-9_]{4,}$/);
  assert.equal(calls[0].variables.after, undefined);
  assert.equal(calls[1].variables.after, 'cursor-1');
  assert.match(calls[0].query, /jiraWorkItemHierarchy/);
});

test('empty Teamwork Graph connection is a successful but empty result', async () => {
  const result = await readGraphConnection({
    queryName: 'linkedPages',
    variables: { pageAri: 'ari:cloud:confluence:site:page/5' },
    request: async () => response({
      data: {
        confluencePageLinkedConfluencePages: {
          edges: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    }),
  });

  assert.deepEqual(result, { items: [], truncated: false });
});

test('Teamwork Graph surfaces GraphQL and HTTP errors', async () => {
  await assert.rejects(readGraphConnection({
    queryName: 'userTeams',
    variables: { userAri: 'ari:cloud:identity::user/123' },
    request: async () => response({
      errors: [{ message: 'Scope unavailable' }],
      data: { atlassianUserInTeams: null },
    }),
  }), /Scope unavailable/);

  await assert.rejects(readGraphConnection({
    queryName: 'userTeams',
    variables: { userAri: 'ari:cloud:identity::user/123' },
    request: async () => response({}, 403),
  }), /HTTP 403/);
});

test('Ghost limits Graph lookups per scan and marks empty enrichment partial', async () => {
  let requestCount = 0;
  const result = await enrichGhostFindings({
    cloudId: 'site',
    siteUrl: 'https://example.atlassian.net',
    excludedIssueKeys: ['KAN-2'],
    currentIssueKey: 'KAN-4',
    jiraFindings: [{
      id: 'KAN-1',
      graphIssueId: '1',
      source: 'JIRA',
      title: 'KAN-1 incident',
      score: 5,
    }, {
      id: 'KAN-3',
      graphIssueId: '3',
      source: 'JIRA',
      title: 'Another incident',
      score: 4,
    }],
    confluenceFindings: [{
      id: '10',
      source: 'CONFLUENCE',
      title: 'Incident page',
      score: 4,
    }, {
      id: '11',
      source: 'CONFLUENCE',
      title: 'Another incident page',
      score: 3,
    }],
    request: async (query, variables) => {
      requestCount += 1;
      const field = query.includes('jiraWorkItemHierarchy')
        ? 'jiraWorkItemHierarchy'
        : query.includes('confluencePageLinkedConfluencePages')
          ? 'confluencePageLinkedConfluencePages'
          : 'confluencePageContributors';
      const node = field === 'jiraWorkItemHierarchy'
        ? { key: 'KAN-2', summary: 'Current release issue' }
        : null;
      return response({
        data: {
          [field]: {
            edges: node ? [{ node }] : [],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
    },
  });

  assert.equal(result.jiraFindings[0].title, 'KAN-1 incident');
  assert.deepEqual(result.jiraFindings[0].teamworkGraph.relatedJiraWorkItems, []);
  assert.equal(result.jiraFindings[1].teamworkGraph, undefined);
  assert.equal(result.confluenceFindings[1].teamworkGraph, undefined);
  assert.equal(requestCount, 3);
  assert.equal(result.status.status, 'partial');
  assert.equal(result.status.empty, 2);
  assert.equal(result.status.sourceCount, 0);
});

test('Butterfly attaches live teams to an affected owner from a mocked Graph response', async () => {
  const result = await enrichAffectedOwnersWithTeams([
    { ownerId: 'account-1', name: 'Owner', ticketKeys: ['KAN-4'] },
  ], {
    request: async () => response({
      data: {
        atlassianUserInTeams: {
          edges: [{ node: { displayName: 'Payments Team', profileUrl: 'https://example.atlassian.net/teams/payments' } }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    }),
  });

  assert.deepEqual(result.owners[0].teams, [{
    name: 'Payments Team',
    url: 'https://example.atlassian.net/teams/payments',
  }]);
  assert.equal(result.status.status, 'ready');
  assert.equal(result.status.sourceCount, 1);
});

test('Blast Graph reports when no usable owner IDs exist without a zero-source success', async () => {
  const result = await enrichAffectedOwnersWithTeams([
    { ownerId: null, name: 'Owner', ticketKeys: ['KAN-4'] },
  ], {
    request: async () => assert.fail('A lookup must not run without an owner ID'),
  });
  assert.equal(result.status.status, 'unavailable');
  assert.match(result.status.reason, /No affected owner account IDs/);

  const noOwners = await enrichAffectedOwnersWithTeams([]);
  assert.equal(noOwners.status.status, 'ready');
});

test('transient team lookups retry once while permissions and validation do not retry', async () => {
  const owner = [{ ownerId: 'viewer', name: 'Jira Assignee', ticketKeys: ['KAN-4'] }];
  const team = { data: { atlassianUserInTeams: { edges: [{ node: { displayName: 'Payments' } }] } } };
  for (const [statuses, expectedCalls, expectedTeam] of [
    [[503, 200], 2, true], [[429, 503, 200], 2, false],
    [[403, 200], 1, false], [[400, 200], 1, false],
  ]) {
    let calls = 0;
    const result = await enrichAffectedOwnersWithTeams(owner, {
      request: async () => response(team, statuses[calls++]),
    });
    assert.equal(calls, expectedCalls);
    assert.equal(result.owners[0].name, 'Jira Assignee');
    assert.equal(result.owners[0].teams.length > 0, expectedTeam);
    assert.equal(result.status.failureMessage, expectedTeam ? '' : 'Team data temporarily unavailable');
  }
});

test('verified team edges survive a partial GraphQL error without exposing details', async () => {
  let calls = 0;
  const result = await enrichAffectedOwnersWithTeams([{ ownerId: 'viewer', name: 'Jira Assignee', ticketKeys: ['KAN-4'] }], {
    request: async () => {
      calls += 1;
      return response({
        data: { atlassianUserInTeams: { edges: [{ node: { displayName: 'Payments' } }] } },
        errors: [{ message: 'internal detail', extensions: { code: 'FORBIDDEN' } }],
      });
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.owners[0].teams[0].name, 'Payments');
  assert.equal(result.status.status, 'partial');
  assert.equal(result.status.failureMessage, 'Team data temporarily unavailable');
  assert.doesNotMatch(JSON.stringify(result), /internal detail/);
});
