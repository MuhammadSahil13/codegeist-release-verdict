// Regression tests for the "remaining bugs" pass: one group per reported bug.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBlastRadius } from '../src/blast-radius/graph.mjs';
import { buildCourtroomCases } from '../src/courtroom/logic.mjs';
import { courtroomRiskBadge } from '../src/dashboard/risk.mjs';
import {
  blastStoryRisk,
  ghostStoryRisk,
  releaseRiskSentence,
  spaceOptionLabel,
  toolsStoryRisk,
} from '../src/dashboard/presentation.mjs';
import { analyzeMatch, isLowRelevanceConfluencePage } from '../src/resolvers/ghost-matching.mjs';
import { enrichAffectedOwnersWithTeams, enrichGhostFindings } from '../src/teamwork-graph.mjs';
import { completeExcerpt, countLabel, truncateAtWord } from '../src/text.mjs';

const response = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const connection = (name, nodes) => response({
  data: { [name]: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } },
});

// ---- Bug 1: Ghost evidence quality and Teamwork Graph links ----------------

test('Bug 1: Confluence blueprint templates are low-relevance evidence', () => {
  assert.equal(isLowRelevanceConfluencePage('Template - Meeting notes'), true);
  assert.equal(isLowRelevanceConfluencePage('Template - Product requirements'), true);
  assert.equal(isLowRelevanceConfluencePage('March double-charge incident postmortem'), false);
});

test('Bug 1: templates linked through Teamwork Graph are dropped too', async () => {
  const result = await enrichGhostFindings({
    jiraFindings: [],
    confluenceFindings: [{ id: '123', title: 'Incident', score: 1 }],
    cloudId: 'cloud-1',
    siteUrl: 'https://site.atlassian.net',
    request: async (_query, _vars, operation) => (operation.includes('linkedConfluencePages')
      ? connection('confluencePageLinkedConfluencePages', [
        { title: 'Template - Meeting notes', pageId: '1' },
        { title: 'Checkout rollback notes', pageId: '2' },
      ])
      : connection('confluencePageContributors', [{ name: 'Khushal' }])),
  });
  const graph = result.confluenceFindings[0].teamworkGraph;
  assert.deepEqual(graph.linkedConfluencePages.map((page) => page.title), ['Checkout rollback notes']);
  assert.deepEqual(graph.contributors, ['Khushal']);
});

test('Bug 1: related Jira links get an assignee from Jira when the graph omits it', async () => {
  const result = await enrichGhostFindings({
    jiraFindings: [{ id: 'KAN-3', graphIssueId: '10003', score: 1 }],
    confluenceFindings: [],
    cloudId: 'cloud-1',
    siteUrl: 'https://site.atlassian.net',
    currentIssueKey: 'KAN-4',
    request: async () => connection('jiraWorkItemHierarchy', [
      { key: 'KAN-8', summary: 'Checkout', webUrl: 'https://site.atlassian.net/browse/KAN-8', assignee: null },
      { key: 'KAN-11', summary: 'Cart', assignee: { name: 'Graph Person' } },
    ]),
    lookupAssignees: async (keys) => {
      assert.deepEqual(keys, ['KAN-8']);
      return new Map([['KAN-8', { assignee: 'khushalsai', reporter: 'Sahil' }]]);
    },
  });
  const [kan8, kan11] = result.jiraFindings[0].teamworkGraph.relatedJiraWorkItems;
  assert.equal(kan8.assignee, 'khushalsai');
  assert.equal(kan8.reporter, 'Sahil');
  assert.equal(kan11.assignee, 'Graph Person');
});

