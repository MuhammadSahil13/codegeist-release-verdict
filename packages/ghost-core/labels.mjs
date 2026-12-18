// One source of wording and badge rules for every Ghost panel. The integrated
// Release Verdict app and the standalone Ghost app both import this file, so a
// judge who has both installed sees the same labels, counts, and mitigation UI.

export const GHOST_LABELS = {
  title: 'Ghost of Projects Past',
  loading: 'Ghost of Projects Past is checking Jira history and Confluence...',
  scanFailedTitle: 'Ghost scan failed',
  retry: 'Retry scan',
  rescan: 'Re-scan',
  evidenceHeading: (count) => `Evidence to review (${count})`,
  evidenceDisclaimer:
    'Historical matches are evidence to review, not proof that the current work is affected.',
  mitigationHeading: 'Mitigation check',
  mitigationPlaceholder: 'Describe the mitigation and link to its verification evidence',
  mitigationSave: 'Mark risk addressed',
  mitigationUpdate: 'Update mitigation note',
  mitigationReopen: 'Re-open warning',
  mitigationNoteLine: (note) => `Mitigation note: ${note}`,
  mitigatedBadge: 'MITIGATED',
};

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
