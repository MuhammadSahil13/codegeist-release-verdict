import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCourtroomCases,
  escapeXml,
  historicalFindingsForCourtroom,
  normalizeVersionId,
  validSpaceKey,
} from '../src/courtroom/logic.mjs';

test('release brief combines live blockers and historical risk evidence', () => {
  const cases = buildCourtroomCases({
    graph: {
      projectKey: 'KAN',
      fixVersion: null,
      nodes: [
        { key: 'KAN-1', summary: 'Payment API', inRelease: true, done: false },
        { key: 'KAN-4', summary: 'One-click payment', inRelease: true, done: false },
        { key: 'KAN-7', summary: 'Version 2.0', inRelease: false, done: false },
      ],
    },
    blast: {
      findings: {
        activeBlockers: [{ key: 'KAN-1', daysLate: 2, blocks: ['KAN-4'] }],
        blockedItems: [{ key: 'KAN-4' }],
      },
    },
    history: {
      jiraFindings: [],
      confluenceFindings: [{
        title: 'March double-charge rollback',
        severity: 'HIGH',
        source: 'CONFLUENCE',
        snippet: 'Duplicate payment charges required a rollback.',
        url: 'https://example.atlassian.net/wiki/spaces/OPS/pages/123',
      }],
      confluenceStatus: 'ok',
    },
  });

  assert.equal(cases.projectKey, 'KAN');
  assert.equal(cases.fixVersion, 'All project issues');
  assert.equal(cases.releaseCount, 2);
  assert.equal(cases.riskLevel, 'HIGH');
  assert.match(cases.dontShipCase.join(' '), /KAN-1 is 2 days late/);
  assert.match(cases.dontShipCase.join(' '), /March double-charge rollback/);
  assert.match(cases.caveats.join(' '), /Automated test and QA results are not available/);
  assert.ok(!cases.shipCase.some((item) => /overdue|historical risk/i.test(item)));
  assert.ok(cases.dontShipCase.some((item) => /overdue|historical risk/i.test(item)));
});

test('compressed-window issues are surfaced as schedule pressure in Don\'t Ship, not Ship', () => {
  const cases = buildCourtroomCases({
    graph: {
      projectKey: 'KAN',
      fixVersion: 'v2',
      nodes: [{ key: 'KAN-2', summary: 'Buffered task', inRelease: true, done: false }],
    },
    blast: {
      items: [{ key: 'KAN-2', summary: 'Buffered task', inRelease: true, done: false, downstreamCount: 0, daysLate: 0, priority: 'Medium', state: 'buffered', plannedDate: '2026-12-18', upstream: [], downstream: [] }],
      findings: {
        activeBlockers: [],
        blockedItems: [],
        bufferedItems: [{ key: 'KAN-2', absorbedSlack: 2 }],
      },
    },
    history: {
      jiraFindings: [],
      confluenceFindings: [],
      confluenceStatus: 'ok',
      coverage: { scanned: 1, requested: 1 },
    },
  });
  assert.ok(cases.dontShipCase.some((item) => /compressed working window/i.test(item)));
  assert.equal(cases.blockedItems.length, 0);
  assert.ok(!cases.shipCase.some((item) => /buffer|absorbed/i.test(item)));
  assert.ok(cases.actionPlan.oneLineRecommendation.length > 0);
});

test('Confluence finding contract preserves Jira and page sources', () => {
  const history = historicalFindingsForCourtroom({
    status: 'ready',
    scans: [{
      issueKey: 'KAN-4',
      findings: [
        { id: 'KAN-1', source: 'JIRA', title: 'KAN-1 incident' },
        { id: '123', source: 'CONFLUENCE', title: 'Rollback' },
      ],
    }, {
      issueKey: 'KAN-7',
      findings: [
        { id: 'KAN-1-duplicate', source: 'JIRA', title: 'KAN-1 incident' },
        { id: '123', source: 'CONFLUENCE', title: 'Rollback', severity: 'HIGH' },
      ],
    }],
  });

  assert.equal(history.jiraFindings.length, 1);
  assert.equal(history.jiraFindings[0].issueKey, 'KAN-4');
  assert.equal(history.confluenceFindings.length, 1);
  assert.equal(history.confluenceFindings[0].issueKey, 'KAN-7');
  assert.equal(history.confluenceFindings[0].source, 'CONFLUENCE');
  assert.equal(history.confluenceStatus, 'ok');
});

test('input helpers reject unsafe release and Confluence identifiers', () => {
  assert.equal(normalizeVersionId(''), '');
  assert.equal(normalizeVersionId(123), '123');
  assert.throws(() => normalizeVersionId('1 OR project=OTHER'));
  assert.equal(validSpaceKey('TEAM_1'), true);
  assert.equal(validSpaceKey('~71202082832F'), true);
  assert.equal(validSpaceKey('TEAM" OR type=page'), false);
  assert.equal(escapeXml('A & <B>'), 'A &amp; &lt;B&gt;');
});