test('Bug 1: a failed assignee lookup keeps the graph data instead of throwing', async () => {
  const result = await enrichGhostFindings({
    jiraFindings: [{ id: 'KAN-3', graphIssueId: '10003', score: 1 }],
    confluenceFindings: [],
    cloudId: 'cloud-1',
    request: async () => connection('jiraWorkItemHierarchy', [{ key: 'KAN-8', summary: 'Checkout' }]),
    lookupAssignees: async () => { throw new Error('boom'); },
  });
  assert.equal(result.jiraFindings[0].teamworkGraph.relatedJiraWorkItems[0].assignee, '');
});

// ---- Bug 2: Blast counts and grammar --------------------------------------

const issue = (key, plannedDate, extra = {}) => ({
  key, summary: key, plannedDate, assignee: 'khushalsai', ownerId: 'acct-1', status: 'In progress',
  done: false, inRelease: true, remainingDays: 0, groups: [], ...extra,
});

test('Bug 2: a late issue with nothing downstream is counted as late, not as a blocker', () => {
  const result = computeBlastRadius({
    projectKey: 'KAN', today: '2026-12-16', computedAt: '2026-12-16T00:00:00Z', releaseDate: null,
    nodes: [issue('KAN-1', '2026-12-14'), issue('KAN-2', '2026-12-20'), issue('KAN-8', '2026-12-14')],
    edges: [['KAN-1', 'KAN-2']],
  });
  assert.equal(result.findings.activeBlockers.length, 1);
  assert.deepEqual(result.findings.lateIssues.map((item) => item.key).sort(), ['KAN-1', 'KAN-8']);
  const kan8 = result.findings.lateIssues.find((item) => item.key === 'KAN-8');
  assert.equal(kan8.daysLate, 2);
  assert.equal(kan8.blocksOpenWork, false);
});

test('Bug 2: owners are real assignees; Unassigned is reported separately', () => {
  const result = computeBlastRadius({
    projectKey: 'KAN', today: '2026-12-16', computedAt: '2026-12-16T00:00:00Z', releaseDate: null,
    nodes: [
      issue('KAN-1', '2026-12-14'),
      issue('KAN-2', '2026-12-16', { remainingDays: 1 }),
      issue('KAN-3', '2026-12-16', { assignee: 'Unassigned', ownerId: null, remainingDays: 1 }),
    ],
    edges: [['KAN-1', 'KAN-2'], ['KAN-1', 'KAN-3']],
  });
  assert.equal(result.findings.blockedItems.length, 2);
  assert.deepEqual(result.findings.affectedOwners.map((owner) => owner.name), ['khushalsai', 'Unassigned']);
  assert.deepEqual(result.findings.unassignedTicketKeys, ['KAN-3']);
});

test('Bug 2: singular and plural labels read correctly', () => {
  assert.equal(countLabel(1, 'late blocker'), '1 late blocker');
  assert.equal(countLabel(2, 'late blocker'), '2 late blockers');
  assert.equal(countLabel(1, 'overdue blocker'), '1 overdue blocker');
  assert.equal(countLabel(0, 'overdue blocker'), '0 overdue blockers');
  assert.equal(countLabel(1, 'historical match', 'historical matches'), '1 historical match');
});

test('Bug 2: empty Teamwork Graph team lookups are an honest partial with a reason', async () => {
  const { status } = await enrichAffectedOwnersWithTeams(
    [{ ownerId: 'acct-1', name: 'khushalsai', ticketKeys: ['KAN-2'] }],
    { request: async () => connection('atlassianUserInTeams', []) },
  );
  assert.equal(status.status, 'partial');
  assert.equal(status.sourceCount, 0);
  assert.match(status.reason, /1 of 1 lookup returned no team membership/);
});

// ---- Bug 3: Courtroom cases ------------------------------------------------

const snapshot = (overrides = {}) => ({
  graph: {
    projectKey: 'KAN', fixVersion: null,
    nodes: [
      { key: 'KAN-1', summary: 'A', inRelease: true, done: true },
      { key: 'KAN-2', summary: 'B', inRelease: true, done: false },
    ],
  },
  blast: { findings: { activeBlockers: [], blockedItems: [] } },
  history: { jiraFindings: [], confluenceFindings: [], confluenceStatus: 'ok' },
  ...overrides,
});

