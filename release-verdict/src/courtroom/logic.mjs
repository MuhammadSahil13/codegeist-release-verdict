import { pastRiskTicketRows, sourceIdentity, uniqueReleaseFindings } from '../dashboard/evidence-identity.mjs';
import { countLabel } from '../text.mjs';
import { buildScheduleCompressionPlan, rankStoriesByImpact } from '../blast-radius/graph.mjs';
import { blastImpactSummary } from '../dashboard/presentation.mjs';

// These are the persisted values used by existing managed verdict pages. Keep
// them separate from their labels so older pages remain readable and updatable.
const allowedVerdicts = new Set(['Approve Release', 'Delay Release', 'Ship with Conditions']);
const verdictLabels = {
  'Approve Release': 'Ship',
  'Delay Release': "Don't Ship — Delay",
  'Ship with Conditions': 'Ship with Conditions',
};

export function verdictDecisionLabel(value) {
  return verdictLabels[value] || value;
}

function weekdayLabel(value) {
  const weekday = String(value || '').toLowerCase();
  return weekday ? weekday[0].toUpperCase() + weekday.slice(1) : '';
}

/**
 * A free-form typo such as "dely to monday" must never become a saved delay
 * target. Delays are constrained to an ISO date or a named day, then shown in
 * the server-built preview before any page is written.
 */
