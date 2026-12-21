import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReleaseHistoryProgress, dashboardHistoricalIssueKeys, evidenceStatus } from '../src/dashboard/history.mjs';

test('a timeout-limited live graph scans only the first 18 prioritized history keys', () => {
  const keys = Array.from({ length: 27 }, (_, index) => 'KAN-' + (index + 1));
  assert.deepEqual(dashboardHistoricalIssueKeys(keys, { budgetLimited: true }), keys.slice(0, 18));
  assert.deepEqual(dashboardHistoricalIssueKeys(keys, {}), keys.slice(0, 18));
  assert.deepEqual(dashboardHistoricalIssueKeys(keys, { fixVersion: 'Named release' }), keys.slice(0, 24));
});

test('a finished preview does not stay scanning or certify unscanned history', () => {
  const records = [{ issueKey: 'KAN-1', scan: { riskLevel: 'LOW', jiraStatus: 'ok', confluenceStatus: 'ok', findings: [] } }];
  const progress = buildReleaseHistoryProgress(records, 27, 1, { finished: true });
  const status = evidenceStatus({ historicalRisk: progress, graph: { limited: true, budgetLimited: true } });
  assert.equal(status.state, 'partial');
  assert.equal(status.isComplete, false);
  assert.equal(status.coverageLabel, '1/27 scanned');
  assert.match(status.graphWarning, /Counts cover loaded issues only/);
});
