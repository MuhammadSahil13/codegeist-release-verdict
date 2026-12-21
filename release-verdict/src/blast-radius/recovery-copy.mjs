export function recoveryExplanation(live, simulated, graph, incomplete) {
  const before = live?.findings.impliedReleaseDate;
  const after = simulated?.findings.impliedReleaseDate;
  const target = graph?.releaseDate;
  if (incomplete || !before || !after) return 'A date recovery estimate is unavailable because the schedule could not be verified.';
  if (before === after) return `The model still projects ${after}. Any buffer shown absorbs the slip without moving this date.`;
  return `Projected ship date: ${before} live → ${after} in this simulation.${target && after > target
    ? ` To recover the Jira target of ${target}, review the impacted chain and confirm capacity before changing work or dates.`
    : ' Review the impacted chain before changing work or dates.'}`;
}
