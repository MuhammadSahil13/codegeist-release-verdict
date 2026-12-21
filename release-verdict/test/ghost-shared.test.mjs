import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeMatch, extractKeywords } from '@codegeist/ghost-core/analysis';
// Resolve the standalone re-export through this app's installed shared package.
const standaloneSource = readFileSync(
  new URL('../../apps/ghost-of-projects-past/src/ghost/analysis.mjs', import.meta.url), 'utf8',
);
const standaloneUrl = 'data:text/javascript;base64,' + Buffer.from(standaloneSource.replace(
  "'@codegeist/ghost-core/analysis'", JSON.stringify(import.meta.resolve('@codegeist/ghost-core/analysis')),
)).toString('base64');
const { analyzeMatch: standaloneAnalyzeMatch, extractKeywords: standaloneExtractKeywords } =
  await import(standaloneUrl);

test('integrated and standalone Ghost export the exact shared matcher contract', () => {
  assert.equal(standaloneAnalyzeMatch, analyzeMatch);
  assert.equal(standaloneExtractKeywords, extractKeywords);

  const keywords = extractKeywords('Checkout timeout', 'Duplicate charge during payment rollback');
  assert.deepEqual(keywords, ['checkout', 'timeout', 'duplicate', 'charge', 'during', 'payment', 'rollback']);
});

test('shared evidence snippets end at a word boundary with an ellipsis', () => {
  const text = `checkout ${'cart '.repeat(60)}timeout rollback after the payment service failed.`;
  const snippet = analyzeMatch(text, ['checkout', 'timeout']).snippet;
  assert.ok(snippet.length <= 220);
  assert.ok(snippet.endsWith('…'));
  assert.ok(text.includes(snippet.slice(0, -1)));
});
