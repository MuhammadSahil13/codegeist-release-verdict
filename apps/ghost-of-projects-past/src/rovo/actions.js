import { readIssue, searchHistoricalRecords } from '../ghost/service';

const actionInput = (request) => request?.payload && typeof request.payload === 'object'
  ? request.payload
  : request || {};

export async function fetchTicketForKeywords(request) {
  const input = actionInput(request);
  try {
    const { issue, keywords } = await readIssue(input.issueKey);
    return {
      issueKey: issue.key,
      projectKey: issue.projectKey,
      summary: issue.summary,
      description: issue.description.slice(0, 1500),
      labels: issue.labels,
      components: issue.components,
      keywords,
    };
  } catch (error) {
    return { error: error?.message || 'Could not load the Jira issue.' };
  }
}

export async function searchPastMistakesByKeywords(request) {
  const input = actionInput(request);
  try {
    return await searchHistoricalRecords({
      projectKey: input.projectKey,
      issueKey: input.issueKey || '',
      keywords: input.keywords,
      siteUrl: request?.context?.siteUrl || '',
    });
  } catch (error) {
    return { error: error?.message || 'Could not search historical records.' };
  }
}
