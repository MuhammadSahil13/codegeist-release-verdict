const riskOrder = { UNKNOWN: 0, LOW: 1, MEDIUM: 2, HIGH: 3 };

function compactFinding(finding) {
  return {
    id: finding.id,
    source: finding.source,
    title: finding.title,
    severity: finding.severity,
    snippet: finding.snippet,
    url: finding.url,
    matchedRisks: finding.matchedRisks || [],
  };
}

export function buildHistoricalRiskContract(results, requestedCount, limitReached = false) {
  const completed = [];
  const failures = [];

  for (const result of results) {
    if (result.error || !result.data || !riskOrder[result.data.riskLevel]) {
      failures.push({
        issueKey: result.issueKey,
        message: result.error || 'HistoricalRisk provider returned an unsupported response.',
      });
      continue;
    }

    const data = result.data;
    const level = data.riskLevel === 'LOW' && data.confluenceStatus !== 'ok'
      ? 'UNKNOWN'
      : data.riskLevel;
    const findings = Array.isArray(data.findings) ? data.findings : [];
    completed.push({
      issueKey: result.issueKey,
      summary: data.issue?.summary || '',
      riskLevel: level,
      headline: data.headline || '',
      findingsCount: findings.length,
      confluenceStatus: data.confluenceStatus || 'unknown',
      findings: findings.slice(0, 3).map(compactFinding),
    });
  }

  completed.sort((left, right) =>
    riskOrder[right.riskLevel] - riskOrder[left.riskLevel]
    || right.findingsCount - left.findingsCount
    || left.issueKey.localeCompare(right.issueKey));

  const status = requestedCount === 0
    ? 'empty'
    : completed.length === 0
      ? 'unavailable'
      : failures.length || limitReached
        || completed.some((scan) => scan.confluenceStatus !== 'ok')
        || completed.length < requestedCount
        ? 'partial'
        : 'ready';

  return {
    contract: 'HistoricalRisk/v1',
    status,
    requestedCount,
    scannedCount: completed.length,
    failedCount: failures.length,
    limitReached,
    highestRisk: completed[0] || null,
    scans: completed,
    errors: failures,
  };
}

export function unavailableHistoricalRiskContract(message, requestedCount = 0) {
  return {
    contract: 'HistoricalRisk/v1',
    status: 'unavailable',
    requestedCount,
    scannedCount: 0,
    failedCount: requestedCount,
    limitReached: false,
    highestRisk: null,
    scans: [],
    errors: message ? [{ message }] : [],
  };
}
