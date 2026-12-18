import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveSearchTerms,
  evaluateHistoricalEntry,
  extractDocumentText,
  normalizeSearchTerms,
  summarizeRisk,
} from '../src/ghost/analysis.mjs';

test('extracts readable text from nested Jira document content', () => {
  const document = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Checkout timeout' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'duplicate charge' }] },
    ],
  };
  assert.equal(extractDocumentText(document), 'Checkout timeout duplicate charge');
});

test('derives useful terms while excluding issue boilerplate', () => {
  assert.deepEqual(
    deriveSearchTerms(['Fix checkout timeout', 'Duplicate charge during payment rollback']),
    ['checkout', 'timeout', 'duplicate', 'charge', 'during', 'payment', 'rollback'],
  );
});

test('normalizes Rovo search terms and caps the query terms', () => {
  assert.deepEqual(normalizeSearchTerms('Checkout failure, double charge'), [
    'checkout', 'failure', 'double', 'charge',
  ]);
  assert.equal(normalizeSearchTerms(Array.from({ length: 12 }, (_, index) => `term${index}`)).length, 10);
});

test('ignores unrelated history and ranks a matching rollback as high risk', () => {
  assert.equal(evaluateHistoricalEntry({
    source: 'JIRA',
    title: 'Unrelated profile change',
    text: 'The avatar image could not be resized.',
  }, ['checkout']), null);

  const finding = evaluateHistoricalEntry({
    source: 'JIRA',
    title: 'PAY-12: Checkout rollback after duplicate charge',
    text: 'A rollback was required after a duplicate charge.',
    url: 'https://example.atlassian.net/browse/PAY-12',
  }, ['checkout', 'charge']);

  assert.equal(finding.severity, 'HIGH');
  assert.deepEqual(finding.matchedRisks, ['rollback', 'charge', 'duplicate']);
});

test('marks incomplete Confluence searches as unknown rather than low risk', () => {
  assert.equal(summarizeRisk([], 'unavailable (HTTP 403)'), 'UNKNOWN');
  assert.equal(summarizeRisk([], 'ok'), 'LOW');
});