test('Bug 3: negative evidence is never listed under the Ship case', () => {
  const cases = buildCourtroomCases(snapshot({
    blast: { findings: { activeBlockers: [{ key: 'KAN-1', daysLate: 2, blocks: ['KAN-2'] }], blockedItems: [{ key: 'KAN-2' }] } },
    history: {
      jiraFindings: [],
      confluenceFindings: Array.from({ length: 5 }, (_, index) => ({
        id: String(index), title: `Incident ${index}`, severity: 'HIGH', source: 'CONFLUENCE', snippet: 'x',
      })),
      confluenceStatus: 'ok',
    },
  }));
  const ship = cases.shipCase.join(' | ');
  const dontShip = cases.dontShipCase.join(' | ');
  assert.doesNotMatch(ship, /overdue|late|blocker|high-risk|not Done|incomplete/i);
  assert.match(ship, /1 of 2 release issues/);
  assert.match(dontShip, /KAN-1 is 2 days late/);
  assert.match(dontShip, /Incident 0/);
  assert.match(dontShip, /1 of 2 release issues is not Done/);
});

test('Bug 3: Don\'t Ship holds only negatives; positives move to Ship', () => {
  const cases = buildCourtroomCases(snapshot());
  assert.ok(cases.shipCase.includes('No overdue dependency blockers were detected in the current Jira snapshot.'));
  assert.ok(cases.shipCase.includes('No high-risk historical matches were returned by the connected sources.'));
  assert.doesNotMatch(cases.dontShipCase.join(' '), /No (active|overdue|high-risk)/);
  assert.ok(cases.caveats.some((line) => /test and QA/i.test(line)));
});

test('Bug 3: an incomplete history scan is never a positive, and shows exact counts', () => {
  const cases = buildCourtroomCases(snapshot({
    history: {
      jiraFindings: [], confluenceFindings: [], confluenceStatus: 'partial',
      coverage: { scanned: 10, requested: 27 },
    },
  }));
  assert.doesNotMatch(cases.shipCase.join(' '), /high-risk historical/);
  assert.match(cases.dontShipCase.join(' '), /10 of 27 release issues scanned/);
});

test('Bug 3: the release risk sentence has a space and upper case', () => {
  assert.equal(releaseRiskSentence('high'), 'Current release risk: HIGH.');
  assert.equal(releaseRiskSentence('MEDIUM'), 'Current release risk: MEDIUM.');
});

// ---- Bug 4: Confluence space label ----------------------------------------

test('Bug 4: space options show a friendly name, not only the key', () => {
  assert.equal(spaceOptionLabel({ key: 'KAN', name: 'Shopping App' }), 'Shopping App (KAN)');
  assert.equal(spaceOptionLabel({ key: 'khushalsai', name: 'khushalsai', type: 'personal' }), 'khushalsai (personal space)');
  assert.equal(spaceOptionLabel({ key: '~7120', name: 'Khushal Sai', type: 'personal' }), 'Khushal Sai (personal space, ~7120)');
});

// ---- Bug 5: loading states and snippets -----------------------------------

test('Bug 5: story cards show LOADING, never a transient UNKNOWN or LOW', () => {
  assert.equal(blastStoryRisk({ loading: true, error: '', blast: null }), 'LOADING');
  assert.equal(ghostStoryRisk({ loading: true, historyLoading: false, error: '', graph: null, historicalRisk: null }), 'LOADING');
  assert.equal(ghostStoryRisk({ loading: false, historyLoading: true, error: '', graph: {}, historicalRisk: null }), 'LOADING');
  assert.equal(ghostStoryRisk({ loading: false, historyLoading: false, error: '', graph: {}, historicalRisk: null }), 'LOADING');
  assert.equal(toolsStoryRisk({ loading: true, error: '', graph: null }), 'LOADING');
  assert.equal(courtroomRiskBadge({ blast: null, historicalRisk: null, loading: true, historyLoading: false, error: '' }), 'LOADING');
  assert.equal(courtroomRiskBadge({
    blast: { findings: { activeBlockers: [], blockedItems: [] } },
    historicalRisk: null, loading: false, historyLoading: true, error: '',
  }), 'LOADING');
});

