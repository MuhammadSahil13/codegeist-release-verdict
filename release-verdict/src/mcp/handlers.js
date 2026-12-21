import {
  checkReleaseReadiness,
  getHistoricalRisks,
  getPrioritySprintStories,
  matchActiveStory,
  startOrUpdateStory,
} from './service';

function getSiteUrl(context = {}) {
  if (typeof context.siteUrl === 'string') return context.siteUrl;
  const contextualUrl = context.jira?.url || context.confluence?.url || '';
  return /^https:\/\/[^/]+/i.exec(contextualUrl)?.[0] || '';
}

export async function checkReleaseReadinessTool(payload = {}) {
  const input = payload.payload || payload;
  const siteUrl = getSiteUrl(payload.context || input.context);
  try {
    return await checkReleaseReadiness({
      projectKey: input.projectKey,
      fixVersion: input.fixVersion || '',
      siteUrl,
    });
  } catch (error) {
    return { contract: 'ReleaseReadiness/v1', error: error?.message || 'Readiness check failed.' };
  }
}

export async function getHistoricalRisksTool(payload = {}) {
  const input = payload.payload || payload;
  const siteUrl = getSiteUrl(payload.context || input.context);
  try {
    return await getHistoricalRisks(input.issueKey, siteUrl);
  } catch (error) {
    return { contract: 'HistoricalRisk/v1', error: error?.message || 'Historical risk lookup failed.' };
  }
}

export async function getPrioritySprintStoriesTool(payload = {}) {
  const input = payload.payload || payload;
  const siteUrl = getSiteUrl(payload.context || input.context);
  try {
    return await getPrioritySprintStories({
      projectKey: input.projectKey,
      fixVersion: input.fixVersion || '',
      siteUrl,
    });
  } catch (error) {
    return { contract: 'PrioritySprintStories/v1', error: error?.message || 'Could not rank sprint stories.' };
  }
}

export async function matchActiveStoryTool(payload = {}) {
  const input = payload.payload || payload;
  const siteUrl = getSiteUrl(payload.context || input.context);
  try {
    return await matchActiveStory({
      projectKey: input.projectKey,
      taskDescription: input.taskDescription || '',
      siteUrl,
    });
  } catch (error) {
    return { contract: 'MatchedActiveStory/v1', error: error?.message || 'Could not match active Jira story.' };
  }
}

export async function startOrUpdateStoryTool(payload = {}) {
  const input = payload?.payload || payload || {};
  if (input.confirmed !== true) {
    return { contract: 'StoryUpdate/v1', error: 'Confirm this exact Jira change before proceeding.' };
  }
  try {
    return await startOrUpdateStory({
      confirmed: input.confirmed,
      issueKey: input.issueKey,
      transitionToInProgress: input.transitionToInProgress === true,
      comment: input.comment || '',
      mitigationNote: input.mitigationNote || '',
    });
  } catch (error) {
    return {
      contract: 'StoryUpdate/v1',
      error: error?.message || 'Could not update Jira story.',
      actionsTaken: Array.isArray(error?.actionsTaken) ? error.actionsTaken : [],
    };
  }
}
