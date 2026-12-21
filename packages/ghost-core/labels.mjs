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
/**
 * Group same-titled Confluence records as one visible card, without treating
 * different pages as the same source. Every original link remains available.
 */
export function groupConfluenceEvidence(findings = []) {
  const grouped = new Map();
  for (const item of findings) {
    const title = String(item.title || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const key = item.source === 'CONFLUENCE' && title ? 'confluence:title:' + title : sourceIdentity(item);
    const list = grouped.get(key) || [];
    list.push(item);
    grouped.set(key, list);
  }
  const severity = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  return [...grouped].map(([evidenceGroup, items]) => {
    const sorted = [...items].sort((a, b) =>
      (severity[b.severity] || 0) - (severity[a.severity] || 0)
        || (Number(b.score) || 0) - (Number(a.score) || 0));
    const [best, ...evidenceCopies] = sorted;
    return { ...best, evidenceGroup, evidenceCopies };
  });
}

export function evidenceSpaceLabel(finding) {
  const space = String(finding?.url || '').match(/\/spaces\/([^/?#]+)/i)?.[1];
  if (!space) return 'Confluence copy';
  return space.startsWith('~') || /^%7e/i.test(space) ? 'Personal space' : 'Space ' + space;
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
    groups: groupConfluenceEvidence(primary).map((finding) => {
      const sources = [finding, ...finding.evidenceCopies];
      return {
        ...finding,
        teamworkGraph: {
          ...finding.teamworkGraph,
          relatedJiraWorkItems: unique(sources.flatMap((item) => item.teamworkGraph?.relatedJiraWorkItems || []), 'jira'),
          linkedConfluencePages: unique(sources.flatMap((item) => item.teamworkGraph?.linkedConfluencePages || []), 'page'),
        },
      };
    }),
    count: seen.size,
  };
}

const ticketSeverityRank = { HIGH: 4, MEDIUM: 3, LOW: 2, UNKNOWN: 1 };
const jiraKey = (entry) => {
  const value = entry?.issueKey || entry?.key || String(entry?.url || '').match(/\/browse\/([A-Z][A-Z0-9_]*-\d+)/i)?.[1] || entry?.id;
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/i.test(value) ? value.toUpperCase() : '';
};

export function pastRiskTicketRows(scans = [], currentIssueKeys = []) {
  const selected = new Set(currentIssueKeys.map((key) => String(key).toUpperCase()));
  const sortKey = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', { numeric: true });
  return scans.map((scan) => {
    const releaseLinks = new Map();
    const rememberCurrent = (entry) => {
      const key = jiraKey(entry);
      if (!key || key === String(scan.issueKey).toUpperCase()) return;
      if (!releaseLinks.has(key)) releaseLinks.set(key, { ...entry, key });
    };
    for (const entry of scan.currentReleaseLinks || []) {
      if (entry.scope === 'active' || entry.scope === 'linked' || !selected.size || selected.has(jiraKey(entry))) rememberCurrent(entry);
    }
    const historicalSources = uniqueReleaseFindings([scan]).flatMap((finding) => {
      for (const item of finding.teamworkGraph?.relatedJiraWorkItems || []) {
        if (selected.has(jiraKey(item))) rememberCurrent(item);
      }
      if (finding.source === 'JIRA' && selected.has(jiraKey({ ...finding, issueKey: undefined }))) {
        rememberCurrent({ ...finding, issueKey: undefined });
        return [];
      }
      return [finding];
    }).sort((a, b) => (ticketSeverityRank[b.severity] || 0) - (ticketSeverityRank[a.severity] || 0)
      || sortKey(sourceIdentity(a), sourceIdentity(b)));
    return {
      ...scan, historicalSources, historicalSourceCount: historicalSources.length,
      currentReleaseLinks: [...releaseLinks.values()].sort((a, b) => sortKey(a.key, b.key)),
    };
  }).sort((a, b) => (ticketSeverityRank[b.riskLevel] || 0) - (ticketSeverityRank[a.riskLevel] || 0)
    || sortKey(a.issueKey, b.issueKey));
}
