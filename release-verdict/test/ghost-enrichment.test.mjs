import assert from 'node:assert/strict';
import test from 'node:test';

import { enrichGhostWithinBudget } from '../src/resolvers/ghost-enrichment.mjs';

const input = () => ({
  jiraFindings: [{ id: 'PLAT-12', source: 'JIRA', graphIssueId: '101', title: 'Jira result' }],
  confluenceFindings: [{ id: '42', source: 'CONFLUENCE', title: 'Incident evidence' }],
});

test('optional enrichment timeout preserves Jira and Confluence evidence without graph IDs', async () => {
  const evidence = input();
  let fireDeadline;
  let cleared;
  let rejectLate;
  const resultPromise = enrichGhostWithinBudget(evidence, ({ jiraFindings, confluenceFindings }) => {
    jiraFindings[0].title = 'DO NOT leak in-progress enrichment';
    confluenceFindings[0].teamworkGraph = { incomplete: true };
    return new Promise((_, reject) => { rejectLate = reject; });
  }, {
    setDeadline: (onDeadline) => { fireDeadline = onDeadline; return 42; },
    clearDeadline: (handle) => { cleared = handle; },
  });
  await Promise.resolve();
  fireDeadline();
  const result = await resultPromise;
  rejectLate(new Error('ignored late rejection'));
  assert.equal(cleared, 42);
  assert.equal(result.jiraFindings[0].title, 'Jira result');
  assert.equal(result.jiraFindings[0].graphIssueId, undefined);
  assert.deepEqual(result.confluenceFindings, evidence.confluenceFindings);
  assert.equal(result.status.status, 'unavailable');
  assert.match(result.status.reason, /did not finish/);
});

test('rejected optional enrichment is not a rejected scan', async () => {
  const result = await enrichGhostWithinBudget(input(), async () => { throw new Error('raw upstream detail'); });
  assert.equal(result.jiraFindings[0].title, 'Jira result');
  assert.equal(result.confluenceFindings[0].title, 'Incident evidence');
  assert.equal(result.status.status, 'unavailable');
  assert.doesNotMatch(result.status.reason, /raw upstream detail/);
});

test('successful enrichment remains visible', async () => {
  const result = await enrichGhostWithinBudget(input(), async ({ jiraFindings, confluenceFindings }) => ({
    jiraFindings, confluenceFindings, status: { status: 'ready' },
  }));
  assert.equal(result.jiraFindings[0].title, 'Jira result');
  assert.equal(result.status.status, 'ready');
});
