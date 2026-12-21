import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeBlastRadius } from '../src/blast-radius/graph.mjs';
import { buildCourtroomCases, historicalFindingsForCourtroom } from '../src/courtroom/logic.mjs';
import {
  buildReleaseHistoryProgress,
  evidenceStatus,
  prioritizeHistoricalIssueKeys,
  reusableHistoryRecords,
  scanHistoricalIssuesInBatches,
} from '../src/dashboard/history.mjs';
import { blastCountLabels, blastImpactCounts, blastImpactSummary } from '../src/dashboard/presentation.mjs';
import { completeExcerpt, truncateAtWord } from '../src/text.mjs';
import { analyzeMatch } from '@codegeist/ghost-core/analysis';

const releaseKeys = Array.from({ length: 27 }, (_, index) => `KAN-${index + 1}`);
const okScan = (issueKey) => ({
  scan: {
    issueKey, summary: issueKey, riskLevel: 'LOW', findingsCount: 0, findings: [],
    jiraStatus: 'ok', confluenceStatus: 'ok', teamworkGraphStatus: 'unavailable',
  },
});

// ---------- Problem 2: full-scan pagination ----------

test('P2: the scan covers all 27 issues, reports "Scanning n/27", and ends with no warning', async () => {
  const cache = new Map();
  const labels = [];
  const records = await scanHistoricalIssuesInBatches(releaseKeys, {
    cache,
    scanIssue: async (key) => okScan(key),
    onProgress: (done) => {
      const contract = buildReleaseHistoryProgress(done, 27, done.length);
      labels.push(evidenceStatus({ historicalRisk: contract, historyLoading: done.length < 27 }).progressLabel);
    },
  });
  assert.equal(records.length, 27);
  assert.ok(labels.includes('Scanning 18/27'));

  const finished = buildReleaseHistoryProgress(records, 27, 27);
  const evidence = evidenceStatus({ historicalRisk: finished, historyLoading: false });
  assert.equal(finished.scannedCount, 27);
  assert.equal(evidence.state, 'complete');
  assert.equal(evidence.coverageLabel, '27/27 scanned');
  assert.deepEqual(evidence.warnings, []);
  assert.equal(evidence.isComplete, true);
});

test('P2: a transient failure is retried once and does not leave the scan partial', async () => {
  let attempts = 0;
  const records = await scanHistoricalIssuesInBatches(['KAN-1', 'KAN-2'], {
    cache: new Map(),
    scanIssue: async (key) => {
      if (key === 'KAN-2' && attempts++ === 0) throw new Error('Forge timeout');
      return okScan(key);
    },
  });
  assert.equal(attempts, 2);
  assert.ok(records.every((record) => record.scan && !record.error));
});

test('P2: a real failure is a partial warning with exact scanned/total and the reason', async () => {
  const records = await scanHistoricalIssuesInBatches(releaseKeys, {
    cache: new Map(),
    scanIssue: async (key) => (key === 'KAN-9' ? { error: 'Jira search failed (HTTP 503)' } : okScan(key)),
  });
  const contract = buildReleaseHistoryProgress(records, 27, 27);
  const evidence = evidenceStatus({ historicalRisk: contract, historyLoading: false });
  assert.equal(evidence.state, 'partial');
  assert.match(evidence.historyWarning, /Scanned 26 of 27 selected issues/);
  assert.match(evidence.historyWarning, /KAN-9: Jira search failed \(HTTP 503\)/);
  assert.match(evidence.historyWarning, /not a clean bill of health/);
  assert.equal(evidence.isComplete, false);
  // The failed record is never replayed from the cache on the next load.
  assert.equal(reusableHistoryRecords(records).length, 26);
});

test('P2: late, blocking and high-risk issues are scanned first', () => {
  const order = prioritizeHistoricalIssueKeys(releaseKeys, {
    items: [], findings: {
      activeBlockers: [{ key: 'KAN-20' }], lateIssues: [{ key: 'KAN-20' }, { key: 'KAN-15' }],
      blockedItems: [{ key: 'KAN-3' }], bufferedItems: [],
    },
  });
  assert.deepEqual(order.slice(0, 3), ['KAN-20', 'KAN-15', 'KAN-3']);
  assert.equal(order.length, 27);
});

