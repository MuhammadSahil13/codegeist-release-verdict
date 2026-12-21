import test from 'node:test';
import assert from 'node:assert/strict';
import { recoveryExplanation } from '../src/blast-radius/recovery-copy.mjs';
const result = (impliedReleaseDate) => ({ findings: { impliedReleaseDate } });
test('what-if recovery names the Jira target but never claims it was restored', () => {
  const text = recoveryExplanation(result('2026-12-21'), result('2026-12-24'), { releaseDate: '2026-12-22' }, false);
  assert.match(text, /2026-12-21 live.*2026-12-24/);
  assert.match(text, /recover the Jira target of 2026-12-22/);
  assert.match(text, /confirm capacity/);
});
test('missing and incomplete schedules withhold recovery estimates', () => {
  assert.match(recoveryExplanation(result(null), result(null), {}, false), /unavailable/);
  assert.match(recoveryExplanation(result('2026-12-21'), result('2026-12-24'), {}, true), /unavailable/);
});
test('an unchanged projection does not promise actual schedule recovery', () => {
  assert.match(recoveryExplanation(result('2026-12-21'), result('2026-12-21'), {}, false), /still projects 2026-12-21/);
});
