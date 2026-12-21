const riskOrder = { LOW: 1, UNKNOWN: 1.5, MEDIUM: 2, HIGH: 3 };

function compactFinding(finding) {
  return {
    id: finding.id,
    source: finding.source,
    title: finding.title,
    severity: finding.severity,
    snippet: finding.snippet,
    fullSnippet: finding.fullSnippet || finding.snippet,
    url: finding.url,
    matchedRisks: finding.matchedRisks || [],
    score: finding.score || 0,
    contactName: finding.contactName || '',
    contactRole: finding.contactRole || '',
    teamworkGraph: finding.teamworkGraph || null,
  };
}

export function buildHistoricalRiskContract(results, requestedCount, limitReached = false) {
  const completed = [];
  const failures = [];

  for (const result of results) {
    if (result.error || !result.data || !Object.hasOwn(riskOrder, result.data.riskLevel)) {
      failures.push({
        issueKey: result.issueKey,
        message: result.error || 'HistoricalRisk provider returned an unsupported response.',
      });
      continue;
    }

    const data = result.data;
    const jiraStatus = data.jiraStatus || 'ok';
    const confluenceStatus = data.confluenceStatus || 'unknown';
    const teamworkGraphStatus = data.teamworkGraph?.status || 'unknown';
    const teamworkGraphSourceCount = Number(data.teamworkGraph?.sourceCount) || 0;
    const level = data.riskLevel === 'LOW'
      && (jiraStatus !== 'ok' || confluenceStatus !== 'ok')
      ? 'UNKNOWN'
      : data.riskLevel;
    const findings = Array.isArray(data.findings) ? data.findings : [];
    completed.push({
      issueKey: result.issueKey,
      summary: data.issue?.summary || '',
      riskLevel: level,
      headline: data.headline || '',
      findingsCount: Number.isFinite(data.findingsCount) && data.findingsCount >= 0
        ? data.findingsCount
        : findings.length,
      jiraStatus,
      confluenceStatus,
      teamworkGraphStatus,
      teamworkGraphSourceCount,
      teamworkGraphErrors: data.teamworkGraph?.errors || [],
      findings: findings.map(compactFinding),
      currentReleaseLinks: data.currentReleaseLinks || [],
      mitigation: data.mitigation || null,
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
        || completed.some((scan) => scan.jiraStatus !== 'ok' || scan.confluenceStatus !== 'ok')
        || completed.length < requestedCount
        ? 'partial'
        : 'ready';

  const teamworkGraphStatus = completed.length
    && completed.every((scan) => scan.teamworkGraphStatus === 'ready')
    ? 'ready'
    : completed.length ? 'partial' : 'unavailable';

  return {
    contract: 'HistoricalRisk/v1',
    status,
    requestedCount,
    scannedCount: completed.length,
    failedCount: failures.length,
    limitReached,
    teamworkGraphStatus,
    teamworkGraphSourceCount: completed.reduce((count, scan) => count + scan.teamworkGraphSourceCount, 0),
    teamworkGraphErrors: [...new Set(completed.flatMap((scan) => scan.teamworkGraphErrors))],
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
    teamworkGraphStatus: 'unavailable',
    teamworkGraphSourceCount: 0,
    teamworkGraphErrors: [],
    highestRisk: null,
    scans: [],
    errors: message ? [{ message }] : [],
  };
}
