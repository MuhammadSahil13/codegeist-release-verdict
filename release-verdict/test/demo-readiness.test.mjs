import test from 'node:test';
import assert from 'node:assert/strict';
import { projectedShipDate, verifiedVerdictState, verdictDecisionLabel } from '../src/dashboard/presentation.mjs';
import { historyCoverage, scanAgentHistory } from '../src/dashboard/history.mjs';

test('only verified verdict links update shared saved state', () => {
  const page = { title: 'Release Verdict', pageUrl: 'https://demo.atlassian.net/wiki/pages/10' };
  assert.equal(verifiedVerdictState({ ...page, verified: false }), null);
  assert.equal(verifiedVerdictState({ verified: true }), null);
  assert.equal(verifiedVerdictState({ ...page, verified: true }).url, page.pageUrl);
  assert.equal(verdictDecisionLabel('Approve Release'), 'Ship');
  assert.equal(verdictDecisionLabel('Delay Release'), "Don't Ship — Delay");
});

test('a partial dependency graph or uncertain timeline never shows a projected date', () => {
  const blast = { cycles: [], findings: { impliedReleaseDate: '2026-12-22' } };
  assert.equal(projectedShipDate({}, blast), '2026-12-22');
  assert.equal(projectedShipDate({ limited: true }, blast), null);
  assert.equal(projectedShipDate({}, { ...blast, cycles: [['PLAT-1']] }), null);
  assert.equal(projectedShipDate({}, { ...blast, uncertainReleaseDate: true }), null);
});

test('Agent scan covers all 20 demo issues when sources respond and caps larger scans', async () => {
  const keys = Array.from({ length: 21 }, (_, index) => 'PLAT-' + (index + 1));
  const scan = async (slice) => ({ status: 'ready', scannedCount: slice.length, scans: slice });
  assert.deepEqual(historyCoverage(await scanAgentHistory(keys.slice(0, 20), scan), 20),
    { scannedCount: 20, requestedCount: 20, complete: true });
  assert.deepEqual(historyCoverage(await scanAgentHistory(keys, scan), 21),
    { scannedCount: 20, requestedCount: 21, complete: false });
  let calls = 0;
  const partial = await scanAgentHistory(keys, async (slice) => {
    if (++calls === 2) return new Promise(() => {});
    return scan(slice);
  }, { milliseconds: 20 });
  assert.equal(calls, 2);
  assert.deepEqual(historyCoverage(partial, 21), { scannedCount: 3, requestedCount: 21, complete: false });
});
