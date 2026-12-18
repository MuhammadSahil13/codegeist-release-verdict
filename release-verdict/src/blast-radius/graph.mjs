const DAY = 86_400_000;
const asDay = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().slice(0, 10) === value
    ? milliseconds / DAY : null;
};
const date = (day) => Number.isFinite(day) ? new Date(day * DAY).toISOString().slice(0, 10) : null;

// Jira represents the same relationship on both tickets. Its outward "blocks"
// points at the dependent, and its inward "is blocked by" points at the blocker.
export function blockingLinks(issue) {
  return (issue.fields?.issuelinks ?? []).flatMap((link) => {
    const normalize = (value) => value?.trim().toLowerCase();
    const edges = [];
    if (normalize(link.type?.outward) === 'blocks' && link.outwardIssue?.key) {
      edges.push([issue.key, link.outwardIssue.key]);
    }
    if (normalize(link.type?.inward) === 'is blocked by' && link.inwardIssue?.key) {
      edges.push([link.inwardIssue.key, issue.key]);
    }
    return edges;
  });
}

export function normalizeIssue(issue, inRelease) {
  const f = issue.fields ?? {};
  const owner = f.assignee;
  return {
    key: issue.key,
    summary: f.summary ?? issue.key,
    assignee: owner?.displayName ?? 'Unassigned',
    ownerId: owner?.accountId ?? null,
    status: f.status?.name ?? 'Unknown',
    priority: f.priority?.name ?? 'Unknown',
    done: f.status?.statusCategory?.key === 'done',
    plannedDate: asDay(f.duedate) === null ? null : f.duedate,
    // v1 uses due dates only; do not infer duration from story points or effort.
    remainingDays: 0,
    groups: [...new Set([...(f.components ?? []).map((component) => component.name), ...(f.labels ?? [])].filter(Boolean))],
    inRelease,
  };
}

function index(nodes, edges) {
  const next = new Map(nodes.map(({ key }) => [key, []]));
  const previous = new Map(nodes.map(({ key }) => [key, []]));
  const deduped = new Set();
  for (const [from, to] of edges) {
    if (!next.has(from) || !next.has(to)) continue;
    const id = JSON.stringify([from, to]);
    if (deduped.has(id)) continue;
    deduped.add(id);
    next.get(from).push(to);
    previous.get(to).push(from);
  }
  return { next, previous };
}

function scheduleOrder(next) {
  const visiting = new Map(), finished = new Set(), path = [], order = [];
  const cycles = [], ignored = new Set();
  function visit(key) {
    if (finished.has(key)) return;
    visiting.set(key, path.length);
    path.push(key);
    for (const target of next.get(key)) {
      if (visiting.has(target)) {
        cycles.push([...path.slice(visiting.get(target)), target]);
        ignored.add(JSON.stringify([key, target]));
      } else visit(target);
    }
    path.pop();
    visiting.delete(key);
    finished.add(key);
    order.push(key);
  }
  for (const key of next.keys()) visit(key);
  return { order: order.reverse(), cycles, ignored };
}

function walk(start, edges, allowed) {
  const seen = new Set([start]), queue = [start];
  for (let i = 0; i < queue.length; i += 1) {
    for (const key of edges.get(queue[i])) {
      if (!seen.has(key) && allowed(queue[i], key)) {
        seen.add(key);
        queue.push(key);
      }
    }
  }
  return queue.slice(1);
}

