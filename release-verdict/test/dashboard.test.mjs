import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoricalRiskContract,
  unavailableHistoricalRiskContract,
} from '../src/contracts/historical-risk.mjs';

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

test('HistoricalRisk contract keeps low risk unknown when Teamwork Graph is partial', () => {
  const result = buildHistoricalRiskContract([
    scan('KAN-5', 'LOW', {
      teamworkGraph: { status: 'partial', sourceCount: 2, errors: ['No graph rows returned.'] },
    }),
  ], 1);

  assert.equal(result.status, 'partial');
  assert.equal(result.highestRisk.riskLevel, 'UNKNOWN');
  assert.equal(result.teamworkGraphSourceCount, 2);
  assert.deepEqual(result.teamworkGraphErrors, ['No graph rows returned.']);
});

test('HistoricalRisk contract exposes a graceful unavailable stub', () => {
  const result = unavailableHistoricalRiskContract('Provider is not ready.', 2);

  assert.equal(result.status, 'unavailable');
  assert.equal(result.scannedCount, 0);
  assert.equal(result.errors[0].message, 'Provider is not ready.');
});
