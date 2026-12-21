import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertReviewedVerdictSnapshot,
  buildCourtroomCases,
  buildVerdictSnapshotRecord,
  escapeXml,
  historicalFindingsForCourtroom,
  normalizeVersionId,
  normalizeVerdictTarget,
  reviewedVerdictScope,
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
        { id: 'KAN-1', source: 'JIRA', title: 'KAN-1 incident' },
        { id: 'KAN-4', source: 'JIRA', title: 'Currently selected' },
        { id: '987', source: 'CONFLUENCE', title: 'Rollback', severity: 'MEDIUM' },
        { id: '123', source: 'CONFLUENCE', title: 'Rollback', severity: 'HIGH' },
      ],
    }],
  });

  assert.equal(history.jiraFindings.length, 1);
  assert.equal(history.jiraFindings[0].issueKey, 'KAN-4');
  assert.equal(history.confluenceFindings.length, 2);
  const shared = history.confluenceFindings.find(({ id }) => id === '123');
  assert.deepEqual(shared.matchedIssueKeys, ['KAN-4', 'KAN-7']);
  assert.equal(shared.severity, 'HIGH');
  assert.ok(history.confluenceFindings.some(({ id }) => id === '987'));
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

test('verdict readback requires the exact page, space, title and contents', async () => {
  const { matchesPublishedVerdict } = await import('../src/courtroom/logic.mjs');
  const expected = { id: '123', spaceId: '4', title: 'Verdict', body: '<p>Delay</p>' };
  const saved = { ...expected, status: 'current', body: { storage: { value: expected.body } } };
  assert.equal(matchesPublishedVerdict(saved, expected), true);
  for (const variant of [null, { ...saved, id: '99' }, { ...saved, spaceId: '8' },
    { ...saved, title: 'Other' }, { ...saved, status: 'draft' }, { ...saved, body: {} }]) {
    assert.equal(matchesPublishedVerdict(variant, expected), false);
  }
});

test('managed verdict changes only exact reviewed fields and rejects stale or foreign pages', async () => {
  const { buildVerdictUpdate, assertReviewedVerdict, managedMarker } = await import('../src/courtroom/verdict-update.mjs');
  const app = 'Release Verdict';
  const input = { pageId: '987', projectKey: 'KAN', releaseName: 'Shopping & QA', spaceKey: 'SD',
    verdict: 'Delay Release', targetDate: 'Delay to Monday', rationale: 'Risk < high' };
  const body = managedMarker(app, 'KAN', 'Shopping &amp; QA', 'SD')
    + '<p><strong>Decision:</strong> Approve Release</p><p><strong>Target date or conditions:</strong> Not specified</p>'
    + '<p><strong>Rationale:</strong> Safe &amp; ready</p><h2>Evidence</h2><p>Keep me exactly.</p>';
  const page = { id: '987', spaceId: '10', title: 'Release Verdict - KAN - Shopping & QA - 2026-12-21',
    status: 'current', version: { number: 9 }, body: { storage: { value: body } } };
  const { preview, updatedBody } = buildVerdictUpdate({ app, page, spaceId: '10', input });
  assert.equal(preview.before.rationale, 'Safe & ready');
  assert.equal(preview.after.rationale, 'Risk < high');
  assert.match(updatedBody, /Risk &lt; high/);
  assert.ok(updatedBody.endsWith('<h2>Evidence</h2><p>Keep me exactly.</p>'));
  assert.doesNotThrow(() => assertReviewedVerdict(preview, preview));
  assert.throws(() => assertReviewedVerdict(preview, { ...preview, version: 10 }), /changed since review/);
  assert.throws(() => assertReviewedVerdict(preview, { ...preview, after: { ...preview.after, rationale: 'Unreviewed' } }), /changed since review/);
  assert.throws(() => buildVerdictUpdate({ app, page, spaceId: '11', input }), /not a managed verdict/);
  assert.throws(() => buildVerdictUpdate({ app, page, spaceId: '10', input: { ...input, releaseName: 'Other' } }), /not a managed verdict/);
  assert.throws(() => buildVerdictUpdate({ app, page: { ...page, body: { storage: { value: body.replace(/^<p>.*?<\/p>/, '') } } }, spaceId: '10', input }), /not a managed verdict/);
  assert.throws(() => buildVerdictUpdate({ app, page, spaceId: '10', input: { ...input, ...preview.before } }), /No verdict changes/);
});

