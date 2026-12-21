const DEFAULT_ENRICHMENT_BUDGET_MS = 2500;

function unavailable(jiraFindings, confluenceFindings, reason) {
  return {
    jiraFindings: jiraFindings.map(({ graphIssueId, ...finding }) => finding),
    confluenceFindings,
    status: {
      status: 'unavailable', requested: 0, succeeded: 0, empty: 0,
      failed: 0, truncated: 0, sourceCount: 0, errors: [],
      reason,
      message: 'Jira and Confluence search results are still available.',
    },
  };
}

export async function enrichGhostWithinBudget(input, enrich, {
  budgetMs = DEFAULT_ENRICHMENT_BUDGET_MS,
  setDeadline = setTimeout,
  clearDeadline = clearTimeout,
} = {}) {
  const { jiraFindings, confluenceFindings } = input;
  let deadline;
  try {
    const timeout = new Promise((resolve) => {
      deadline = setDeadline(() => resolve(unavailable(jiraFindings, confluenceFindings,
        'Teamwork Graph did not finish in time.')), budgetMs);
    });
    const enrichment = Promise.resolve().then(() => enrich({
      ...input,
      jiraFindings: jiraFindings.map((finding) => ({ ...finding })),
      confluenceFindings: confluenceFindings.map((finding) => ({ ...finding })),
    })).catch(() => unavailable(jiraFindings, confluenceFindings,
      'Teamwork Graph could not load related evidence.'));
    return await Promise.race([timeout, enrichment]);
  } finally {
    clearDeadline(deadline);
  }
}