// ---------- Problem 4: one shared evidence state across views ----------

test('P4: Home, Blast, Ghost and Courtroom read the same scan result and cannot disagree', () => {
  const partial = buildReleaseHistoryProgress(
    releaseKeys.slice(0, 26).map(okScan).map((result) => ({ issueKey: result.scan.issueKey, ...result }))
      .concat([{ issueKey: 'KAN-27', error: 'HTTP 500' }]),
    27, 27,
  );
  const evidence = evidenceStatus({ historicalRisk: partial, historyLoading: false });
  const court = historicalFindingsForCourtroom(partial);
  assert.equal(evidence.state, 'partial');
  assert.equal(court.confluenceStatus, 'partial');
  assert.equal(court.coverage.scanned, evidence.scanned);
  assert.equal(court.coverage.requested, evidence.requested);

  const complete = buildReleaseHistoryProgress(releaseKeys.map((key) => ({ issueKey: key, ...okScan(key) })), 27, 27);
  assert.equal(evidenceStatus({ historicalRisk: complete }).isComplete, true);
  assert.equal(historicalFindingsForCourtroom(complete).confluenceStatus, 'ok');
});

test('P4: an incomplete dependency graph is a real warning; a complete one is not', () => {
  const complete = buildReleaseHistoryProgress(releaseKeys.map((key) => ({ issueKey: key, ...okScan(key) })), 27, 27);
  assert.equal(evidenceStatus({ historicalRisk: complete, graph: { partial: true } }).isComplete, false);
  assert.equal(evidenceStatus({ historicalRisk: complete, graph: { partial: false } }).isComplete, true);
});

// ---------- Problem 3: counts match cards ----------

const issue = (key, plannedDate, extra = {}) => ({
  key, summary: `${key} summary`, plannedDate, assignee: 'Unassigned', ownerId: null,
  status: 'In Progress', done: false, inRelease: true, remainingDays: 0, groups: [], ...extra,
});
function kanFixture() {
  const unrelated = Array.from({ length: 19 }, (_, index) => issue(`KAN-${10 + index}`, null));
  return {
    projectKey: 'KAN', fixVersion: 'Version 2.0', today: '2026-12-16',
    computedAt: '2026-12-16T12:00:00Z', releaseDate: '2026-12-31',
    nodes: [
      issue('KAN-1', '2026-12-14', { assignee: 'Ana', ownerId: 'a1' }),
      issue('KAN-2', '2026-12-20', { assignee: 'Ben', ownerId: 'b1' }),
      issue('KAN-3', '2026-12-16', { remainingDays: 1, assignee: 'Cy', ownerId: 'c1' }),
      issue('KAN-4', '2026-12-18', { assignee: 'Ben', ownerId: 'b1' }),
      issue('KAN-5', '2026-12-16', { remainingDays: 2, assignee: 'Dee', ownerId: 'd1' }),
      issue('KAN-40', '2027-01-10'), issue('KAN-41', '2027-01-12'),
      ...unrelated,
    ],
    edges: [['KAN-1', 'KAN-2'], ['KAN-1', 'KAN-3'], ['KAN-1', 'KAN-4'], ['KAN-3', 'KAN-5'], ['KAN-40', 'KAN-41']],
  };
}

test('P3: impacted and buffer-absorbed counts equal the cards labeled that way', () => {
  const graph = kanFixture();
  const blast = computeBlastRadius(graph);
  const impactedCards = blast.items.filter((item) => item.state === 'impacted').map((item) => item.key);
  const bufferedCards = blast.items.filter((item) => item.state === 'buffered').map((item) => item.key);
  assert.deepEqual(blast.findings.blockedItems.map((item) => item.key), impactedCards);
  assert.deepEqual(blast.findings.bufferedItems.map((item) => item.key), bufferedCards);
  assert.deepEqual(bufferedCards.sort(), ['KAN-2', 'KAN-4']);

  // Home, Blast and Courtroom print the same numbers from the same findings.
  const labels = blastCountLabels(blast.findings);
  assert.equal(labels.impacted, `${impactedCards.length} impacted issues`);
  assert.equal(labels.buffered, '2 buffer-absorbed issues');
  const court = buildCourtroomCases({
    graph, blast,
    history: { jiraFindings: [], confluenceFindings: [], confluenceStatus: 'ok', coverage: {}, errors: [], sourceErrors: [] },
  });
  assert.equal(court.blockedItems.length, impactedCards.length);
  assert.equal(court.bufferedItems.length, bufferedCards.length);
  assert.ok(court.dontShipCase.some((line) => line.startsWith('2 issues have a compressed working window')));
});

