import { checkReleaseReadiness, getHistoricalRisks } from './service';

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
