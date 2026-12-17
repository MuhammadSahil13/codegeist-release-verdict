import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourtroomCases, escapeXml, validSpaceKey } from '../src/courtroom/logic.mjs';

test('release brief weighs completed work, active blockers, and historical risk', () => {
  const cases = buildCourtroomCases({
    graph: {
      projectKey: 'APP',
      fixVersion: 'Version 2.0',
      nodes: [
        { inRelease: true, done: true },
        { inRelease: true, done: false },
        { inRelease: false, done: false },
      ],
    },
    blast: {
      findings: {
        activeBlockers: [{ key: 'APP-1', daysLate: 2, blocks: ['APP-2'] }],
        blockedItems: [{ key: 'APP-2' }],
      },
    },
    history: {
      jiraFindings: [{ severity: 'HIGH' }],
      confluenceFindings: [{ severity: 'MEDIUM' }],
      confluenceStatus: 'ok',
    },
  });

  assert.equal(cases.releaseCount, 2);
  assert.equal(cases.doneCount, 1);
  assert.equal(cases.riskLevel, 'HIGH');
  assert.match(cases.dontShipCase[0], /APP-1 is 2 day\(s\) late/);
  assert.match(cases.shipCase[0], /1 of 2/);
});

test('Confluence content escapes dynamic text and accepts only simple space keys', () => {
  assert.equal(escapeXml(`A & <B> "C"`), 'A &amp; &lt;B&gt; &quot;C&quot;');
  assert.equal(validSpaceKey('TEAM_1'), true);
  assert.equal(validSpaceKey('TEAM" OR type=page'), false);
});