test('P3: projected delay, absorbed buffer, and structural reach use one explicit summary', () => {
  const graph = {
    projectKey: 'KAN', fixVersion: 'Version 2.0', today: '2026-12-16',
    computedAt: '2026-12-16T12:00:00Z', releaseDate: '2026-12-31',
    nodes: [
      issue('KAN-1', '2026-12-14'),
      issue('KAN-2', '2026-12-20'),
      issue('KAN-3', '2026-12-20'),
      issue('KAN-4', '2026-12-28'),
      issue('KAN-5', '2026-12-28'),
    ],
    edges: [['KAN-1', 'KAN-2'], ['KAN-1', 'KAN-3'], ['KAN-2', 'KAN-4'], ['KAN-3', 'KAN-5']],
  };
  const blast = computeBlastRadius(graph);
  assert.deepEqual(blast.findings.chainDownstreamTicketKeys, ['KAN-2', 'KAN-3', 'KAN-4', 'KAN-5']);
  assert.deepEqual(blastImpactCounts(blast.findings), {
    projectedDelayImpacted: 0, bufferAbsorbed: 2, chainDownstreamTickets: 4,
  });
  assert.equal(
    blastImpactSummary(blast.findings),
    '0 projected-delay impacted issues; 2 buffer-absorbed issues; chain affects 4 downstream tickets.',
  );
});

test('P3: Home, Blast, Courtroom, Advisor, and agent results share the impact wording', () => {
  const dashboard = readFileSync(new URL('../src/frontend/dashboard.jsx', import.meta.url), 'utf8');
  const blast = readFileSync(new URL('../src/frontend/blast-radius.jsx', import.meta.url), 'utf8');
  const advisor = readFileSync(new URL('../src/frontend/advisor.jsx', import.meta.url), 'utf8');
  const agent = readFileSync(new URL('../src/rovo/advisorEvidenceActions.js', import.meta.url), 'utf8');
  const mcp = readFileSync(new URL('../src/mcp/service.js', import.meta.url), 'utf8');
  assert.match(dashboard, /statuses[\s\S]*?blastImpactSummary\(blast\.findings\)/);
  assert.match(dashboard, /function CourtroomPanel[\s\S]*?blastImpactSummary\(blast\.findings\)/);
  for (const source of [blast, advisor, agent, mcp]) assert.match(source, /blastImpactSummary/);
  assert.match(blast, /Chain reaches \{issue\.downstreamCount\} downstream/);
});

test('P3: the visible upstream is the cascade only; unrelated "No projected delay" issues are counted, not shown', () => {
  const blast = computeBlastRadius(kanFixture());
  const cascade = new Set(blast.findings.cascadeKeys);
  const nonNeutral = blast.items.filter((item) => item.state !== 'neutral');
  assert.ok(nonNeutral.every((item) => cascade.has(item.key)));
  const shownUpstream = blast.items.filter((item) => cascade.has(item.key) && item.level === 0);
  assert.ok(shownUpstream.length <= cascade.size);
  assert.equal(cascade.size, 5);
  const unrelated = blast.items.filter((item) => item.state === 'neutral' && !cascade.has(item.key));
  assert.equal(unrelated.length, 21);
});

