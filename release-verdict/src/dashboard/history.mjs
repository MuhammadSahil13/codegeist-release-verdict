import { buildHistoricalRiskContract } from '../contracts/historical-risk.mjs';

export const historicalRiskBatchSize = 3;
export const partialGraphHistoryLimit = 18;

export function dashboardHistoricalIssueKeys(orderedKeys, graph) {
  const limit = graph?.budgetLimited || !graph?.fixVersion ? partialGraphHistoryLimit : 24;
  return orderedKeys.slice(0, limit);
}

const riskOrder = { LOW: 1, UNKNOWN: 1.5, MEDIUM: 2, HIGH: 3 };

export function historicalScanWarning(contract) {
  if (contract?.status !== 'partial') return '';
  const requested = Number(contract.requestedCount) || 0;
  const scanned = Number(contract.scannedCount) || 0;
  const details = [];
  if (contract.failedCount) details.push(`${contract.failedCount} issue scan(s) failed`);
  const sourceGaps = (contract.scans || []).flatMap((scan) => [
    ...(scan.jiraStatus !== 'ok' ? [`${scan.issueKey} Jira: ${scan.jiraStatus}`] : []),
    ...(scan.confluenceStatus !== 'ok' ? [`${scan.issueKey} Confluence: ${scan.confluenceStatus}`] : []),
  ]);
  details.push(...sourceGaps.slice(0, 3));
  details.push(...(contract.errors || []).map((item) =>
    `${item.issueKey ? `${item.issueKey}: ` : ''}${item.message}`));
  return `Scanned ${scanned} of ${requested} selected issues${details.length ? `; ${details.join('; ')}` : ''}. This is incomplete evidence, not a clean bill of health.`;
}

export function historicalRiskReason(contract, error = '') {
  if (error) return error;
  if (contract?.status === 'partial') return historicalScanWarning(contract);
  const messages = (contract?.errors || []).map((item) => item.message).filter(Boolean);
  if (messages.length) return messages.join('; ');
  return 'Historical source data is incomplete or unavailable.';
}

export function dependencyGraphWarning(graph) {
  if (!graph?.partial && !graph?.limited) return '';
  if (graph.budgetLimited) return 'Only part of the Jira dependency graph loaded in time. Counts cover loaded issues only; select a narrower release or retry.';
  return graph.limited
    ? 'The Jira linked-issue limit was reached; narrow the selection to see more of its dependency chain.'
    : 'A linked Jira issue request failed; refresh before using this for a release decision.';
}

export function prioritizeHistoricalIssueKeys(issueKeys, blast, cachedResults = new Map()) {
  const blockerKeys = new Set((blast?.findings?.activeBlockers || []).map((item) => item.key));
  const lateKeys = new Set((blast?.findings?.lateIssues || []).map((item) => item.key));
  const impactedKeys = new Set((blast?.findings?.blockedItems || []).map((item) => item.key));
  const bufferedKeys = new Set((blast?.findings?.bufferedItems || []).map((item) => item.key));
  const issuesByKey = new Map((blast?.items || []).map((item) => [item.key, item]));
  const priority = (key) => {
    if (cachedResults.get(key)?.scan?.riskLevel === 'HIGH') return 0;
    if (blockerKeys.has(key)) return 1;
    if (lateKeys.has(key)) return 2;
    const jiraPriority = String(issuesByKey.get(key)?.priority || '').toLowerCase();
    if (['highest', 'high', 'blocker', 'critical', 'p0', 'p1'].includes(jiraPriority)) return 3;
    if (impactedKeys.has(key)) return 4;
    if (bufferedKeys.has(key)) return 5;
    return 6;
  };
  return [...issueKeys].sort((left, right) =>
    priority(left) - priority(right) || left.localeCompare(right));
}

/**
 * Cached per-issue records worth reusing. A failed scan is never reused: picking
 * the release again (or refreshing) must retry it instead of replaying the error.
 */
export function reusableHistoryRecords(records) {
  return records.filter((record) => record?.scan && !record.error);
}

export async function scanHistoricalIssuesInBatches(issueKeys, {
  cache,
  scanIssue,
  onProgress = () => {},
  shouldContinue = () => true,
  // One automatic retry absorbs a transient Forge/Jira hiccup so a single flaky
  // request does not turn a full scan into a partial one.
  retries = 1,
  maxDurationMs = null,
}) {
  if (!(cache instanceof Map)) throw new Error('Historical scan cache must be a Map.');
  if (typeof scanIssue !== 'function') throw new Error('Historical scan callback is required.');
  const keys = [...new Set(issueKeys)];
  const records = () => keys.map((key) => cache.get(key)).filter(Boolean);
  const pending = keys.filter((key) => !cache.has(key));

  const deadline = maxDurationMs > 0 ? Date.now() + maxDurationMs : Infinity;
  onProgress(records());
  for (let offset = 0; offset < pending.length; offset += historicalRiskBatchSize) {
    if (!shouldContinue() || Date.now() >= deadline) break;
    const batch = pending.slice(offset, offset + historicalRiskBatchSize);
    const scanBatch = Promise.all(batch.map(async (issueKey) => {
      let failure = { issueKey, error: 'HistoricalRisk scan failed.' };
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
          const result = await scanIssue(issueKey);
          if (result?.scan) return { issueKey, ...result };
          failure = {
            issueKey,
            error: result?.error || 'HistoricalRisk provider returned no scan result.',
          };
        } catch (error) {
          failure = { issueKey, error: error?.message || 'HistoricalRisk scan failed.' };
        }
        if (!shouldContinue() || Date.now() >= deadline) break;
      }
      return failure;
    }));
    let timer;
    const results = Number.isFinite(deadline)
      ? await Promise.race([
        scanBatch,
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now())); }),
      ]).finally(() => clearTimeout(timer))
      : await scanBatch;
    // The Forge call itself may still resolve, but cannot mutate the finished
    // view. The completed prior batches remain useful partial evidence.
    if (!results) break;
    results.forEach((result) => cache.set(result.issueKey, result));
    onProgress(records());
  }
  return records();
}

