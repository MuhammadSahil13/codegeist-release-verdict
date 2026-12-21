
import test from 'node:test';
import assert from 'node:assert/strict';
import { pastRiskTicketRows } from '../../packages/ghost-core/labels.mjs';
import { buildHistoricalRiskContract } from '../src/contracts/historical-risk.mjs';

test('Past Risks keeps a shared March incident on both tickets but separates current links', () => {
  const march = { id: 295127, source: 'CONFLUENCE', severity: 'HIGH', title: 'March incident' };
  const current = { id: 'SHOP-11', source: 'JIRA', severity: 'LOW', title: 'Checkout' };
  const row = (issueKey, source) => ({ issueKey, riskLevel: 'HIGH', findings: source });
  const rows = pastRiskTicketRows([
    row('SHOP-13', [{ ...march, snippet: 'Via upstream blocker SHOP-11' }, current]),
    row('SHOP-11', [march, march]),
    { ...row('SHOP-2', []), riskLevel: 'LOW' },
  ], ['SHOP-13', 'SHOP-11', 'SHOP-2']);
  assert.deepEqual(rows.map(({ issueKey }) => issueKey), ['SHOP-11', 'SHOP-13', 'SHOP-2']);
  assert.deepEqual(rows.slice(0, 2).map(({ historicalSourceCount }) => historicalSourceCount), [1, 1]);
  assert.match(rows[1].historicalSources[0].snippet, /Via upstream/);
  assert.deepEqual(rows[1].currentReleaseLinks.map(({ key }) => key), ['SHOP-11']);
});

test('historical contract retains bounded findings, links, and confirmed mitigation state', () => {
  const findings = ['1', '2', '3', '4'].map((id) => ({ id, source: 'CONFLUENCE', severity: 'HIGH' }));
  const mitigation = { acknowledged: true, note: 'Tested retries' };
  const currentReleaseLinks = [{ key: 'SHOP-2', title: 'Checkout' }];
  const result = buildHistoricalRiskContract([{ issueKey: 'SHOP-3', data: {
    findings, riskLevel: 'HIGH', jiraStatus: 'ok', confluenceStatus: 'ok', mitigation, currentReleaseLinks,
  } }], 1);
  assert.equal(result.scans[0].findings.length, 4);
  assert.deepEqual(result.scans[0].mitigation, mitigation);
  assert.deepEqual(result.scans[0].currentReleaseLinks, currentReleaseLinks);
});