test('P3: owners are unique real assignees; unassigned issues are reported separately', () => {
  const graph = kanFixture();
  graph.nodes.find((node) => node.key === 'KAN-5').assignee = 'Unassigned';
  graph.nodes.find((node) => node.key === 'KAN-5').ownerId = null;
  const { findings } = computeBlastRadius(graph);
  assert.deepEqual(findings.affectedOwners.map((owner) => owner.name).sort(), ['Ana', 'Ben', 'Cy', 'Unassigned']);
  assert.equal(blastCountLabels(findings).owners, '3 affected owners');
  assert.deepEqual(findings.unassignedTicketKeys, ['KAN-5']);
});

// ---------- Problem 4: snippets ----------

test('P4: a Confluence excerpt cut as "cart..." never ends mid-word', () => {
  const snippet = completeExcerpt('Customers were charged twice when the shopping cart...');
  assert.equal(snippet, 'Customers were charged twice when the shopping…');
  for (const raw of [
    'Customers were charged twice in the shopping car...',
    'Customers were charged twice in the shopping car…',
    'Customers were charged twice in the shopping car',
    'Checkout @@@hl@@@payment@@@endhl@@@ was rolled back after the incident',
  ]) {
    const out = completeExcerpt(raw);
    assert.ok(out.endsWith('…'), out);
    assert.ok(!/\.\.\./.test(out), out);
    assert.ok(!out.includes('@@@'), out);
    const body = out.slice(0, -1);
    assert.ok(raw.replace(/\.{2,}|…/g, '').replace(/@@@(end)?hl@@@/g, '').includes(body.trimEnd()), out);
    // The final word of the output is a whole word of the source.
    const lastWord = body.trim().split(' ').pop();
    assert.ok(raw.split(/\s+/).map((word) => word.replace(/\.{2,}|…/g, '')).includes(lastWord)
      || raw.includes(`${lastWord} `), `${out} | ${lastWord}`);
  }
  assert.equal(completeExcerpt('The rollback finished.'), 'The rollback finished.');
});

test('P4: truncation is on a word boundary with an ellipsis, and full text is kept for hover', () => {
  const long = `Double charge ${'checkout '.repeat(40)}rolled back.`;
  const result = analyzeMatch(long, ['checkout']);
  assert.ok(result.snippet.length <= 220);
  assert.ok(result.snippet.endsWith('…'));
  assert.equal(result.fullSnippet, long);
  assert.equal(truncateAtWord('alpha beta gamma delta', 12), 'alpha beta…');
});

// ---------- Problem 1: one Ghost panel contract ----------

test('P1: both Ghost panels render from the same shared labels and layout', () => {
  const integrated = readFileSync(new URL('../src/frontend/index.jsx', import.meta.url), 'utf8');
  const standalone = readFileSync(new URL('../../apps/ghost-of-projects-past/src/frontend/index.jsx', import.meta.url), 'utf8');
  for (const source of [integrated, standalone]) {
    assert.match(source, /@codegeist\/ghost-core\/labels/);
    assert.match(source, /GHOST_LABELS\.mitigationHeading/);
    assert.doesNotMatch(source, /Record mitigation|Mark Risk Addressed|Historical evidence \(/);
  }
  const normalize = (source) => source
    .replace(/\r\n/g, '\n')
    .replace(/^\/\/ Standalone Ghost panel[\s\S]*?step\.\n/, '')
    .replace("from '../text.mjs'", "from '@codegeist/ghost-core/text'")
    .replace("invoke('getGhostAnalysis')", "invoke('getIssueHistory')");
  assert.equal(normalize(standalone), normalize(integrated));
  assert.match(integrated, /Ignore Warning/);
});

test('P1: the integrated app exposes one ticket result, with plain-language states', () => {
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/frontend/index.jsx', import.meta.url), 'utf8');
  assert.equal((manifest.match(/^  jira:issueContext:/gm) || []).length, 1);
  assert.doesNotMatch(manifest, /^  jira:issuePanel:/m);
  assert.match(panel, /High risk: review before shipping/);
  assert.match(panel, /Risk not known yet/);
  assert.ok(panel.indexOf('Next: {summary.next}') < panel.indexOf('GHOST_LABELS.evidenceHeading'));
  assert.doesNotMatch(panel, /setError\(res\.error\)|setError\(err\??\./);
});
