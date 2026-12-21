// One source of wording and badge rules for every Ghost panel. The integrated
// Release Verdict app and the standalone Ghost app both import this file, so a
// judge who has both installed sees the same labels, counts, and mitigation UI.

export const GHOST_LABELS = {
  title: 'Past Risk Check',
  explainer: 'Checks similar past Jira stories and relevant Confluence incident docs so you do not repeat old mistakes.',
  loading: 'Past Risk Check is scanning similar Jira stories and Confluence docs...',
  scanFailedTitle: 'Past Risk Check failed',
  retry: 'Retry scan',
  rescan: 'Re-scan',
  evidenceHeading: (count) => `Related past issues & docs (${count})`,
  evidenceDisclaimer:
    'Review these past records to verify your ticket does not repeat an earlier issue.',
  mitigationHeading: 'Mitigation check',
  mitigationPlaceholder: 'Note how you addressed this (e.g. added regression test)',
  mitigationSave: 'Mark risk addressed',
  mitigationUpdate: 'Update mitigation note',
  mitigationReopen: 'Re-open warning',
  mitigationNoteLine: (note) => `Mitigation note: ${note}`,
  mitigatedBadge: 'ADDRESSED',
};

export function sourceActionQuestion(source) {
  if (source === 'CONFLUENCE' || source === 'VERDICT') {
    return 'Have you read this relevant Confluence doc explaining a past issue related to this ticket?';
  }
  return 'Have you addressed the issue that occurred on this similar past Jira story?';
}

export const SOURCE_LABELS = {
  VERDICT: 'Prior Verdict',
  CONFLUENCE: 'Confluence',
  JIRA: 'Past Jira Ticket',
};

export function ghostSourceLabel(source) {
  return SOURCE_LABELS[source] || source;
}

export function ghostRiskAppearance(level) {
  if (level === 'HIGH') return 'removed';
  if (level === 'MEDIUM') return 'moved';
  if (level === 'UNKNOWN') return 'inprogress';
  return 'success';
}

/** Why a badge says UNKNOWN: the exact source status, never a bare label. */
export function ghostUnknownReason({ jiraStatus, confluenceStatus }) {
  return `Jira history: ${jiraStatus || 'unknown'}; Confluence history: ${confluenceStatus || 'unknown'}`;
}

/** Banner title and appearance, identical in both apps. */
export function ghostBanner({ riskLevel, acknowledged }) {
  if (acknowledged) {
    return { appearance: 'success', title: 'Historical risk acknowledged' };
  }
  if (riskLevel === 'HIGH') return { appearance: 'error', title: 'Potential repeat mistake detected' };
  if (riskLevel === 'MEDIUM') return { appearance: 'warning', title: 'Potential repeat mistake detected' };
  if (riskLevel === 'LOW') return { appearance: 'confirmation', title: 'No past incident red flags detected' };
  return { appearance: 'information', title: 'Historical scan is incomplete' };
}

/** The one match count used by the heading, headline, and dashboards. */
export function ghostMatchCount(data) {
  return data?.findingsCount ?? data?.findings?.length ?? 0;
}

/** Related Jira work always names its owner; a missing one is stated. */
export function relatedWorkLabel(workItem) {
  const owner = `Assignee: ${workItem.assignee || 'Unassigned'}`;
  const reporter = workItem.reporter ? ` | Reporter: ${workItem.reporter}` : '';
  return `Related Jira work: ${workItem.key} | ${workItem.summary} | ${owner}${reporter}`;
}

// Render one entry per source, even when the graph also cites a matched page.
function keyOf(item, kind) {
  const url = String(item?.url || '');
  if (kind === 'jira') {
    const key = item.key || url.match(/\/browse\/([A-Z][A-Z0-9_]*-\d+)/i)?.[1] || item.id;
    if (key) return 'jira:' + String(key).toUpperCase();
  } else {
    const id = url.match(/\/pages\/(\d+)(?:\/|[?#]|$)/)?.[1]
      || url.match(/[?&]pageId=(\d+)(?:&|$)/)?.[1] || item.id;
    if (id) return 'page:' + id;
  }
  return kind + ':' + (url.split(/[?#]/)[0].replace(/\/$/, '') || item.title);
}
export function sourceIdentity(finding) {
  return keyOf(finding, finding.source === 'JIRA' ? 'jira' : 'page');
}
export function uniqueReleaseFindings(scans = []) {
  const bySource = new Map();
  for (const scan of scans) for (const finding of scan.findings || []) {
    const key = sourceIdentity(finding);
    const previous = bySource.get(key);
    const weight = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    if (!previous || (weight[finding.severity] || 0) > (weight[previous.severity] || 0)
      || (finding.severity === previous.severity && (finding.score || 0) > (previous.score || 0))) {
      bySource.set(key, { ...finding, issueKey: scan.issueKey });
    }
  }
  return [...bySource.values()];
}
export function ticketEvidence(findings = []) {
  const primary = uniqueReleaseFindings([{ findings }]);
  const seen = new Set(primary.map(sourceIdentity));
  const unique = (list, kind) => (list || []).filter((item) => {
    const key = keyOf(item, kind);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    groups: primary.map((finding) => ({
      ...finding,
      teamworkGraph: {
        ...finding.teamworkGraph,
        relatedJiraWorkItems: unique(finding.teamworkGraph?.relatedJiraWorkItems, 'jira'),
        linkedConfluencePages: unique(finding.teamworkGraph?.linkedConfluencePages, 'page'),
      },
    })),
    count: seen.size,
  };
}