test('new verdict record uses one live snapshot for decision, counts, rationale and blocker list', () => {
  const releaseNodes = Array.from({ length: 18 }, (_, index) => ({
    key: `PLAT-${index + 1}`, summary: `Release story ${index + 1}`, inRelease: true, done: false,
  }));
  const snapshot = {
    versionId: '10123',
    graph: {
      projectKey: 'PLAT', fixVersion: 'Shopping App v2.0',
      nodes: [...releaseNodes, {
        key: 'PLAT-33510', summary: 'Payment API dependency', inRelease: false, done: false,
      }],
    },
    blast: {
      items: [],
      findings: {
        activeBlockers: [
          { key: 'PLAT-33510', summary: 'Payment API dependency', daysLate: 2, blocks: ['PLAT-1'] },
          { key: 'PLAT-33511', summary: 'Unreadable upstream dependency', daysLate: 1, blocks: ['PLAT-2'] },
        ],
        blockedItems: [], bufferedItems: [], chainDownstreamTicketKeys: ['PLAT-1', 'PLAT-2'],
      },
    },
    history: {
      jiraFindings: [{ id: 'incident-1', source: 'JIRA', severity: 'HIGH', title: 'Incident one' }],
      confluenceFindings: [{ id: 'incident-2', source: 'CONFLUENCE', severity: 'HIGH', title: 'Incident two' }],
      confluenceStatus: 'ok', coverage: { scanned: 18, requested: 18 },
    },
  };
  snapshot.cases = buildCourtroomCases(snapshot);
  const record = buildVerdictSnapshotRecord(snapshot, {
    spaceKey: 'SD', targetDate: 'delay to monday', rationale: 'Waiting for owners to confirm.',
  });

  assert.equal(record.decision.value, 'Delay Release');
  assert.equal(record.decision.label, "Don't Ship — Delay");
  assert.equal(record.targetDate, 'Delay to Monday');
  assert.deepEqual(record.counts, { doneCount: 0, releaseCount: 18, blockerCount: 2, highRiskCount: 2 });
  assert.equal(record.rationale, 'Live snapshot: 0/18 Done; 2 active blockers; 2 high-risk historical matches.');
  assert.match(record.impactSummary, /0 projected-delay impacted issues; 0 buffer-absorbed issues; chain affects 2 downstream tickets/);
  assert.match(record.issues.find((issue) => issue.key === 'PLAT-33510').scope, /Outside selected release; active blocker/);
  assert.match(record.issues.find((issue) => issue.key === 'PLAT-33511').scope, /Excluded from selected release list/);
  assert.doesNotThrow(() => assertReviewedVerdictSnapshot(record, record));
  assert.equal(record.versionId, '10123');
  assert.deepEqual(reviewedVerdictScope(record, 'PLAT', '10123'), { projectKey: 'PLAT', versionId: '10123' });
  assert.throws(() => reviewedVerdictScope(record, 'PLAT', undefined), /fresh verdict/);
  assert.throws(() => reviewedVerdictScope(record, 'PLAT', ''), /release changed/);
  assert.throws(() => reviewedVerdictScope(record, 'OTHER', '10123'), /release changed/);
  const otherId = buildVerdictSnapshotRecord({ ...snapshot, versionId: '10124' }, {
    spaceKey: 'SD', targetDate: 'Delay to Monday', rationale: 'Waiting for owners to confirm.',
  });
  assert.throws(() => assertReviewedVerdictSnapshot(record, otherId), /changed/);

  const changedEvidence = { ...snapshot, history: { ...snapshot.history, jiraFindings: [
    { ...snapshot.history.jiraFindings[0], snippet: 'New details despite unchanged counts' },
  ] } };
  assert.throws(() => assertReviewedVerdictSnapshot(record, buildVerdictSnapshotRecord(changedEvidence, {
    spaceKey: 'SD', targetDate: 'Delay to Monday', rationale: 'Waiting for owners to confirm.',
  })), /changed/);

  const changedSnapshot = {
    ...snapshot,
    blast: { ...snapshot.blast, findings: { ...snapshot.blast.findings, activeBlockers: snapshot.blast.findings.activeBlockers.slice(0, 1) } },
  };
  changedSnapshot.cases = buildCourtroomCases(changedSnapshot);
  const changed = buildVerdictSnapshotRecord(changedSnapshot, {
    spaceKey: 'SD', targetDate: 'Delay to Monday', rationale: 'Waiting for owners to confirm.',
  });
  assert.throws(() => assertReviewedVerdictSnapshot(record, changed), /changed/);
});

