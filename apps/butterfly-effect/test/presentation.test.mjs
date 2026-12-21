import { blastScopeCounts } from '../src/blast-radius/presentation.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { displayState, summarizeBlastPresentation } from '../src/blast-radius/presentation.mjs';

const graph = { partial: false, limited: false };
const item = (key, state, extra = {}) => ({ key, state, done: false, assignee: key, ...extra });
const result = (extra = {}) => ({
  items: [item('APP-1', 'late'), item('APP-2', 'impacted'), item('APP-3', 'neutral', {
    absorbedSlack: 2, assignee: 'Unassigned',
  }), item('APP-4', 'neutral', { done: true, absorbedSlack: 5 })],
  cycles: [], uncertainReleaseDate: false, findings: { impliedReleaseDate: '2026-12-22' }, ...extra,
});

test('the standalone summary counts impacted and buffered cards separately', () => {
  const live = result();
  const summary = summarizeBlastPresentation(graph, live);
  assert.deepEqual(summary.late.map((x) => x.key), ['APP-1']);
  assert.deepEqual(summary.impacted.map((x) => x.key), ['APP-2']);
  assert.deepEqual(summary.buffered.map((x) => x.key), ['APP-3']);
  assert.equal(summary.unassigned, 1);
  assert.deepEqual(summary.owners, [{ name: 'APP-2', ticketKeys: ['APP-2'] }]);
  assert.equal(displayState(live.items[3]), 'neutral');
  assert.equal(live.items[2].state, 'neutral');
});

test('partial data, cycles, and unknown dates suppress a misleading projection', () => {
  assert.equal(summarizeBlastPresentation(graph, result()).projectedReleaseDate, '2026-12-22');
  for (const [input, calculated] of [
    [{ partial: true }, result()],
    [{ limited: true }, result()],
    [graph, result({ uncertainReleaseDate: true })],
    [graph, result({ cycles: [['APP-1', 'APP-2', 'APP-1']] })],
  ]) {
    const summary = summarizeBlastPresentation(input, calculated);
    assert.equal(summary.dateUncertain, true);
    assert.equal(summary.projectedReleaseDate, null);
  }
});

test('14 selected issues plus two linked issues have distinct denominators', () => {
  const nodes = Array.from({ length: 16 }, (_, i) => ({ inRelease: i < 14 }));
  assert.deepEqual(blastScopeCounts({ nodes, releaseCount: 14 }), { selected: 14, linkedContext: 2 });
});
