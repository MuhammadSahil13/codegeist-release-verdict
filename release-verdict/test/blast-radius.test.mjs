import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBlastRadius } from '../src/blast-radius/graph.mjs';
import { boundedJiraReader, defaultVersion, readGraph, readVersions } from '../src/blast-radius/jira-data.mjs';

const issue = (key, plannedDate, extra = {}) => ({
  key, summary: key, plannedDate, assignee: key, status: 'In progress',
  done: false, inRelease: true, remainingDays: 0, groups: [], ...extra,
});
const make = () => ({
  projectKey: 'APP', fixVersion: 'Version 2.0', today: '2026-12-16',
  computedAt: '2026-12-16T12:00:00Z', releaseDate: '2026-12-16',
  nodes: [
    issue('APP-1', '2026-12-14'),
    issue('APP-2', '2026-12-16', { assignee: 'Meena', remainingDays: 1 }),
    issue('APP-3', '2026-12-17', { remainingDays: 1 }),
    issue('MKT-1', '2026-12-18', { inRelease: false, remainingDays: 1 }),
  ],
  edges: [['APP-1', 'APP-2'], ['APP-2', 'APP-3'], ['APP-3', 'MKT-1']],
});
const node = (result, key) => result.items.find((item) => item.key === key);

test('T1: overdue source propagates through the release and into Marketing', () => {
  const r = computeBlastRadius(make());
  assert.equal(node(r, 'APP-1').daysLate, 2);
  assert.deepEqual(r.findings.criticalChain, ['APP-1', 'APP-2', 'APP-3', 'MKT-1']);
  assert.equal(r.findings.activeBlockers[0].downstreamCount, 3);
  assert.equal(node(r, 'APP-2').state, 'impacted');
  assert.equal(node(r, 'APP-2').impactedDate, '2026-12-17');
  assert.equal(node(r, 'MKT-1').impactedDate, '2026-12-19');
  assert.ok(r.findings.affectedOwners.some((owner) => owner.name === 'Meena'));
  assert.equal(r.findings.blockedItems.length, r.items.filter((item) => item.state === 'impacted').length);
});

test('T2: a three-day simulation recomputes without mutating the live fixture', () => {
  const input = make();
  const original = structuredClone(input);
  const sim = computeBlastRadius(input, { key: 'APP-1', days: 3 });
  assert.equal(node(sim, 'APP-2').impactedDate, '2026-12-20');
  assert.equal(node(sim, 'MKT-1').impactedDate, '2026-12-22');
  assert.equal(node(computeBlastRadius(input), 'MKT-1').impactedDate, '2026-12-19');
  assert.deepEqual(input, original);
});

test('T3: Done issues do not propagate dates or carry future simulations', () => {
  const input = make();
  input.nodes[0].done = true;
  const r = computeBlastRadius(input, { key: 'APP-1', days: 3 });
  assert.deepEqual(r.findings.activeBlockers, []);
  assert.deepEqual(r.findings.blockedItems, []);
  assert.equal(node(r, 'APP-1').state, 'neutral');
});

test('T4: existing slack absorbs a slip; only overflow propagates', () => {
  const input = make();
  input.nodes[1].plannedDate = '2026-12-19';
  const live = computeBlastRadius(input);
  assert.equal(node(live, 'APP-2').state, 'buffered');
  assert.equal(node(live, 'APP-2').absorbedSlack, 2);
  assert.deepEqual(live.findings.bufferedItems.map((item) => item.key), ['APP-2']);
  assert.deepEqual(live.findings.blockedItems.map((item) => item.key), ['APP-3', 'MKT-1']);
  const sim = computeBlastRadius(input, { key: 'APP-1', days: 3 });
  assert.equal(node(sim, 'APP-2').impactedDate, '2026-12-20');
});

test('impacted owner counts match assignee labels and unrelated roots stay outside the cascade', () => {
  const input = make();
  input.nodes.push(
    issue('APP-99', '2026-12-20', { inRelease: false }),
  );
  Object.assign(input.nodes[1], { assignee: 'khushalsai', ownerId: 'account-1' });
  Object.assign(input.nodes[2], { assignee: 'khushalsai', ownerId: null });
  const result = computeBlastRadius(input);
  const owner = result.findings.affectedOwners.find((item) => item.name === 'khushalsai');
  assert.deepEqual(owner.ticketKeys.sort(), ['APP-2', 'APP-3']);
  assert.equal(result.findings.affectedOwners.filter((item) => item.name === 'khushalsai').length, 1);
  assert.ok(!result.findings.cascadeKeys.includes('APP-99'));
});

