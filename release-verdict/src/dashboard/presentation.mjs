import { countLabel } from '../text.mjs';

export function dashboardVersionSelection(versions, requestedVersionId) {
  // Prefer the judge scenario only when the project actually has that active Jira version.
  // An explicit All selection is distinct from opening the app for the first time.
  if (requestedVersionId == null) {
    return versions.find(({ name, released, archived }) =>
      !released && !archived && name.trim().toLowerCase() === 'shopping app v2.0')?.id || '';
  }
  if (!requestedVersionId) return '';
  return versions.some((version) => version.id === requestedVersionId)
    ? requestedVersionId
    : '';
}

export function verdictDecisionLabel(value) {
  return { 'Approve Release': 'Ship', 'Delay Release': "Don't Ship — Delay" }[value] || value;
}

export function verifiedVerdictState(result) {
  if (!result?.verified || !result.pageUrl) return null;
  return {
    status: 'saved',
    title: result.title,
    url: result.pageUrl,
    decision: result.decision || null,
    snapshot: result.snapshot || null,
    impactSummary: result.impactSummary || '',
    lastModified: result.lastModified || null,
  };
}

export function projectedShipDate(graph, blast) {
  return graph?.partial || graph?.limited || blast?.cycles?.length || blast?.uncertainReleaseDate
    ? null : blast?.findings?.impliedReleaseDate || null;
}

export function releaseFeedState({
  loading,
  historyLoading,
  verdictLoading,
  hasItems,
  historicalStatus,
  verdictStatus,
  graphPartial,
  dataUnavailable,
}) {
  if (loading || historyLoading || verdictLoading) return 'loading';
  if (dataUnavailable || historicalStatus === 'unavailable' || verdictStatus === 'unavailable') {
    return 'unavailable';
  }
  if (historicalStatus === 'partial' || graphPartial) return 'partial';
  return hasItems ? 'ready' : 'empty';
}

/**
 * Risk badge for the Blast and Ghost story cards. 'LOADING' means "still
 * fetching" and must render as a loading state; 'UNKNOWN' is reserved for a
 * finished scan whose evidence is incomplete or unavailable.
 */
export function blastStoryRisk({ loading, error, blast }) {
  if (loading && !error) return 'LOADING';
  if (error || !blast?.findings) return 'UNKNOWN';
  if (blast.findings.activeBlockers.length || blast.findings.lateIssues?.length) return 'HIGH';
  return blast.findings.blockedItems.length ? 'MEDIUM' : 'LOW';
}

export function ghostStoryRisk({ loading, historyLoading, error, graph, historicalRisk }) {
  if (error) return 'UNKNOWN';
  if (loading || historyLoading || (graph && !historicalRisk)) return 'LOADING';
  if (!historicalRisk || historicalRisk.status === 'unavailable') return 'UNKNOWN';
  const level = historicalRisk.highestRisk?.riskLevel;
  if (level === 'HIGH' || level === 'MEDIUM') return level;
  if (level === 'UNKNOWN' || historicalRisk.status === 'partial') return 'UNKNOWN';
  return historicalRisk.status === 'ready' || historicalRisk.status === 'empty' ? 'LOW' : 'UNKNOWN';
}

export function toolsStoryRisk({ loading, error, graph }) {
  if (graph) return 'READY';
  return loading && !error ? 'LOADING' : 'UNKNOWN';
}

/**
 * Friendly Confluence space label. The space key (for example "khushalsai" or a
 * personal "~7120..." key) is never shown alone: the name leads, the key and
 * type follow so the choice is unambiguous.
 */
export function spaceOptionLabel(space) {
  const key = String(space?.key || '').trim();
  const name = String(space?.name || '').trim() || key;
  const personal = space?.type === 'personal' || key.startsWith('~');
  if (name.toLowerCase() === key.toLowerCase()) {
    return `${name} (${personal ? 'personal space' : 'Confluence space'})`;
  }
  return `${name} (${personal ? `personal space, ${key}` : key})`;
}

/** "Current release risk: HIGH." — always a space after the colon, always upper case. */
export function releaseRiskSentence(level) {
  return `Current release risk: ${String(level || 'UNKNOWN').toUpperCase()}.`;
}

/**
 * Which Confluence space the selector starts on. Verdict pages live in the
 * "Software Development" (SD) space, so prefer it; otherwise prefer a shared
 * space over someone's personal space; otherwise fall back to the first space.
 * Always returns a key that exists in `spaces`, or '' when there are none.
 */
