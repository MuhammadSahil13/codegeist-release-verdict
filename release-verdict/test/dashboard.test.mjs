import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoricalRiskContract,
  unavailableHistoricalRiskContract,
} from '../src/contracts/historical-risk.mjs';
import {
  buildReleaseHistoryProgress,
  prioritizeHistoricalIssueKeys,
  scanHistoricalIssuesInBatches,
} from '../src/dashboard/history.mjs';

const scan = (issueKey, riskLevel, overrides = {}) => ({
  issueKey,
  data: {
    issue: { summary: `${issueKey} summary` },
    riskLevel,
    headline: `${riskLevel} historical risk`,
    confluenceStatus: 'ok',
    teamworkGraph: { status: 'ready', errors: [] },
    findings: [],
    ...overrides,
  },
});

test('HistoricalRisk contract ranks real scan results and keeps the highest-risk issue', () => {
  const result = buildHistoricalRiskContract([
    scan('KAN-1', 'LOW'),
    scan('KAN-2', 'HIGH', { findings: [{ id: 'PAY-2', title: 'Prior rollback', severity: 'HIGH' }] }),
    scan('KAN-3', 'MEDIUM'),
  ], 3);

  assert.equal(result.contract, 'HistoricalRisk/v1');
  assert.equal(result.status, 'ready');
  assert.equal(result.highestRisk.issueKey, 'KAN-2');
  assert.equal(result.highestRisk.findingsCount, 1);
});

test('HistoricalRisk contract reports partial scans and unknown Confluence evidence', () => {
  const result = buildHistoricalRiskContract([
    scan('KAN-1', 'LOW', { confluenceStatus: 'unavailable (HTTP 403)' }),
    { issueKey: 'KAN-2', error: 'Jira request failed.' },
  ], 2);

  assert.equal(result.status, 'partial');
  assert.equal(result.highestRisk.riskLevel, 'UNKNOWN');
  assert.equal(result.failedCount, 1);
});

test('HistoricalRisk contract does not report low risk when Jira history search failed', () => {
  const result = buildHistoricalRiskContract([
    scan('KAN-3', 'LOW'),
    scan('KAN-4', 'LOW', { jiraStatus: 'unavailable (HTTP 403)' }),
  ], 2);

  assert.equal(result.status, 'partial');
  assert.equal(result.highestRisk.riskLevel, 'UNKNOWN');
  assert.equal(result.highestRisk.issueKey, 'KAN-4');
  assert.equal(result.highestRisk.jiraStatus, 'unavailable (HTTP 403)');
});

test('HistoricalRisk marks source failures partial with scanned and total counts', () => {
  const result = buildHistoricalRiskContract([
    scan('KAN-1', 'UNKNOWN', { confluenceStatus: 'unavailable (HTTP 403)' }),
  ], 1);
  assert.equal(result.status, 'partial');
  assert.equal(result.scannedCount, 1);
  assert.equal(result.requestedCount, 1);
});

test('HistoricalRisk keeps optional Teamwork Graph status separate from source completeness', () => {
  const result = buildHistoricalRiskContract([
    scan('KAN-5', 'LOW', {
      teamworkGraph: { status: 'partial', sourceCount: 2, errors: ['No graph rows returned.'] },
    }),
  ], 1);

  assert.equal(result.status, 'ready');
  assert.equal(result.highestRisk.riskLevel, 'LOW');
  assert.equal(result.teamworkGraphSourceCount, 2);
  assert.deepEqual(result.teamworkGraphErrors, ['No graph rows returned.']);
});

test('release scan progress preserves full match counts and stays loading until all chunks finish', () => {
  const contract = buildReleaseHistoryProgress([{
    issueKey: 'KAN-1',
    scan: {
      summary: 'Checkout',
      riskLevel: 'HIGH',
      findingsCount: 7,
      findings: [{ id: 'PAY-1' }, { id: 'PAY-2' }, { id: 'PAY-3' }],
      jiraStatus: 'ok',
      confluenceStatus: 'ok',
      teamworkGraphStatus: 'unavailable',
    },
  }], 27, 1);

  assert.equal(contract.status, 'scanning');
  assert.equal(contract.processedCount, 1);
  assert.equal(contract.requestedCount, 27);
  assert.equal(contract.scannedCount, 1);
  assert.equal(contract.highestRisk.findingsCount, 7);
});

test('release history requests scan all 27 issues in bounded batches and reuse per-issue cache', async () => {
  const keys = Array.from({ length: 27 }, (_, index) => `KAN-${index + 1}`);
  const cache = new Map();
  const progress = [];
  let active = 0;
  let maximumActive = 0;
  let calls = 0;
  const scanIssue = async (issueKey) => {
    calls += 1;
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    await new Promise((resolve) => setTimeout(resolve, 1));
    active -= 1;
    return { scan: { issueKey, riskLevel: 'LOW' } };
  };

  const records = await scanHistoricalIssuesInBatches(keys, {
    cache,
    scanIssue,
    onProgress: (completed) => progress.push(completed.length),
  });
  assert.equal(records.length, 27);
  assert.equal(calls, 27);
  assert.ok(maximumActive <= 3);
  assert.deepEqual(progress, [0, 3, 6, 9, 12, 15, 18, 21, 24, 27]);

  const cached = await scanHistoricalIssuesInBatches(keys, { cache, scanIssue });
  assert.equal(cached.length, 27);
  assert.equal(calls, 27);
});

test('historical scan prioritizes cached high risks, late blockers, then high Jira priority', () => {
  const order = prioritizeHistoricalIssueKeys(['KAN-1', 'KAN-2', 'KAN-3', 'KAN-4'], {
    items: [{ key: 'KAN-3', priority: 'Highest' }],
    findings: {
      activeBlockers: [{ key: 'KAN-2' }],
      lateIssues: [{ key: 'KAN-2' }],
      blockedItems: [],
      bufferedItems: [],
    },
  }, new Map([['KAN-4', { scan: { riskLevel: 'HIGH' } }]]));
  assert.deepEqual(order, ['KAN-4', 'KAN-2', 'KAN-3', 'KAN-1']);
});

test('HistoricalRisk contract exposes a graceful unavailable stub', () => {
  const result = unavailableHistoricalRiskContract('Provider is not ready.', 2);

  assert.equal(result.status, 'unavailable');
  assert.equal(result.scannedCount, 0);
  assert.equal(result.errors[0].message, 'Provider is not ready.');
});
