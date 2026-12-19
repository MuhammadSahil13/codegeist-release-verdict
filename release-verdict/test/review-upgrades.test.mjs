import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScheduleCompressionPlan,
  computeBlastRadius,
  rankStoriesByImpact,
  summarizeSimulationTradeoff,
} from '../src/blast-radius/graph.mjs';

const sampleGraph = {
  projectKey: 'MOBL',
  fixVersion: 'Shopping App v2.0',
  releaseDate: '2026-12-18',
  computedAt: '2026-12-16T00:00:00Z',
  today: '2026-12-16',
  nodes: [
    { key: 'MOBL-1', summary: 'Payment API', assignee: 'Ravi', ownerId: '1', status: 'In Progress', priority: 'High', done: false, plannedDate: '2026-12-14', remainingDays: 0, groups: [], inRelease: true },
    { key: 'MOBL-2', summary: 'Checkout testing', assignee: 'Meena', ownerId: '2', status: 'To Do', priority: 'High', done: false, plannedDate: '2026-12-17', remainingDays: 0, groups: [], inRelease: true },
    { key: 'MOBL-3', summary: 'Friday sale announcement', assignee: 'Mitch', ownerId: '3', status: 'To Do', priority: 'Low', done: false, plannedDate: '2026-12-19', remainingDays: 0, groups: [], inRelease: true },
    { key: 'MOBL-4', summary: 'Standalone icon tweak', assignee: 'Sam', ownerId: '4', status: 'To Do', priority: 'Low', done: false, plannedDate: '2026-12-18', remainingDays: 0, groups: [], inRelease: true },
  ],
  edges: [['MOBL-1', 'MOBL-2'], ['MOBL-2', 'MOBL-3']],
};

test('compressedWindow warning is attached to buffered downstream tickets', () => {
  const blast = computeBlastRadius(sampleGraph);
  const checkout = blast.items.find((i) => i.key === 'MOBL-2');
  assert.equal(checkout.state, 'buffered');
  assert.ok(checkout.compressedWindow);
  assert.equal(checkout.compressedWindow.shrunkByDays, 2);
  assert.match(checkout.compressedWindow.warning, /2026-12-17/);
});

test('summarizeSimulationTradeoff reports priority breakdown for What-if slip', () => {
  const live = computeBlastRadius(sampleGraph);
  const sim = computeBlastRadius(sampleGraph, { key: 'MOBL-1', days: 4 });
  const tradeoff = summarizeSimulationTradeoff(live, sim, 'MOBL-1', 4);
  assert.equal(tradeoff.pushedCount, 2);
  assert.equal(tradeoff.highPriorityCount, 1);
  assert.equal(tradeoff.lowPriorityCount, 1);
  assert.equal(tradeoff.safeToDelay, false);
  assert.match(tradeoff.headline, /1 High-Priority/);
});

test('rankStoriesByImpact puts highest downstream-count blockers first', () => {
  const blast = computeBlastRadius(sampleGraph);
  const ranked = rankStoriesByImpact(blast);
  assert.equal(ranked[0].key, 'MOBL-1');
  assert.equal(ranked[0].impactTier, 'MAIN');
  assert.equal(ranked[0].downstreamCount, 2);
  assert.equal(ranked[ranked.length - 1].impactTier, 'STANDALONE');
});

test('buildScheduleCompressionPlan proposes due-date compression when blockers slip', () => {
  const blast = computeBlastRadius(sampleGraph);
  const plan = buildScheduleCompressionPlan(blast);
  assert.ok(plan);
  assert.ok(plan.proposedUpdates.length >= 1);
  assert.match(plan.recommendation, /Shall we proceed/i);
});
