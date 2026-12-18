import { countLabel } from '../text.mjs';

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
    : blockedItems.length || mediumRiskCount
      ? 'MEDIUM'
      : snapshot.history.confluenceStatus === 'ok' && !snapshot.graph.partial && !snapshot.graph.limited
        ? 'LOW'
        : 'UNKNOWN';

  const historyComplete = snapshot.history.confluenceStatus === 'ok';
  const historyScanning = snapshot.history.confluenceStatus === 'scanning';
  const graphComplete = !snapshot.graph.partial && !snapshot.graph.limited;
  const coverage = snapshot.history.coverage;
  const notDoneCount = releaseItems.length - doneCount;

  // Ship case = positive evidence only. Anything negative belongs in the
  // Don't Ship case, and an absence of evidence is only positive when the
  // sources that would have reported it were fully available.
  const shipCase = [];
  if (doneCount > 0) {
    shipCase.push(`${doneCount} of ${countLabel(releaseItems.length, 'release issue')} ${doneCount === 1 ? 'is' : 'are'} Done.`);
  }
  if (!blockers.length && graphComplete) {
    shipCase.push('No overdue dependency blockers were detected in the current Jira snapshot.');
  }
  if (historyComplete && !highRiskCount) {
    shipCase.push('No high-risk historical matches were returned by the connected sources.');
  }
  const bufferedItems = snapshot.blast.findings.bufferedItems || [];
  if (bufferedItems.length) {
    shipCase.push(`${countLabel(bufferedItems.length, 'issue')} currently ${bufferedItems.length === 1 ? 'has' : 'have'} its dependency delay absorbed by available buffer.`);
  }

  // Don't Ship case = negative evidence only.
  const dontShipCase = [];
  if (notDoneCount > 0) {
    dontShipCase.push(`${notDoneCount} of ${countLabel(releaseItems.length, 'release issue')} ${notDoneCount === 1 ? 'is' : 'are'} not Done yet.`);
  }
  blockers.slice(0, 5).forEach((item) => {
    dontShipCase.push(`${item.key} is ${countLabel(item.daysLate, 'day')} late and blocks ${item.blocks.join(', ')}.`);
  });
  if (blockers.length > 5) {
    dontShipCase.push(`${countLabel(blockers.length - 5, 'more overdue blocker')} not listed.`);
  }
  if (blockedItems.length) {
    dontShipCase.push(`${countLabel(blockedItems.length, 'issue')} ${blockedItems.length === 1 ? 'has' : 'have'} dependency impact or unresolved blocker dates.`);
  }
  historical.filter((finding) => finding.severity === 'HIGH').slice(0, 5).forEach((finding) => {
    dontShipCase.push(`Historical risk: ${finding.title} (${finding.source}).`);
  });
  if (!graphComplete) {
    dontShipCase.push('The Jira dependency graph is incomplete, so missing blockers cannot be ruled out.');
  }
  if (!historyComplete && !historyScanning) {
    const gapDetails = (snapshot.history.errors || [])
      .map((item) => `${item.issueKey ? `${item.issueKey}: ` : ''}${item.message}`)
      .concat(snapshot.history.sourceErrors || [])
      .join('; ');
    if (coverage && coverage.scanned < coverage.requested) {
      dontShipCase.push(
        `Historical scan is incomplete: ${coverage.scanned} of ${countLabel(coverage.requested, 'release issue')} scanned`
        + `${coverage.failed ? `; ${countLabel(coverage.failed, 'issue scan')} failed` : ''}`
        + `${gapDetails ? ` (${gapDetails})` : ''}.`,
      );
    } else {
      dontShipCase.push(
        `Historical sources are incomplete${gapDetails ? `: ${gapDetails}` : ` (${snapshot.history.confluenceStatus})`}.`,
      );
    }
  }

  // Neutral limitations that are neither a reason to ship nor to hold.
  const caveats = [
    'Automated test and QA results are not available to this app; verify them separately.',
    'Historical matches are evidence to review, not proof that the current work is affected.',
  ];
  if (historyScanning) {
    caveats.push(`Historical scan in progress: ${coverage.processed || coverage.scanned} of ${countLabel(coverage.requested, 'release issue')} checked so far.`);
  }

  return {
    projectKey: snapshot.graph.projectKey,
    fixVersion: snapshot.graph.fixVersion || 'All project issues',
    releaseCount: releaseItems.length,
    doneCount,
    riskLevel,
    blockers,
    blockedItems,
    bufferedItems,
    highRiskCount,
    mediumRiskCount,
    shipCase,
    dontShipCase,
    caveats,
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

/**
 * Confluence space keys are case-sensitive for personal spaces
 * ("~71202082832FAfdb..."), so the key chosen in the selector is passed through
 * exactly as listed. Only surrounding whitespace is removed; case is never changed.
 */
export function normalizeSpaceKey(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function validSpaceKey(value) {
  return typeof value === 'string' && /^~?[A-Za-z0-9][A-Za-z0-9_-]{0,254}$/.test(value);
}

/**
 * Picks the requested space out of a Confluence space listing. An exact key match
 * always wins; a case-insensitive match is only allowed for non-personal keys.
 */
export function findSpaceByKey(spaces, key) {
  const list = Array.isArray(spaces) ? spaces : [];
  const exact = list.find((space) => space?.key === key);
  if (exact) return exact;
  if (key.startsWith('~')) return undefined;
  return list.find((space) => String(space?.key || '').toLowerCase() === key.toLowerCase());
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
  const sourceErrors = scans.flatMap((scan) => [
    ...(scan.jiraStatus !== 'ok' ? [`${scan.issueKey} Jira history: ${scan.jiraStatus}`] : []),
    ...(scan.confluenceStatus !== 'ok' ? [`${scan.issueKey} Confluence history: ${scan.confluenceStatus}`] : []),
  ]);
  return {
    jiraFindings: findings.filter((finding) => finding.source === 'JIRA'),
    confluenceFindings: findings.filter((finding) => finding.source !== 'JIRA'),
    confluenceStatus: contract?.status === 'ready' || contract?.status === 'empty'
      ? 'ok'
      : contract?.status || 'unknown',
    coverage: {
      scanned: Number(contract?.scannedCount) || 0,
      requested: Number(contract?.requestedCount) || 0,
      failed: Number(contract?.failedCount) || 0,
      processed: Number(contract?.processedCount) || 0,
    },
    errors: Array.isArray(contract?.errors) ? contract.errors : [],
    sourceErrors,
  };
}