export function computeBlastRadius(input, simulation) {
  const { nodes, edges, projectKey, fixVersion, computedAt, today, releaseDate } = input;
  const now = asDay(today);
  if (now === null) throw new Error('A valid Jira calendar date is required.');
  const byKey = new Map(nodes.map((issue) => [issue.key, issue]));
  const { next, previous } = index(nodes, edges);
  const { order, cycles, ignored } = scheduleOrder(next);
  const validEdge = (from, to) => !ignored.has(JSON.stringify([from, to]));
  const done = (key) => byKey.get(key).done;
  const results = new Map();
  const slip = simulation && Number.isInteger(simulation.days) && simulation.days >= 0 && simulation.days <= 60
    ? simulation.days : 0;

  function calculate(key) {
    const node = byKey.get(key);
    const due = asDay(node.plannedDate);
    const upstream = previous.get(key);
    const daysLate = !node.done && due !== null ? Math.max(0, now - due) : 0;
    const blockers = upstream.filter((parent) => validEdge(parent, key) && !done(parent));
    const blockingNow = blockers.filter((parent) => results.get(parent).hasDelay);
    const known = blockers.map((parent) => results.get(parent)).filter((parent) => parent.finish !== null)
      .sort((a, b) => b.finish - a.finish || b.chain.length - a.chain.length);
    const latest = known[0];
    const unknownRisk = blockingNow.some((parent) => results.get(parent).unknownRisk);
    const afterBlockers = latest ? latest.finish + node.remainingDays : -Infinity;
    const liveOwn = due === null ? -Infinity : Math.max(due, now);
    const projected = Math.max(liveOwn, afterBlockers);
    const simulated = !node.done && key === simulation?.key ? slip : 0;
    const delayedByDependency = due !== null && afterBlockers > due;
    const hasUndatedDependency = due === null && blockers.length > 0;
    const inherited = !node.done && (delayedByDependency || unknownRisk || hasUndatedDependency);
    const finish = node.done || due === null ? null : projected + simulated;
    const hasDelay = !node.done && (daysLate > 0 || inherited || simulated > 0);
    const uncertainty = !node.done && (unknownRisk || (due === null && (blockers.length > 0 || simulated > 0)));
    const ownRoot = daysLate > 0 || simulated > 0;
    const absorbedSlack = !node.done && due !== null && afterBlockers <= due && blockingNow.length
      ? Math.max(...blockingNow.map((parent) => results.get(parent).delayDays)) : 0;
    return {
      ...node,
      finish, daysLate, hasDelay, unknownRisk: uncertainty,
      state: node.done ? 'neutral' : ownRoot ? 'late' : inherited ? 'impacted' : absorbedSlack ? 'buffered' : 'neutral',
      impactedDate: hasDelay && due !== null ? date(finish) : null,
      absorbedSlack,
      delayDays: finish !== null && due !== null ? Math.max(0, finish - due) : 0,
      simulated,
      upstream, downstream: next.get(key),
      blockedBy: node.done ? [] : blockers.filter((parent) =>
        due === null || results.get(parent).unknownRisk
        || (results.get(parent).finish !== null && results.get(parent).finish + node.remainingDays > due)),
      level: Math.max(0, ...upstream.filter((parent) => validEdge(parent, key)).map((parent) => results.get(parent).level + 1)),
      chain: !node.done && latest && afterBlockers >= liveOwn && (inherited || blockingNow.length)
        ? [...latest.chain, key] : [key],
    };
  }

  for (const key of order) results.set(key, calculate(key));
  const items = order.map((key) => results.get(key));
  const activeBlockers = items.filter((item) => item.state === 'late').flatMap((item) => {
    const blocks = item.downstream.filter((key) => !done(key) && validEdge(item.key, key));
    if (!blocks.length) return [];
    return [{
      key: item.key, summary: item.summary, assignee: item.assignee === 'Unassigned' ? null : item.assignee, daysLate: item.daysLate,
      blocks, downstreamCount: walk(item.key, next, (from, to) => !done(to) && validEdge(from, to)).length,
    }];
  });
  // Every late item, whether or not it still blocks open work. A late item with
  // nothing downstream is not an "active blocker", but it is still late and the
  // cascade shows it, so the headline must be able to count it.
  const lateIssues = items.filter((item) => item.state === 'late').map((item) => ({
    key: item.key, summary: item.summary,
    assignee: item.assignee === 'Unassigned' ? null : item.assignee,
    daysLate: item.daysLate,
    blocksOpenWork: activeBlockers.some((blocker) => blocker.key === item.key),
  }));
  const buffered = items.filter((item) => item.state === 'buffered');
  const impacted = items.filter((item) => item.state === 'impacted');
  const cascadeKeys = new Set(items
    .filter((item) => item.state !== 'neutral')
    .map((item) => item.key));
  const upstreamQueue = [...cascadeKeys];
  for (let cursor = 0; cursor < upstreamQueue.length; cursor += 1) {
    const item = byKey.get(upstreamQueue[cursor]);
    for (const parent of item?.upstream || []) {
      if (!cascadeKeys.has(parent)) {
        cascadeKeys.add(parent);
        upstreamQueue.push(parent);
      }
    }
  }
  const owners = new Map();
  const unassignedTicketKeys = [];
  for (const item of items.filter((issue) => issue.state !== 'neutral')) {
    // "Unassigned" is not a person, so it must not inflate the owner count.
    if (!item.ownerId && item.assignee === 'Unassigned') {
      unassignedTicketKeys.push(item.key);
      continue;
    }
    const id = item.assignee.trim().toLowerCase();
    const owner = owners.get(id) ?? { ownerId: item.ownerId, name: item.assignee, ticketKeys: [] };
    if (!owner.ownerId && item.ownerId) owner.ownerId = item.ownerId;
    owner.ticketKeys.push(item.key);
    owners.set(id, owner);
  }
  const candidates = items.filter((item) => item.hasDelay && (item.inRelease || item.chain.some((key) => byKey.get(key).inRelease)));
  const critical = candidates.filter((item) => item.finish !== null)
    .sort((a, b) => b.finish - a.finish || b.chain.length - a.chain.length)[0];
  const knownDate = Math.max(asDay(releaseDate) ?? -Infinity, critical?.finish ?? -Infinity);
  return {
    items, cycles,
    uncertainReleaseDate: candidates.some((item) => item.unknownRisk),
    findings: {
      projectKey, fixVersion: fixVersion ?? '', computedAt,
      riskLevel: activeBlockers.length ? 'high' : impacted.length ? 'medium' : 'low',
      activeBlockers,
      lateIssues,
      blockedItems: impacted.map(({ key, summary, assignee, plannedDate, impactedDate, blockedBy }) =>
        ({ key, summary, assignee: assignee === 'Unassigned' ? null : assignee, plannedDate, impactedDate, blockedBy })),
      bufferedItems: buffered.map(({ key, summary, assignee, plannedDate, absorbedSlack }) =>
        ({ key, summary, assignee: assignee === 'Unassigned' ? null : assignee, plannedDate, absorbedSlack })),
      affectedOwners: Array.from(owners.values()),
      unassignedTicketKeys,
      cascadeKeys: [...cascadeKeys],
      impliedReleaseDate: date(knownDate),
      criticalChain: critical?.chain ?? [],
    },
  };
}
