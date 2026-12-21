import test from 'node:test';
import assert from 'node:assert/strict';
import { blastPlainHeadline } from '../src/dashboard/presentation.mjs';

const graph = { projectKey: 'KAN' };
const findings = { activeBlockers: [{ key: 'KAN-1' }], blockedItems: [], bufferedItems: [{}], impliedReleaseDate: '2026-12-21' };
test('Blast calls buffered work buffered and does not promise a date when loops remain', () => {
  const summary = blastPlainHeadline({ findings, cycles: [['KAN-1', 'KAN-2', 'KAN-1']] }, graph);
  assert.match(summary, /1 overdue blocker · 0 projected-delay impacted issues; 1 buffer-absorbed issue; chain affects 0 downstream tickets/);
  assert.doesNotMatch(summary, /\.\./);
  assert.match(summary, /cannot be confirmed/);
  assert.doesNotMatch(summary, /2026-12-21/);
});
test('Blast shows a projected date only when dependency data is usable', () => {
  assert.match(blastPlainHeadline({ findings, cycles: [] }, graph), /Projected ship date: 2026-12-21/);
  assert.doesNotMatch(blastPlainHeadline({ findings, cycles: [] }, { ...graph, partial: true }), /2026-12-21/);
});