export function buildReleaseHistoryProgress(records, requestedCount, processedCount = records.length, { finished = false } = {}) {
  const results = records.map((record) => {
    if (record.error || !record.scan) {
      return {
        issueKey: record.issueKey,
        error: record.error || 'HistoricalRisk provider returned no scan result.',
      };
    }
    const scan = record.scan;
    return {
      issueKey: record.issueKey,
      data: {
        issue: { summary: scan.summary || '' },
        riskLevel: scan.riskLevel,
        headline: scan.headline || '',
        jiraStatus: scan.jiraStatus,
        confluenceStatus: scan.confluenceStatus,
        teamworkGraph: {
          status: scan.teamworkGraphStatus,
          sourceCount: scan.teamworkGraphSourceCount,
          errors: scan.teamworkGraphErrors,
        },
        findingsCount: scan.findingsCount,
        findings: scan.findings || [],
        currentReleaseLinks: scan.currentReleaseLinks || [],
        mitigation: scan.mitigation || null,
      },
    };
  });
  const contract = buildHistoricalRiskContract(results, requestedCount);
  return {
    ...contract,
    status: processedCount < requestedCount && !finished ? 'scanning' : contract.status,
    processedCount,
  };
}

/**
 * The single evidence-status state read by Home, Blast, Ghost, and Courtroom.
 * Every view asks this function instead of building its own warning, so no view
 * can show "partial" while another shows a clean result for the same scan.
 *
 * state: 'scanning' | 'unavailable' | 'partial' | 'complete' | 'pending'
 */
export function evidenceStatus({ historicalRisk, historyLoading = false, graph = null }) {
  const requested = Number(historicalRisk?.requestedCount) || 0;
  const scanned = Number(historicalRisk?.scannedCount) || 0;
  const processed = Math.min(
    Number(historicalRisk?.processedCount) || scanned + (Number(historicalRisk?.failedCount) || 0),
    requested,
  );
  const graphWarning = dependencyGraphWarning(graph);
  const scanning = historyLoading || historicalRisk?.status === 'scanning';
  let state = 'complete';
  if (scanning) state = 'scanning';
  else if (!historicalRisk) state = 'pending';
  else if (historicalRisk.status === 'unavailable') state = 'unavailable';
  else if (historicalRisk.status === 'partial') state = 'partial';

  const historyWarning = state === 'partial' ? historicalScanWarning(historicalRisk) : '';
  const unavailableReason = state === 'unavailable'
    ? historicalRiskReason(historicalRisk)
    : '';
  return {
    state,
    requested,
    scanned,
    processed,
    progressLabel: scanning && requested ? `Scanning ${processed}/${requested}` : '',
    coverageLabel: requested ? `${scanned}/${requested} scanned` : '',
    historyWarning,
    graphWarning,
    unavailableReason,
    warnings: [historyWarning, graphWarning].filter(Boolean),
    // True only when the full scan finished without a real failure and the
    // dependency graph is complete. Nothing may call a result "clean" otherwise.
    isComplete: state === 'complete' && !graphWarning,
    reason: unavailableReason || [historyWarning, graphWarning].filter(Boolean).join(' '),
  };
}

/** Rovo has one invocation deadline, unlike the dashboard's per-ticket requests. */
export async function scanAgentHistory(keys, scanBatch, { maxIssues = 20, milliseconds = 9000 } = {}) {
  const selected = keys.slice(0, maxIssues);
  const results = [];
  let expired = false;
  let timer;
  const scan = async () => {
    for (let offset = 0; offset < selected.length && !expired; offset += historicalRiskBatchSize) {
      const batch = await Promise.resolve().then(() =>
        scanBatch(selected.slice(offset, offset + historicalRiskBatchSize))).catch(() => null);
      if (batch && !expired) results.push(batch);
    }
  };
  try {
    await Promise.race([scan(), new Promise((resolve) => {
      timer = setTimeout(() => { expired = true; resolve(); }, milliseconds);
    })]);
  } finally {
    clearTimeout(timer);
  }
  const scannedCount = results.reduce((sum, batch) => sum + batch.scannedCount, 0);
  return {
    scannedCount,
    scans: results.flatMap((batch) => batch.scans),
    status: scannedCount === keys.length && results.every((batch) => batch.status === 'ready')
      ? 'ready' : scannedCount ? 'partial' : 'unavailable',
  };
}

export function historyCoverage(scan, requestedCount) {
  return {
    scannedCount: scan.scannedCount || 0,
    requestedCount,
    complete: scan.scannedCount === requestedCount && scan.status === 'ready',
  };
}
