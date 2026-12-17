export function buildCourtroomCases(snapshot) {
  const releaseItems = snapshot.graph.nodes.filter((issue) => issue.inRelease);
  const doneCount = releaseItems.filter((issue) => issue.done).length;
  const blockers = snapshot.blast.findings.activeBlockers;
  const blockedItems = snapshot.blast.findings.blockedItems;
  const historical = [
    ...snapshot.history.jiraFindings,
    ...snapshot.history.confluenceFindings,
  ];
  const highRiskCount = historical.filter((finding) => finding.severity === 'HIGH').length;
  const mediumRiskCount = historical.filter((finding) => finding.severity === 'MEDIUM').length;
  const riskLevel = blockers.length || highRiskCount
    ? 'HIGH'
    : blockedItems.length || mediumRiskCount ? 'MEDIUM' : 'LOW';

  const shipCase = [
    `${doneCount} of ${releaseItems.length} release issues are Done.`,
    blockers.length
      ? `${blockers.length} overdue dependency blocker(s) currently affect downstream work.`
      : 'No overdue dependency blockers were detected in the current Jira snapshot.',
    highRiskCount
      ? `${highRiskCount} high-risk historical match(es) need review.`
      : 'No high-risk historical matches were returned by the connected sources.',
    'Automated test and QA results are not available to this app; verify them separately.',
  ];

  const dontShipCase = [];
  blockers.slice(0, 5).forEach((item) => {
    dontShipCase.push(`${item.key} is ${item.daysLate} day(s) late and blocks ${item.blocks.join(', ')}.`);
  });
  if (blockedItems.length) {
    dontShipCase.push(`${blockedItems.length} issue(s) have dependency impact or unresolved blocker dates.`);
  }
  historical.filter((finding) => finding.severity === 'HIGH').slice(0, 5).forEach((finding) => {
    dontShipCase.push(`Historical risk: ${finding.title} (${finding.source}).`);
  });
  if (snapshot.history.confluenceStatus !== 'ok') {
    dontShipCase.push(`Confluence history is incomplete: ${snapshot.history.confluenceStatus}.`);
  }
  if (!dontShipCase.length) {
    dontShipCase.push('No active blocker or high-risk historical match was found; verify test and QA evidence before release.');
  }

  return {
    projectKey: snapshot.graph.projectKey,
    fixVersion: snapshot.graph.fixVersion || 'All project issues',
    releaseCount: releaseItems.length,
    doneCount,
    riskLevel,
    blockers,
    blockedItems,
    highRiskCount,
    mediumRiskCount,
    shipCase,
    dontShipCase,
  };
}

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function validSpaceKey(value) {
  return typeof value === 'string' && /^~?[A-Z0-9][A-Z0-9_-]{0,254}$/.test(value);
}

export function normalizeVersionId(value) {
  if (value === undefined || value === null || value === '') return '';
  const versionId = String(value);
  if (!/^\d+$/.test(versionId)) throw new Error('Select a valid Jira release.');
  return versionId;
}

export function historicalFindingsForCourtroom(contract) {
  const scans = Array.isArray(contract?.scans) ? contract.scans : [];
  const findingsBySource = new Map();
  scans.forEach((scan) => {
    (scan.findings || []).forEach((finding) => {
      const sourceId = `${finding.source}:${finding.title || finding.id}`;
      const existing = findingsBySource.get(sourceId);
      if (!existing || finding.severity === 'HIGH' && existing.severity !== 'HIGH') {
        findingsBySource.set(sourceId, { ...finding, issueKey: scan.issueKey });
      }
    });
  });
  const findings = [...findingsBySource.values()];
  return {
    jiraFindings: findings.filter((finding) => finding.source === 'JIRA'),
    confluenceFindings: findings.filter((finding) => finding.source !== 'JIRA'),
    confluenceStatus: contract?.status === 'ready' ? 'ok' : contract?.status || 'unknown',
  };
}