test('delay targets reject typos and decision overrides need an explicit reviewed opt-in', () => {
  assert.throws(() => normalizeVerdictTarget('dely to monday', 'Delay Release'), /Delay to Monday/);
  assert.equal(normalizeVerdictTarget('  delay to monday ', 'Delay Release'), 'Delay to Monday');
  const snapshot = {
    graph: { projectKey: 'PLAT', fixVersion: 'v2', nodes: [{ key: 'PLAT-1', summary: 'Ready', inRelease: true, done: true }] },
    blast: { items: [], findings: { activeBlockers: [], blockedItems: [], bufferedItems: [] } },
    history: { jiraFindings: [], confluenceFindings: [], confluenceStatus: 'ok', coverage: { scanned: 1, requested: 1 } },
  };
  snapshot.cases = buildCourtroomCases(snapshot);
  assert.throws(() => buildVerdictSnapshotRecord(snapshot, {
    verdict: 'Delay Release', targetDate: 'Delay to Monday', spaceKey: 'SD',
  }), /explicit override/);
  assert.equal(buildVerdictSnapshotRecord(snapshot, {
    verdict: 'Delay Release', targetDate: 'Delay to Monday', spaceKey: 'SD', overrideRecommendation: true,
  }).decision.overridesRecommendation, true);
});

test('Confluence update fixture checks draft, next version, conflict, and actual readback', async () => {
  const { persistReviewedVerdict } = await import('../src/courtroom/verdict-update.mjs');
  const current = { pageId: '8', title: 'Review', version: 3 };
  const updatedBody = '<p>Delay</p>';
  let writes = 0;
  const fixture = {
    current, updatedBody, spaceId: '4',
    requestDraft: async () => ({ status: 404 }),
    writePage: async (body) => {
      writes++;
      assert.deepEqual(body, { id: '8', title: 'Review', status: 'current',
        body: { representation: 'storage', value: updatedBody }, version: { number: 4 } });
      return { ok: true };
    },
    readPage: async () => ({ ok: true, json: async () => ({ id: '8', title: 'Review', spaceId: '4',
      status: 'current', version: { number: 4 }, body: { storage: { value: updatedBody } } }) }),
  };
  await assert.rejects(persistReviewedVerdict({ ...fixture, requestDraft: async () => ({ status: 200 }) }), /active draft/);
  await assert.rejects(persistReviewedVerdict({ ...fixture, requestDraft: async () => ({ status: 403 }) }), /could not be ruled out/);
  assert.equal(writes, 0);
  await assert.rejects(persistReviewedVerdict({ ...fixture, writePage: async () => ({ status: 409 }) }), /page changed/);
  assert.deepEqual(await persistReviewedVerdict(fixture), { verified: true, version: 4 });
  assert.deepEqual(await persistReviewedVerdict({ ...fixture, readPage: async () => ({ ok: false }) }), { verified: false, version: 4 });
  assert.equal(writes, 2);
});

test('Courtroom only prefers a matching accessible project space or the sole shared space', async () => {
  const { preferredCourtroomSpaceKey, verdictPageTitle } = await import('../src/courtroom/logic.mjs');
  const spaces = [{ key: '~personal', type: 'personal' }, { key: 'SD', type: 'global' }, { key: 'PLAT', type: 'global' }];
  assert.equal(preferredCourtroomSpaceKey(spaces, 'plat'), 'PLAT');
  assert.equal(preferredCourtroomSpaceKey(spaces, 'KAN'), '');
  assert.equal(preferredCourtroomSpaceKey(spaces.slice(0, 2), 'KAN'), 'SD');
  assert.equal(preferredCourtroomSpaceKey(spaces.slice(0, 1), 'KAN'), '');
  assert.equal(verdictPageTitle('PLAT', 'Shopping App v2.0', '2026-12-21T05:18:02.035Z'),
    'Release Verdict - PLAT - Shopping App v2.0 - 2026-12-21 05:18:02.035 UTC');
});
