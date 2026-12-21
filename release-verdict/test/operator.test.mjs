import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { advisorSurface, operatorTrace } from '../src/dashboard/operator.mjs';

test('every dashboard surface has a contextual Advisor entry', () => {
  assert.deepEqual(['', 'butterfly', 'ghost', 'courtroom', 'judge-tools'].map((panel) =>
    advisorSurface(panel).tab), ['readiness', 'blockers', 'history', 'verdict', 'setup']);
  assert.equal(advisorSurface('unknown').label, 'Home');
  const dashboard = readFileSync(new URL('../src/frontend/dashboard.jsx', import.meta.url), 'utf8');
  assert.equal(dashboard.match(/<AdvisorPanel /g)?.length, 1);
  assert.match(dashboard, /<AdvisorPanel visible={isAdvisorVisible} sourcePanel={activePanel}/);
  assert.match(dashboard, /onClick=\{\(\) => setAdvisorPinned/);
});

test('operator trace reflects loading, incomplete evidence and a real saved page', () => {
  const verdict = { status: 'saved', url: 'https://demo.atlassian.net/wiki/pages/9' };
  const waiting = operatorTrace({ loading: true, verdict });
  assert.equal(waiting.finished, false);
  assert.ok(waiting.steps.every((step) => step.state === 'Checking'));
  const graph = { partial: false }, blast = { cycles: [] };
  const completed = operatorTrace({ graph, blast, verdict, evidence: { state: 'complete', coverageLabel: '20/20 scanned' } });
  assert.equal(completed.finished, true);
  assert.equal(completed.partial, false);
  assert.deepEqual(completed.steps.map((step) => step.state), ['Checked', 'Checked', 'Found']);
  assert.equal(completed.steps[1].detail, '20/20 scanned');
  const partial = operatorTrace({ graph: { limited: true }, blast, verdict: { status: 'saved' }, evidence: { state: 'partial' } });
  assert.equal(partial.finished, true);
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.steps.map((step) => step.state), ['Partial', 'Partial', 'Unavailable']);
  assert.equal(operatorTrace({ error: 'unavailable' }).partial, true);
});

test('declining UI confirmation never calls the write paths', () => {
  const dashboard = readFileSync(new URL('../src/frontend/dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /setSeedPreview\(null\); onDeclined\?\.\(\); \}\}>Decline/);
  assert.match(dashboard, /setConfirmation\(null\);\s+onDeclined\?\.\(\);\s+\}\}>Decline/);
});
