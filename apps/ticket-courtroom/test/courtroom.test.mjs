import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourtroomCases, escapeXml, groupCourtroomEvidence, preferredCourtroomSpace, validSpaceKey, isCourtroomDecision, isConfirmedVerdict } from '../src/courtroom/logic.mjs';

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
  assert.deepEqual(cases.shipCase, ['1 of 2 selected Jira issues are Done.']);
  assert.match(cases.caveats[0], /cannot see automated test/);
  assert.equal(cases.shipCase.some((item) => /overdue|need review|QA/.test(item)), false);
});

test('Confluence content escapes dynamic text and accepts only simple space keys', () => {
  assert.equal(escapeXml(`A & <B> "C"`), 'A &amp; &lt;B&gt; &quot;C&quot;');
  assert.equal(validSpaceKey('TEAM_1'), true);
  assert.equal(validSpaceKey('~personal-Key'), true);
  assert.equal(validSpaceKey('TEAM" OR type=page'), false);
});

test('Confluence copies are grouped without dropping their distinct source links', () => {
  const groups = groupCourtroomEvidence([
    { id: 'doc1', source: 'CONFLUENCE', title: 'March Incident', severity: 'MEDIUM',
      url: 'https://example.atlassian.net/wiki/spaces/SD/pages/1' },
    { id: 'doc2', source: 'CONFLUENCE', title: ' march  incident ', severity: 'HIGH',
      url: 'https://example.atlassian.net/wiki/spaces/~personal/pages/2' },
    { id: 'doc2', source: 'CONFLUENCE', title: 'March Incident', severity: 'HIGH',
      url: 'https://example.atlassian.net/wiki/spaces/~personal/pages/2' },
    { id: 'APP-1', source: 'JIRA', title: 'March Incident', severity: 'LOW' },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].severity, 'HIGH');
  assert.deepEqual(groups[0].sources.map(({ label }) => label), ['Space SD', 'Personal space']);
});

test('all-project cases remain uncertain when evidence cannot be read', () => {
  const cases = buildCourtroomCases({
    graph: { projectKey: 'APP', fixVersion: null, partial: true, nodes: [{ inRelease: true, done: false }] },
    blast: { findings: { activeBlockers: [], blockedItems: [] } },
    history: { jiraFindings: [], confluenceFindings: [], confluenceStatus: 'unavailable' },
  });
  assert.equal(cases.fixVersion, 'All project issues');
  assert.equal(cases.riskLevel, 'UNKNOWN');
  assert.deepEqual(cases.shipCase, []);
  assert.match(cases.caveats.join(' '), /Confluence history is incomplete/);
});

test('destination defaults to shared SD rather than guessing between personal spaces', () => {
  assert.equal(preferredCourtroomSpace([{ key: '~personal-Key' }, { key: 'SD' }]), 'SD');
  assert.equal(preferredCourtroomSpace([{ key: '~personal-Key' }]), '~personal-Key');
  assert.equal(preferredCourtroomSpace([{ key: 'OTHER' }, { key: '~personal-Key' }]), '');
  assert.equal(isCourtroomDecision('Release Verdict - KAN - 2026-12-21'), true);
  assert.equal(isCourtroomDecision('Ticket Courtroom - KAN - All project issues'), true);
  assert.equal(isCourtroomDecision('March Incident'), false);
});

test('standalone publication requires literal confirmation', () => {
  assert.equal(isConfirmedVerdict(true), true);
  assert.equal(isConfirmedVerdict(false), false);
  assert.equal(isConfirmedVerdict('true'), false);
  assert.equal(isConfirmedVerdict(undefined), false);
});

test('managed verdict changes only exact reviewed fields and rejects stale or foreign pages', async () => {
  const { buildVerdictUpdate, assertReviewedVerdict, managedMarker } = await import('../src/courtroom/verdict-update.mjs');
  const app = 'Release Verdict';
  const input = { pageId: '987', projectKey: 'KAN', releaseName: 'Shopping & QA', spaceKey: 'SD',
    verdict: 'Delay Release', targetDate: 'After QA', rationale: 'Risk < high' };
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