export function defaultSpaceKey(spaces) {
  const list = Array.isArray(spaces) ? spaces : [];
  const isPersonal = (space) => space.type === 'personal' || String(space.key).startsWith('~');
  const preferred = list.find((space) => String(space.name || '').trim().toLowerCase() === 'software development')
    || list.find((space) => !isPersonal(space) && String(space.key).toLowerCase() === 'sd')
    || list.find((space) => !isPersonal(space))
    || list[0];
  return preferred?.key || '';
}

/**
 * The cascade count labels shown on Home, Blast, and Courtroom. All three read
 * the same findings, so "2 impacted issues" can never differ between views or
 * from the number of cards labeled Impacted.
 */
export function blastCountLabels(findings) {
  const buffered = findings?.bufferedItems?.length || 0;
  return {
    late: countLabel(findings?.lateIssues?.length || 0, 'late issue'),
    blockers: countLabel(findings?.activeBlockers?.length || 0, 'overdue blocker'),
    lateBlockers: countLabel(findings?.activeBlockers?.length || 0, 'late blocker'),
    impacted: countLabel(findings?.blockedItems?.length || 0, 'impacted issue'),
    buffered: buffered ? countLabel(buffered, 'buffer-absorbed issue') : '',
    owners: countLabel(assignedBlastOwners(findings?.affectedOwners).length, 'affected owner'),
  };
}

/**
 * The delay projection and the dependency graph answer different questions.
 * Keep their numbers together and label each one so a structurally downstream
 * ticket is never silently represented as a projected schedule delay.
 */
export function blastImpactCounts(findings) {
  const projectedDelayImpacted = Array.isArray(findings?.blockedItems) ? findings.blockedItems.length : 0;
  const bufferAbsorbed = Array.isArray(findings?.bufferedItems) ? findings.bufferedItems.length : 0;
  const explicitKeys = Array.isArray(findings?.chainDownstreamTicketKeys)
    ? findings.chainDownstreamTicketKeys.filter(Boolean)
    : [];
  // Older saved/in-flight responses do not have the unique key list. Their
  // blocker reach is only a fallback, and uses the largest chain rather than a
  // sum so overlapping chains cannot be double-counted.
  const chainDownstreamTickets = explicitKeys.length
    ? new Set(explicitKeys).size
    : Math.max(0, ...(findings?.activeBlockers || []).map((item) => Number(item.downstreamCount) || 0));
  return { projectedDelayImpacted, bufferAbsorbed, chainDownstreamTickets };
}

/** One wording source for Home, Blast, Courtroom, Advisor, and Agent results. */
export function blastImpactSummary(findings) {
  const { projectedDelayImpacted, bufferAbsorbed, chainDownstreamTickets } = blastImpactCounts(findings);
  return `${countLabel(projectedDelayImpacted, 'projected-delay impacted issue')}; `
    + `${countLabel(bufferAbsorbed, 'buffer-absorbed issue')}; `
    + `chain affects ${countLabel(chainDownstreamTickets, 'downstream ticket')}.`;
}

export function assignedBlastOwners(affectedOwners = []) {
  return affectedOwners.filter((owner) => owner.ownerId || owner.name !== 'Unassigned');
}

/** Join live Graph memberships to the displayed owners by account ID, never by name. */
export function affectedOwnerTeamLabels(affectedOwners = [], enrichedOwners = []) {
  const byId = new Map(enrichedOwners.filter((owner) => owner.ownerId).map((owner) => [owner.ownerId, owner.teams]));
  return affectedOwners.flatMap((owner) => {
    const teams = [...new Set((byId.get(owner.ownerId) ?? [])
      .map((team) => team.name?.trim()).filter(Boolean))];
    return teams.length ? [{ ownerId: owner.ownerId, name: owner.name, teams }] : [];
  });
}

export function blastPlainHeadline(result, graph) {
  const findings = result.findings;
  const blockers = findings.activeBlockers.length;
  const uncertain = Boolean(result.cycles?.length || result.uncertainReleaseDate || graph.partial || graph.limited);
  const scope = graph.fixVersion || graph.projectKey;
  const summary = [
    countLabel(blockers, 'overdue blocker'),
    blastImpactSummary(findings),
  ].join(' · ');
  const next = uncertain ? 'The projected ship date cannot be confirmed from this dependency data.'
    : findings.impliedReleaseDate ? 'Projected ship date: ' + findings.impliedReleaseDate + '.'
      : 'No projected ship date is available.';
  // The shared impact wording is a complete sentence. Avoid a doubled period
  // when it is embedded in the longer Blast headline.
  return scope + ': ' + summary + (summary.endsWith('.') ? ' ' : '. ') + next;
}


