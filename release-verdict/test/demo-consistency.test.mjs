import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEvidenceSnippet, compareSavedVerdict, savedVerdictDetails, isScopedVerdictTitle, releaseStoryRows, scopedIssueText } from '../src/dashboard/presentation.mjs';
import { operatorTrace } from '../src/dashboard/operator.mjs';
import { dashboardHistoricalIssueKeys, scanHistoricalIssuesInBatches } from '../src/dashboard/history.mjs';

test('demo verdict finder recognizes readable and legacy titles without mixing scopes', () => {
  const prefix = 'Release Verdict - PLAT - Shopping App v2.0 - ';
  assert.equal(isScopedVerdictTitle(prefix + '2026-12-21 18:00:00.023 UTC', 'PLAT', 'Shopping App v2.0'), true);
  assert.equal(isScopedVerdictTitle(prefix + '2026-12-21T18:00:00.023Z', 'PLAT', 'Shopping App v2.0'), true);
  assert.equal(isScopedVerdictTitle(prefix + '2026-12-21 18:00:00.023 UTC', 'PLAT', 'Shopping App'), false);
  assert.equal(isScopedVerdictTitle(prefix + 'other verdict notes', 'PLAT', 'Shopping App v2.0'), false);
});

test('feed snippets strip storage markup and decode visible text', () => {
  assert.equal(cleanEvidenceSnippet('&lt;p&gt;Retry&nbsp;payment&#33; /link&lt;/p&gt; <ac:link broken'), 'Retry payment!');
});

test('selected denominator excludes linked context and blockers are listed first', () => {
  const rows = releaseStoryRows(
    [{ key: 'PLAT-33513', inRelease: true }, { key: 'PLAT-33510', inRelease: false }, { key: 'PLAT-33511', inRelease: true }],
    [{ key: 'PLAT-33510' }, { key: 'PLAT-33511' }],
  );
  assert.deepEqual(rows.map(({ key, outsideSelection }) => [key, outsideSelection]),
    [['PLAT-33510', true], ['PLAT-33511', false], ['PLAT-33513', false]]);
  assert.match(scopedIssueText(0, 18, 20), /^0\/18 selected Jira issues Done\. Plus 2 linked issues/);
});

test('history sampling is bounded and selection ordering is preserved', () => {
  const keys = Array.from({ length: 1500 }, (_, i) => 'PLAT-' + i);
  assert.deepEqual(dashboardHistoricalIssueKeys(keys, {}), keys.slice(0, 18));
  assert.deepEqual(dashboardHistoricalIssueKeys(keys, { fixVersion: 'Alpha' }), keys.slice(0, 24));
  assert.deepEqual(dashboardHistoricalIssueKeys(keys.slice(0, 18), { fixVersion: 'Shopping App v2.0' }), keys.slice(0, 18));
});

test('guided review retains team and previous verdict gaps when the reads finish', () => {
  const out = operatorTrace({ graph: {}, blast: {}, teamStatus: 'unavailable',
    evidence: { state: 'complete', isComplete: true },
    quickCases: { doneCount: 0, releaseCount: 18, blockers: [{}, {}], highRiskCount: 2,
      actionPlan: { recommendedVerdict: 'Delay Release' } },
    verdict: { status: 'saved', url: 'https://example.com/verdict', decision: { label: 'Ship with Conditions' },
      snapshot: { doneCount: 0, releaseCount: 18, blockerCount: 2, highRiskCount: 1 } } });
  assert.deepEqual(out.steps.map(({ panel }) => panel), ['butterfly', 'ghost', 'courtroom']);
  assert.equal(out.finished, true);
  assert.equal(out.partial, true);
  assert.equal(out.gaps.length, 2);
});

test('a capped scan stops waiting on an unresponsive batch', async () => {
  const cache = new Map([['PLAT-1', { issueKey: 'PLAT-1', scan: { riskLevel: 'LOW' } }]]);
  const results = await scanHistoricalIssuesInBatches(['PLAT-1', 'PLAT-2'], {
    cache, scanIssue: () => new Promise(() => {}), maxDurationMs: 15,
  });
  assert.deepEqual(results.map(({ issueKey }) => issueKey), ['PLAT-1']);
});


test('a saved snapshot with one historical match parses despite Confluence markup', () => {
  const saved = savedVerdictDetails('<p class="published"><strong>Decision:</strong> <span>Ship with Conditions</span></p>'
    + '<p><strong>Snapshot:</strong>&nbsp;0 of 18 issues Done; 2 active blockers; <span>1 high-risk historical match.</span></p>'
    + '<p><strong>Target date or conditions:</strong> dely to monday</p>');
  assert.equal(saved.decision.label, 'Ship with Conditions');
  assert.equal(saved.targetDate, 'dely to monday');
  assert.deepEqual(saved.snapshot, { doneCount: 0, releaseCount: 18, blockerCount: 2, highRiskCount: 1 });
});

test('saved verdict comparison detects decision drift even if all counts match', () => {
  const saved = { status: 'saved', url: 'https://example.com/wiki/pages/1', decision: { label: 'Ship with Conditions' },
    snapshot: { doneCount: 0, releaseCount: 18, blockerCount: 2, highRiskCount: 1 } };
  const current = { doneCount: 0, releaseCount: 18, blockers: [{}, {}], highRiskCount: 1,
    actionPlan: { recommendedVerdict: 'Delay Release' } };
  assert.match(compareSavedVerdict(saved, current, true).title, /differs/);
  assert.match(compareSavedVerdict({ ...saved, snapshot: null }, current, true).title, /could not be compared/);
  assert.equal(compareSavedVerdict({ ...saved, decision: { label: 'Don’t Ship — Delay' } }, current, true), null);
});
