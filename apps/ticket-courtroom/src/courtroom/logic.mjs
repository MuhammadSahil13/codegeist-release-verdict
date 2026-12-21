const order = new Map([['HIGH', 3], ['MEDIUM', 2], ['LOW', 1]]);

const titleKey = (title) => String(title || '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');

// Same-titled Confluence pages appear as one item while their distinct source links remain available.
// Jira evidence stays separate by issue key, even when two issue summaries match.
export function groupCourtroomEvidence(findings) {
  const groups = new Map();
  for (const item of findings) {
    const identity = item.source === 'JIRA'
      ? 'JIRA:' + (item.id || item.url || titleKey(item.title))
      : 'CONFLUENCE:' + (titleKey(item.title) || item.id || item.url);
    let group = groups.get(identity);
    if (!group) {
      group = { ...item, groupKey: identity, sources: [] };
      groups.set(identity, group);
    }
    if ((order.get(item.severity) || 0) > (order.get(group.severity) || 0)) {
      group.severity = item.severity;
      group.snippet = item.snippet;
    }
    if (item.url && !group.sources.some((source) => source.url === item.url)) {
      const space = item.url.match(/\/(?:spaces)\/([^/]+)\//)?.[1] || '';
      group.sources.push({ url: item.url, label: !space ? 'Open evidence' : space.startsWith('~') ? 'Personal space' : 'Space ' + space });
    }
  }
  return [...groups.values()];
}

export function buildCourtroomCases(snapshot) {
  const releaseItems = snapshot.graph.nodes.filter((issue) => issue.inRelease);
  const doneCount = releaseItems.filter((issue) => issue.done).length;
  const blockers = snapshot.blast.findings.activeBlockers;
  const blockedItems = snapshot.blast.findings.blockedItems;
  const bufferedItems = snapshot.blast.findings.bufferedItems || [];
  const historical = groupCourtroomEvidence([
    ...snapshot.history.jiraFindings,
    ...snapshot.history.confluenceFindings,
  ]);
  const highRiskCount = historical.filter((finding) => finding.severity === 'HIGH').length;
  const mediumRiskCount = historical.filter((finding) => finding.severity === 'MEDIUM').length;
  const incomplete = snapshot.history.confluenceStatus !== 'ok' || snapshot.graph.partial
    || snapshot.graph.limited || Boolean(snapshot.blast.cycles?.length);
  const riskLevel = blockers.length || highRiskCount
    ? 'HIGH'
    : blockedItems.length || bufferedItems.length || mediumRiskCount ? 'MEDIUM'
      : incomplete || !releaseItems.length ? 'UNKNOWN' : 'LOW';

  // Positive signals belong under Ship; risks, gaps and uncertainty are listed separately.
  const shipCase = [];
  if (doneCount) shipCase.push(doneCount + ' of ' + releaseItems.length + ' selected Jira issues are Done.');
  if (releaseItems.length && !incomplete && !blockers.length) {
    shipCase.push('No overdue dependency blockers appeared in the current Jira snapshot.');
  }
  if (releaseItems.length && !incomplete && !highRiskCount && !mediumRiskCount) {
    shipCase.push('No high- or medium-risk historical matches were returned.');
  }

  const dontShipCase = [];
  blockers.slice(0, 5).forEach((item) => {
    dontShipCase.push(item.key + ' is ' + item.daysLate + ' day(s) late and blocks ' + item.blocks.join(', ') + '.');
  });
  if (blockedItems.length) dontShipCase.push(blockedItems.length + ' issue(s) have dependency impact or unresolved blocker dates.');
  if (bufferedItems.length) dontShipCase.push(bufferedItems.length + ' issue(s) are using scheduling buffer.');
  historical.filter((finding) => finding.severity === 'HIGH' || finding.severity === 'MEDIUM')
    .slice(0, 5).forEach((finding) => dontShipCase.push('Historical risk: ' + (finding.title || finding.source || 'review the matching record') + '.'));

  const caveats = ['This app cannot see automated test or QA results. Verify those separately.'];
  if (!releaseItems.length) caveats.push('No Jira issues were returned for this selection.');
  if (releaseItems.length > doneCount) caveats.push((releaseItems.length - doneCount) + ' selected issues are not marked Done.');
  if (snapshot.history.confluenceStatus !== 'ok') caveats.push('Confluence history is incomplete. Verify the source and permissions.');
  if (snapshot.graph.partial || snapshot.graph.limited) caveats.push('Jira dependency links are incomplete.');
  if (snapshot.blast.cycles?.length) caveats.push('Some work items block each other; projected dates are not reliable until the links are corrected.');
  return {
    projectKey: snapshot.graph.projectKey,
    fixVersion: snapshot.graph.fixVersion || 'All project issues',
    releaseCount: releaseItems.length,
    doneCount, riskLevel, blockers, blockedItems, highRiskCount, mediumRiskCount,
    shipCase, dontShipCase, caveats, historicalFindings: historical,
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
  return typeof value === 'string' && /^~?[A-Z0-9][A-Z0-9:_-]{0,253}$/i.test(value);
}

export const isConfirmedVerdict = (confirmed) => confirmed === true;

export function preferredCourtroomSpace(spaces) {
  const valid = spaces.filter((space) => validSpaceKey(space.key));
  return (valid.find((space) => space.key === 'SD') || (valid.length === 1 ? valid[0] : null))?.key || '';
}

// Saved decisions summarize these same sources; do not feed them back as new risk evidence.
export function isCourtroomDecision(title) {
  return /^(?:Release Verdict|Ticket Courtroom)\s*[-–—]/i.test(String(title || '').trim());
}