test('T5: adding new upstream dependencies updates shared findings', () => {
  const input = make();
  input.nodes.push(issue('MKT-2', '2026-12-13', { inRelease: false }));
  input.edges.push(['MKT-2', 'MKT-1']);
  const { findings } = computeBlastRadius(input);
  assert.deepEqual(findings.activeBlockers.map((blocker) => blocker.key).sort(), ['APP-1', 'MKT-2']);
  assert.deepEqual(findings.blockedItems.find(({ key }) => key === 'MKT-1').blockedBy.sort(), ['APP-3']);
});

test('T6: cyclic links are reported without losing downstream issues', () => {
  const input = make();
  input.edges.push(['APP-2', 'APP-1']);
  const r = computeBlastRadius(input);
  assert.deepEqual(r.cycles[0], ['APP-1', 'APP-2', 'APP-1']);
  assert.equal(r.items.length, input.nodes.length);
  assert.equal(node(r, 'MKT-1').state, 'impacted');
});

test('T7: an undated, unassigned dependent is amber and not given a fake due date', () => {
  const input = make();
  Object.assign(input.nodes[1], { plannedDate: null, assignee: 'Unassigned' });
  const r = computeBlastRadius(input);
  assert.equal(node(r, 'APP-2').state, 'impacted');
  assert.equal(node(r, 'APP-2').impactedDate, null);
  assert.ok(r.uncertainReleaseDate);
  // The SPEC sentinel is an escalation entry, not a real owner.
  assert.deepEqual(r.findings.affectedOwners.find((owner) => owner.name === 'Unassigned'),
    { name: 'Unassigned', ticketKeys: ['APP-2'] });
  assert.deepEqual(r.findings.unassignedTicketKeys, ['APP-2']);
  assert.equal(r.findings.blockedItems.find(({ key }) => key === 'APP-2').assignee, null);
});

const blocks = { outward: 'blocks', inward: 'is blocked by' };
const outward = (key) => ({ type: blocks, outwardIssue: { key, fields: { summary: 'Embedded data must not leak' } } });
const inward = (key) => ({ type: blocks, inwardIssue: { key } });
const raw = (key, links = []) => ({ key, fields: {
  summary: key, issuelinks: links, status: { statusCategory: { key: 'done' } },
} });

test('version pagination and next unreleased selection use live Jira versions', async () => {
  const versions = await readVersions(async (_, { startAt }) => startAt === 0
    ? { values: [{ id: '1', name: 'Old', released: true }], isLast: false }
    : { values: [{ id: '2', name: 'Next', releaseDate: '2026-12-17' },
      { id: '3', name: 'Later', releaseDate: '2027-01-01' },
      { id: '4', name: 'Archived', archived: true }], isLast: true }, 'APP');
  assert.equal(versions.length, 3);
  assert.equal(defaultVersion(versions), '2');
});

test('enhanced JQL pagination and recursive links omit inaccessible stubs', async () => {
  const request = async (action, args) => {
    assert.equal(action, 'search');
    if (args.jql.startsWith('project')) {
      assert.match(args.jql, /fixVersion = 12/);
      return args.nextPageToken
        ? { issues: [raw('APP-2')], isLast: true }
        : { issues: [raw('APP-1', [outward('EXT-1'), inward('EXT-2'), outward('SECRET-1')])], nextPageToken: 'page2' };
    }
    if (args.jql.includes('EXT-1')) return { issues: [raw('EXT-1', [inward('APP-1'), outward('EXT-3')]), raw('EXT-2', [outward('APP-1')])] };
    if (args.jql.includes('EXT-3')) return { issues: [raw('EXT-3')] };
    assert.fail(args.jql);
  };
  const graph = await readGraph(request, { projectKey: 'APP', versionId: '12',
    versions: [{ id: '12', name: 'v2' }], now: new Date('2026-12-16T02:00:00Z'), timeZone: 'America/Phoenix' });
  assert.equal(graph.today, '2026-12-15');
  assert.equal(graph.releaseCount, 2);
  assert.equal(graph.nodes.length, 5);
  assert.ok(graph.nodes.find((item) => item.key === 'EXT-3' && !item.inRelease));
  assert.ok(graph.edges.some(([from, to]) => from === 'EXT-2' && to === 'APP-1'));
  assert.equal(JSON.stringify(graph).includes('SECRET-1'), false);
  assert.equal(JSON.stringify(graph).includes('Embedded data'), false);
});