export function normalizeVerdictTarget(value, verdict) {
  if (typeof value !== 'string' || value.length > 120) {
    throw new Error('Target date or conditions must be 120 characters or fewer.');
  }
  const target = value.trim().replace(/\s+/g, ' ');
  if (!target) return 'Not specified';
  if (verdict !== 'Delay Release') return target;

  const weekday = /^(?:delay\s+to\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.exec(target);
  if (weekday) return `Delay to ${weekdayLabel(weekday[1])}`;
  const iso = /^(?:delay\s+to\s+)?(\d{4}-\d{2}-\d{2})$/i.exec(target);
  if (iso) return `Delay to ${iso[1]}`;
  throw new Error('For a Delay decision, enter “Delay to Monday” or an ISO date such as 2026-12-22.');
}

export function preferredCourtroomSpaceKey(spaces, projectKey) {
  const shared = (Array.isArray(spaces) ? spaces : []).filter(({ key, type }) =>
    validSpaceKey(key) && type !== 'personal' && !key.startsWith('~'));
  const exact = shared.filter(({ key }) => key.toUpperCase() === String(projectKey || '').toUpperCase());
  if (exact.length === 1) return exact[0].key;
  return shared.length === 1 ? shared[0].key : '';
}

export function verdictPageTitle(projectKey, releaseName, savedAt) {
  const [date, clock] = savedAt.split('T');
  return `Release Verdict - ${projectKey} - ${releaseName} - ${date} ${clock.replace('Z', '')} UTC`;
}

/**
 * The saved page names every selected release issue plus every active blocker.
 * An external blocker is explicitly marked rather than silently omitted.
 */
export function verdictSnapshotIssues(snapshot, cases = snapshot?.cases) {
  const nodes = Array.isArray(snapshot?.graph?.nodes) ? snapshot.graph.nodes : [];
  const nodeByKey = new Map(nodes.map((issue) => [issue.key, issue]));
  const selected = nodes.filter((issue) => issue.inRelease).map((issue) => ({
    key: issue.key,
    summary: issue.summary || issue.key,
    scope: 'Selected release issue',
    linkable: true,
  }));
  const listed = new Map(selected.map((issue) => [issue.key, issue]));

  for (const blocker of cases?.blockers || []) {
    const key = String(blocker?.key || '').trim();
    if (!key) continue;
    const blocks = (blocker.blocks || []).filter(Boolean).join(', ');
    const existing = listed.get(key);
    if (existing) {
      existing.scope = `Selected release issue; active blocker${blocks ? ` of ${blocks}` : ''}`;
      continue;
    }
    const issue = nodeByKey.get(key);
    if (issue) {
      const external = {
        key,
        summary: issue.summary || blocker.summary || key,
        scope: `Outside selected release; active blocker${blocks ? ` of ${blocks}` : ''}`,
        linkable: true,
      };
      selected.push(external);
      listed.set(key, external);
    } else {
      // Preserve an unreadable blocker as an explicit exclusion. This is more
      // honest than implying it belongs to the release or dropping the risk.
      const excluded = {
        key,
        summary: blocker.summary || 'Jira issue details unavailable',
        scope: `Excluded from selected release list: active blocker could not be read in the live Jira graph${blocks ? `; blocks ${blocks}` : ''}`,
        linkable: false,
      };
      selected.push(excluded);
      listed.set(key, excluded);
    }
  }
  return selected;
}

function recordFingerprintInput(record) {
  return {
    projectKey: record.projectKey,
    versionId: record.versionId,
    fixVersion: record.fixVersion,
    spaceKey: record.spaceKey,
    decision: record.decision,
    targetDate: record.targetDate,
    rationale: record.rationale,
    reviewerContext: record.reviewerContext,
    counts: record.counts,
    impactSummary: record.impactSummary,
    recommendation: record.recommendation,
    issues: record.issues.map(({ key, summary, scope, linkable }) => ({ key, summary, scope, linkable })),
    evidence: record.evidence,
    caseDetails: record.caseDetails,
  };
}

/**
 * Builds the only record a new Confluence verdict may persist. Its
 * count-bearing rationale is generated from the exact Courtroom snapshot; a
 * reviewer can add context but cannot replace live counts with prose.
 */
export function buildVerdictSnapshotRecord(snapshot, input = {}) {
  const cases = snapshot?.cases || buildCourtroomCases(snapshot);
  const verdict = input.verdict || cases.actionPlan?.recommendedVerdict;
  if (!allowedVerdicts.has(verdict)) throw new Error('Choose a valid release verdict.');
  const recommendedVerdict = cases.actionPlan?.recommendedVerdict;
  if (!allowedVerdicts.has(recommendedVerdict)) throw new Error('Courtroom could not determine a release recommendation.');
  const overridesRecommendation = verdict !== recommendedVerdict;
  if (overridesRecommendation && input.overrideRecommendation !== true) {
    throw new Error(`The selected decision differs from the Courtroom recommendation (${verdictDecisionLabel(recommendedVerdict)}). Review an explicit override before saving.`);
  }
  const targetDate = normalizeVerdictTarget(input.targetDate || '', verdict);
  const reviewerContext = typeof input.rationale === 'string' ? input.rationale.trim() : '';
  if (reviewerContext.length > 2000) throw new Error('Reviewer context must be 2000 characters or fewer.');
  const spaceKey = normalizeSpaceKey(input.spaceKey);
  if (!validSpaceKey(spaceKey)) throw new Error('Choose a valid Confluence space.');

  const counts = {
    doneCount: cases.doneCount,
    releaseCount: cases.releaseCount,
    blockerCount: cases.blockers.length,
    highRiskCount: cases.highRiskCount,
  };
  const rationale = `Live snapshot: ${counts.doneCount}/${counts.releaseCount} Done; ${countLabel(counts.blockerCount, 'active blocker')}; ${countLabel(counts.highRiskCount, 'high-risk historical match', 'high-risk historical matches')}.`;
  const evidence = [
    ...(snapshot.history?.jiraFindings || []),
    ...(snapshot.history?.confluenceFindings || []),
  ].map(({ id, title, snippet, url, severity, source, matchedIssueKeys }) => ({ id, title, snippet, url, severity, source, matchedIssueKeys }));
  const record = {
    contract: 'ReleaseVerdictSnapshot/v1',
    projectKey: cases.projectKey,
    versionId: normalizeVersionId(snapshot.versionId),
    fixVersion: cases.fixVersion,
    spaceKey,
    decision: {
      value: verdict,
      label: verdictDecisionLabel(verdict),
      recommendedValue: recommendedVerdict,
      recommendedLabel: verdictDecisionLabel(recommendedVerdict),
      overridesRecommendation,
    },
    targetDate,
    rationale,
    reviewerContext,
    counts,
    impactSummary: blastImpactSummary(snapshot.blast?.findings),
    recommendation: cases.actionPlan.oneLineRecommendation,
    issues: verdictSnapshotIssues(snapshot, cases),
    evidence,
    caseDetails: { ship: cases.shipCase, hold: cases.dontShipCase, caveats: cases.caveats || [] },
  };
  return { ...record, fingerprint: JSON.stringify(recordFingerprintInput(record)) };
}

export function assertReviewedVerdictSnapshot(reviewed, current) {
  if (reviewed?.contract !== 'ReleaseVerdictSnapshot/v1'
    || reviewed?.fingerprint !== current?.fingerprint) {
    throw new Error('The live verdict evidence or reviewed decision changed. Refresh the preview before confirming.');
  }
}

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
  if (bufferedItems.length) {
    dontShipCase.push(`${countLabel(bufferedItems.length, 'issue')} ${bufferedItems.length === 1 ? 'has' : 'have'} a compressed working window due to upstream delays and will slip if not completed on time.`);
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

  const actionPlan = buildReleaseRescuePlan(snapshot, {
    releaseName: snapshot.graph.fixVersion || 'All project issues',
    doneCount,
    releaseCount: releaseItems.length,
    riskLevel,
    blockers,
    highRiskCount,
  });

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
    actionPlan,
  };
}

/**
 * Builds an actionable release-rescue plan: root-cause delay tickets,
 * story-by-story focus queue, optional Cut & Ship scope-cut recommendation,
 * and a crisp one-line agent-drafted recommendation.
 */