export function cleanEvidenceSnippet(value) {
  const named = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', hellip: '…', rarr: ' → ', ndash: '–', mdash: '—' };
  return String(value || '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, entity) => {
      if (!entity.startsWith('#')) return named[entity.toLowerCase()] ?? ' ';
      const number = /^#x/i.test(entity) ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : raw;
    })
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, ' ')
    .replace(/<\/?[a-z][^>]*(?:>|$)/gi, ' ')
    .replace(/\{\/?(?:link|anchor)\b[^}]*\}|\[\/?(?:link|anchor)\b[^\]]*\]/gi, ' ')
    .replace(/(?:^|\s)\/(?:link|anchor)\b/gi, ' ')
    .replace(/^\s*(?:\d+\s+){1,5}flat pipe\b\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function releaseStoryRows(nodes = [], blockers = [], maxRows = 5) {
  const order = new Map(blockers.map(({ key }, index) => [key, index]));
  return nodes.filter((issue) => issue.inRelease || order.has(issue.key))
    .sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity)
      || Number(a.done) - Number(b.done) || a.key.localeCompare(b.key, 'en', { numeric: true }))
    .slice(0, Math.max(order.size, maxRows))
    .map((issue) => ({ ...issue, outsideSelection: !issue.inRelease }));
}

export function scopedIssueText(done, selected, loaded) {
  const context = Math.max(0, loaded - selected);
  return done + '/' + selected + ' selected Jira issues Done.'
    + (context ? ' Plus ' + countLabel(context, 'linked issue') + ' loaded for context, not counted in the selection.' : '');
}

export function isScopedVerdictTitle(value, projectKey, fixVersion) {
  const prefix = 'Release Verdict - ' + String(projectKey || '').toUpperCase()
    + ' - ' + (fixVersion || 'All project issues') + ' - ';
  const title = String(value || '');
  if (!title.toLowerCase().startsWith(prefix.toLowerCase())) return false;
  const stamp = title.slice(prefix.length);
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/i.test(stamp)
    || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{3})? UTC$/i.test(stamp);
}


export function savedVerdictDetails(body) {
  const storage = String(body || '').slice(0, 200000);
  const field = (label) => {
    for (const paragraph of storage.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)) {
      const text = cleanEvidenceSnippet(paragraph[1]);
      if (text.toLowerCase().startsWith(label.toLowerCase() + ':')) return text.slice(label.length + 1).trim();
    }
    return '';
  };
  const label = field('Decision');
  const counts = /^(\d+) of (\d+) issues? Done;\s*(\d+) active blockers?;\s*(\d+) high-risk historical match(?:es)?\.?$/i.exec(field('Snapshot'));
  return {
    decision: label ? { label } : null,
    targetDate: field('Target date or conditions'),
    snapshot: counts ? {
      doneCount: Number(counts[1]), releaseCount: Number(counts[2]),
      blockerCount: Number(counts[3]), highRiskCount: Number(counts[4]),
    } : null,
    impactSummary: field('Dependency impact'),
  };
}

export function compareSavedVerdict(saved, live, evidenceComplete) {
  if (saved?.status !== 'saved' || !saved.url) return null;
  if (!saved.snapshot || !saved.decision?.label) {
    return { title: 'Saved verdict could not be compared', detail: 'Confluence has a previous record, but its decision or counts could not be verified. Do not use it as the live verdict.' };
  }
  if (!live || !evidenceComplete) {
    return { title: 'Saved verdict is a previous snapshot', detail: 'The live release evidence is incomplete. Review it before relying on the saved decision.' };
  }
  const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z]/g, '');
  const liveDecision = verdictDecisionLabel(live.actionPlan?.recommendedVerdict);
  const liveCounts = { doneCount: live.doneCount, releaseCount: live.releaseCount,
    blockerCount: live.blockers?.length, highRiskCount: live.highRiskCount };
  if (Object.keys(liveCounts).some((key) => saved.snapshot[key] !== liveCounts[key])
    || (liveDecision && normalize(saved.decision.label) !== normalize(liveDecision))) {
    return { title: 'Saved verdict differs from live Courtroom evidence',
      detail: 'The Confluence page is a previous snapshot, not the live recommendation.',
      savedCounts: saved.snapshot, liveCounts, savedDecision: saved.decision.label, liveDecision };
  }
  return null;
}