test('a linked search failure produces a visibly partial graph', async () => {
  const graph = await readGraph(async (_, { jql }) => {
    if (jql.startsWith('project')) return { issues: [raw('APP-1', [outward('EXT-1')])] };
    throw new Error('temporary outage');
  }, { projectKey: 'APP' });
  assert.equal(graph.partial, true);
  assert.equal(graph.nodes.length, 1);
  assert.deepEqual(graph.edges, []);
});

test('unknown version or malformed project keys are rejected without an API call', async () => {
  const request = () => assert.fail('Unexpected API call');
  await assert.rejects(readGraph(request, { projectKey: 'APP', versionId: '00', versions: [] }), /not available/);
  await assert.rejects(readGraph(request, { projectKey: 'APP" OR project is not empty' }), /valid Jira project/);
});

test('live normalization factors Jira time estimates into impacted dates and simulations', async () => {
  const dateIssue = (key, duedate, links = []) => ({ key, fields: {
    summary: key, duedate, issuelinks: links, timeestimate: 172800,
  } });
  const graph = await readGraph(async () => ({ issues: [
    dateIssue('APP-1', '2026-12-14', [outward('APP-2')]),
    dateIssue('APP-2', '2026-12-16', [inward('APP-1')]),
  ] }), { projectKey: 'APP', now: new Date('2026-12-16T12:00:00Z') });
  assert.equal(node(computeBlastRadius(graph), 'APP-2').state, 'impacted');
  assert.equal(node(computeBlastRadius(graph), 'APP-2').impactedDate, '2026-12-22');
  assert.equal(node(computeBlastRadius(graph, { key: 'APP-1', days: 3 }), 'APP-2').impactedDate, '2026-12-25');
  assert.equal(computeBlastRadius(graph).findings.fixVersion, '');
});

test('T3: a fresh Jira read clears the cascade after the blocker is resolved', async () => {
  let resolved = false;
  const request = async (action) => {
    assert.equal(action, 'search');
    return { issues: [
      { key: 'APP-1', fields: { duedate: '2026-12-14', issuelinks: [outward('APP-2')],
        status: { statusCategory: { key: resolved ? 'done' : 'indeterminate' } } } },
      { key: 'APP-2', fields: { duedate: '2026-12-16', timeestimate: 86400,
        issuelinks: [inward('APP-1')] } },
    ] };
  };
  const args = { projectKey: 'APP', now: new Date('2026-12-16T12:00:00Z') };
  const live = computeBlastRadius(await readGraph(request, args));
  assert.equal(node(live, 'APP-1').daysLate, 2);
  assert.equal(node(live, 'APP-2').impactedDate, '2026-12-19');
  resolved = true;
  const refreshed = computeBlastRadius(await readGraph(request, args));
  assert.deepEqual(refreshed.findings.activeBlockers, []);
  assert.deepEqual(refreshed.findings.blockedItems, []);
  assert.equal(node(refreshed, 'APP-1').state, 'neutral');
  assert.equal(node(refreshed, 'APP-2').state, 'neutral');
});

test('bounded dashboard graph preserves base pages and labels incomplete coverage', async () => {
  const calls = [];
  const request = boundedJiraReader(async (action, args) => {
    calls.push({ action, args });
    return { issues: [raw('APP-1')], nextPageToken: 'more' };
  }, { milliseconds: 1000, maxRequests: 1 });
  const graph = await readGraph(request, { projectKey: 'APP' });
  assert.equal(calls.length, 1);
  assert.equal(graph.releaseCount, 1);
  assert.equal(graph.limited, true);
  assert.equal(graph.budgetLimited, true);
  assert.equal(graph.baseLimited, true);
});

test('bounded dashboard graph retains authorized dependency edges and omits unread stubs', async () => {
  const request = boundedJiraReader(async (_, { jql }) => jql.startsWith('project')
    ? { issues: [raw('APP-1', [outward('EXT-1')])] }
    : { issues: [raw('EXT-1', [outward('EXT-2')])] },
  { milliseconds: 1000, maxRequests: 2 });
  const graph = await readGraph(request, { projectKey: 'APP' });
  assert.deepEqual(graph.nodes.map(({ key }) => key), ['APP-1', 'EXT-1']);
  assert.deepEqual(graph.edges, [['APP-1', 'EXT-1']]);
  assert.equal(graph.limited, true);
  assert.equal(graph.baseLimited, false);
});

test('a first-page deadline rejects instead of returning a false empty graph', async () => {
  const request = boundedJiraReader(() => new Promise(() => {}), { milliseconds: 10, maxRequests: 16 });
  await assert.rejects(readGraph(request, { projectKey: 'APP' }), /read budget was reached/);
});
