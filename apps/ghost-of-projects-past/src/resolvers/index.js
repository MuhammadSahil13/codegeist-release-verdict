import Resolver from '@forge/resolver';
import { saveMitigation, scanIssueHistory } from '../ghost/service';

const resolver = new Resolver();

resolver.define('getIssueHistory', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) return { error: 'Could not determine the current Jira issue key.' };
  try {
    return await scanIssueHistory(issueKey, context?.siteUrl || '');
  } catch (error) {
    return { error: error?.message || 'Failed to run the historical risk scan.' };
  }
});

resolver.define('saveMitigation', async ({ context, payload }) => {
  if (payload?.confirmed !== true) return { error: 'Confirm the past-risk status change first.' };
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) return { error: 'Could not determine the current Jira issue key.' };
  try {
    const mitigation = await saveMitigation(issueKey, {
      acknowledged: payload?.acknowledged,
      ignored: payload?.ignored,
      note: payload?.note,
    });
    return { mitigation };
  } catch (error) {
    return { error: error?.message || 'Failed to save the mitigation note.' };
  }
});

export const handler = resolver.getDefinitions();
