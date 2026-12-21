import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketEvidence, uniqueReleaseFindings } from '@codegeist/ghost-core/labels';

test('the Jira Past Risk Check counts unique primary and related sources', () => {
  const page = { id: '123', source: 'CONFLUENCE', title: 'March incident', url: 'https://example.atlassian.net/wiki/spaces/SD/pages/123/March' };
  const secondary = { id: '456', title: 'Verification plan', url: '/wiki/spaces/SD/pages/456/Plan' };
  const ticket = { id: 'APP-4', source: 'JIRA', title: 'APP-4', url: '/browse/APP-4',
    teamworkGraph: { linkedConfluencePages: [{ title: 'March', url: '/wiki/spaces/SD/pages/123/March?from=graph' }, secondary] } };
  const earlier = { id: 'APP-5', source: 'JIRA', title: 'APP-5',
    teamworkGraph: { linkedConfluencePages: [secondary], relatedJiraWorkItems: [{ key: 'app-4', title: 'Already cited' }] } };
  const result = ticketEvidence([page, ticket, earlier, { ...page, id: 123 }]);
  assert.equal(result.count, 4);
  assert.equal(result.groups.length, 3);
  assert.deepEqual(result.groups[1].teamworkGraph.linkedConfluencePages, [secondary]);
  assert.deepEqual(result.groups[2].teamworkGraph.relatedJiraWorkItems, []);
  assert.deepEqual(result.groups[2].teamworkGraph.linkedConfluencePages, []);
});
test('the feed cites the strongest match once and keeps distinct Confluence page IDs', () => {
  const base = { source: 'CONFLUENCE', title: 'Verification plan' };
  const scans = [{ issueKey: 'APP-3', findings: [{ ...base, id: 123, severity: 'MEDIUM' }, { ...base, id: 124 }] },
    { issueKey: 'APP-5', findings: [{ ...base, id: '123', severity: 'HIGH' }] }];
  const out = uniqueReleaseFindings(scans);
  assert.equal(out.length, 2);
  assert.equal(out[0].issueKey, 'APP-5');
  assert.equal(out[0].severity, 'HIGH');
  assert.equal(out[1].id, 124);
});

test('same-titled Confluence pages share a card but keep both links and the true link count', () => {
  const one = { id: '56', source: 'CONFLUENCE', title: ' March  incident ', url: '/wiki/spaces/SD/pages/56/Incident', severity: 'MEDIUM' };
  const two = { id: '57', source: 'CONFLUENCE', title: 'march incident', url: '/wiki/spaces/~123/pages/57/Incident', severity: 'HIGH' };
  const issue = { id: 'KAN-4', source: 'JIRA', title: 'march incident', url: '/browse/KAN-4' };
  const result = ticketEvidence([one, two, issue]);
  assert.equal(result.groups.length, 2);
  assert.equal(result.count, 3);
  assert.equal(result.groups[0].url, two.url);
  assert.deepEqual(result.groups[0].evidenceCopies.map((item) => item.url), [one.url]);
  assert.equal(result.groups[1].url, issue.url);
});
