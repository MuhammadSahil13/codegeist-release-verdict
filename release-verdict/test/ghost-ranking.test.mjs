import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMatch } from '../src/resolvers/ghost-matching.mjs';

test('specific double-charge rollback evidence outranks weak payment overlap', () => {
  const keywords = ['one', 'click', 'payment'];
  const incident = analyzeMatch(
    'March Incident: One-Click Payment Double Charge and Rollback. Regression test required.',
    keywords,
  );
  const weak = analyzeMatch('Payment service API configuration notes.', keywords);

  assert.ok(incident.score > weak.score);
  assert.ok(incident.matchedRisks.includes('double'));
  assert.ok(incident.matchedRisks.includes('rollback'));
});