export function buildReleaseRescuePlan(snapshot, summary = {}) {
  const releaseName = summary.releaseName || snapshot?.graph?.fixVersion || 'this release';
  const blockers = summary.blockers || snapshot?.blast?.findings?.activeBlockers || [];
  const highRiskCount = summary.highRiskCount ?? 0;
  const doneCount = summary.doneCount ?? 0;
  const releaseCount = summary.releaseCount ?? 0;
  const ranked = rankStoriesByImpact(snapshot?.blast);
  const focusQueue = ranked.filter((item) => item.inRelease).slice(0, 8);
  const compressionPlan = buildScheduleCompressionPlan(snapshot?.blast);

  // Identify late/blocking release tickets that could be deferred to unblock the rest
  const deferCandidates = blockers
    .filter((b) => (snapshot?.graph?.nodes || []).some((n) => n.key === b.key && n.inRelease))
    .slice(0, 3);
  const deferKeys = deferCandidates.map((b) => b.key);

  let recommendedVerdict = 'Approve Release';
  let oneLineRecommendation = `Recommendation: Approve ${releaseName} (${doneCount}/${releaseCount} done, no overdue blockers) — Is this acceptable?`;
  let recommendedRationale = `No overdue blockers or unresolved high-risk historical warnings detected for ${releaseName}.`;

  if (blockers.length > 0 || highRiskCount > 0) {
    recommendedVerdict = 'Delay Release';
    const causeText = blockers.length
      ? `${blockers[0].key} is ${blockers[0].daysLate}d late`
      : `${countLabel(highRiskCount, 'high-risk historical warning')}`;
    const cutText = deferKeys.length
      ? ` (or review deferring ${deferKeys.join(', ')}, then recheck the remaining release)`
      : '';
    oneLineRecommendation = `Recommendation: Delay ${releaseName} — ${causeText}${cutText}. Is this acceptable?`;
    recommendedRationale = `Delayed ${releaseName} due to ${causeText}${highRiskCount && blockers.length ? ` and ${countLabel(highRiskCount, 'high-risk historical finding')}` : ''}.`;
  } else if (doneCount < releaseCount) {
    recommendedVerdict = 'Ship with Conditions';
    oneLineRecommendation = `Recommendation: Ship ${releaseName} with Conditions once the remaining ${releaseCount - doneCount} open tickets finish — Is this acceptable?`;
    recommendedRationale = `${doneCount}/${releaseCount} release tickets are Done; monitor remaining open work before final release.`;
  }

  return {
    rootCauseBlockers: blockers.slice(0, 5),
    focusQueue,
    deferKeys,
    cutAndShipSuggestion: deferKeys.length
      ? `If you remove ${deferKeys.join(', ')} from ${releaseName}, rerun the release checks before deciding whether the remaining scope can ship.`
      : null,
    compressionPlan,
    recommendedVerdict,
    oneLineRecommendation,
    recommendedRationale,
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

export function reviewedVerdictScope(preview, projectKey, versionId) {
  if (preview?.contract !== 'ReleaseVerdictSnapshot/v1'
    || typeof preview.versionId !== 'string' || typeof versionId !== 'string') {
    throw new Error('Review a fresh verdict with the selected Jira release before confirming.');
  }
  const key = String(projectKey || '').toUpperCase();
  const id = normalizeVersionId(versionId);
  if (!/^[A-Z][A-Z0-9_]*$/.test(key) || preview.projectKey !== key || preview.versionId !== id) {
    throw new Error('The Jira project or release changed. Review a new verdict before confirming.');
  }
  return { projectKey: key, versionId: id };
}

export function historicalFindingsForCourtroom(contract, currentIssueKeys = []) {
  const scans = Array.isArray(contract?.scans) ? contract.scans : [];
  const selected = [...new Set([
    ...currentIssueKeys,
    ...scans.map(({ issueKey }) => issueKey),
    ...(Array.isArray(contract?.errors) ? contract.errors.map(({ issueKey }) => issueKey) : []),
  ].filter(Boolean))];
  const rows = pastRiskTicketRows(scans, selected);
  const matches = new Map();
  const sources = rows.map(({ issueKey, historicalSources }) => {
    for (const finding of historicalSources) {
      const identity = sourceIdentity(finding);
      const keys = matches.get(identity) || new Set();
      if (issueKey) keys.add(String(issueKey).toUpperCase());
      matches.set(identity, keys);
    }
    return { issueKey, findings: historicalSources };
  });
  const findings = uniqueReleaseFindings(sources).map((finding) => ({
    ...finding, matchedIssueKeys: [...matches.get(sourceIdentity(finding))].sort(),
  }));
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

export function matchesPublishedVerdict(saved, { id, spaceId, title, body }) {
  return Boolean(saved && String(saved.id) === String(id)
    && String(saved.spaceId) === String(spaceId) && saved.title === title
    && saved.status === 'current' && saved.body?.storage?.value === body);
}