test('Bug 5: finished but incomplete scans still say UNKNOWN', () => {
  assert.equal(ghostStoryRisk({
    loading: false, historyLoading: false, error: '', graph: {},
    historicalRisk: { status: 'partial', highestRisk: null },
  }), 'UNKNOWN');
  assert.equal(blastStoryRisk({ loading: false, error: 'boom', blast: null }), 'UNKNOWN');
});

test('Bug 5: snippets end with an ellipsis and never mid-word', () => {
  const long = `${'The shopping cart checkout flow charged customers twice during rollback. '.repeat(6)}`;
  const snippet = analyzeMatch(long, ['cart']).snippet;
  assert.ok(snippet.length <= 220);
  assert.ok(snippet.endsWith('…') || snippet.endsWith('.'));
  assert.equal(truncateAtWord('shopping cart total mismatch', 17), 'shopping cart…');
  assert.equal(truncateAtWord('short text', 50), 'short text');
});

test('Bug 5: Confluence excerpts truncated mid-word lose the partial word', () => {
  const out = completeExcerpt('Customers were charged twice when the shopping cart t');
  assert.equal(out, 'Customers were charged twice when the shopping cart…');
  assert.doesNotMatch(out, /cart t/);
  assert.equal(completeExcerpt('A complete sentence.'), 'A complete sentence.');
});

// ---- Bug 4 (round 2): personal space keys are case-sensitive ----------------

import { findSpaceByKey, normalizeSpaceKey, validSpaceKey } from '../src/courtroom/logic.mjs';
import { defaultSpaceKey } from '../src/dashboard/presentation.mjs';

const personalKey = '~71202082832FAfdb2140128525f7e4e90e86da';

test('Bug 4: normalizing a space key never changes its case', () => {
  assert.equal(normalizeSpaceKey(`  ${personalKey}  `), personalKey);
  assert.equal(normalizeSpaceKey('SD'), 'SD');
  assert.equal(normalizeSpaceKey(undefined), '');
});

test('Bug 4: lowercase and mixed-case personal keys are valid; injection is not', () => {
  assert.equal(validSpaceKey(personalKey), true);
  assert.equal(validSpaceKey('SD'), true);
  assert.equal(validSpaceKey('SD" OR type=page'), false);
  assert.equal(validSpaceKey(''), false);
});

test('Bug 4: the exact personal key resolves; a re-cased one does not', () => {
  const spaces = [{ id: '1', key: 'SD' }, { id: '2', key: personalKey }];
  assert.equal(findSpaceByKey(spaces, personalKey).id, '2');
  assert.equal(findSpaceByKey(spaces, personalKey.toUpperCase()), undefined);
  assert.equal(findSpaceByKey(spaces, 'sd').id, '1');
});

test('Bug 4: the selector defaults to Software Development, not the personal space', () => {
  const personal = { key: personalKey, name: 'khushalsai', type: 'personal' };
  const sd = { key: 'SD', name: 'Software Development', type: 'global' };
  assert.equal(defaultSpaceKey([personal, sd]), 'SD');
  assert.equal(defaultSpaceKey([personal, { key: 'SD', name: 'Dev', type: 'global' }]), 'SD');
  assert.equal(defaultSpaceKey([personal, { key: 'OPS', name: 'Operations', type: 'global' }]), 'OPS');
  assert.equal(defaultSpaceKey([personal]), personalKey);
  assert.equal(defaultSpaceKey([]), '');
});
