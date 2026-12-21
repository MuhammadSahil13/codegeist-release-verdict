// Presentation only: retain the graph's scheduling and API findings as-is.
export function displayState(issue) {
  return !issue.done && issue.state === 'neutral' && issue.absorbedSlack > 0
    ? 'buffered' : issue.state;
}

export function summarizeBlastPresentation(graph, result) {
  const { items, findings, cycles } = result;
  const impacted = items.filter((item) => displayState(item) === 'impacted');
  const buffered = items.filter((item) => displayState(item) === 'buffered');
  const late = items.filter((item) => displayState(item) === 'late');
  const owners = new Map();
  let unassigned = 0;
  for (const item of [...impacted, ...buffered]) {
    if (!item.ownerId && (!item.assignee || item.assignee === 'Unassigned')) {
      unassigned += 1;
      continue;
    }
    const id = item.ownerId || item.assignee;
    const owner = owners.get(id) ?? { name: item.assignee, ticketKeys: [] };
    owner.ticketKeys.push(item.key);
    owners.set(id, owner);
  }

  // A partial graph or a cycle can produce an estimate internally. Do not
  // present that estimate as a dependable date, even in the live baseline.
  const dateUncertain = Boolean(result.uncertainReleaseDate || graph.partial || graph.limited || cycles.length);
  return {
    late, impacted, buffered, owners: [...owners.values()], unassigned,
    dateUncertain,
    projectedReleaseDate: dateUncertain ? null : findings.impliedReleaseDate,
  };
}
export function blastScopeCounts(graph) {
  return { selected: graph.releaseCount, linkedContext: graph.nodes.filter((issue) => !issue.inRelease).length };
}
