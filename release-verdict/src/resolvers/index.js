import Resolver from '@forge/resolver';
import { scanGhostHistory, saveMitigation } from './ghost';

const resolver = new Resolver();

resolver.define('getGhostAnalysis', async (req) => {
  const issueKey = req.context?.extension?.issue?.key;
  const siteUrl = req.context?.siteUrl || '';

  if (!issueKey) {
    return { error: 'Could not determine the current Jira issue key.' };
  }

  try {
    return await scanGhostHistory(issueKey, siteUrl);
  } catch (err) {
    return { error: err?.message || 'Failed to run Ghost of Projects Past scan.' };
  }
});

resolver.define('saveMitigation', async (req) => {
  const issueKey = req.context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: 'Could not determine the current Jira issue key.' };
  }

  try {
    const mitigation = await saveMitigation(issueKey, {
      acknowledged: req.payload?.acknowledged,
      note: req.payload?.note,
    });
    return { mitigation };
  } catch (err) {
    return { error: err?.message || 'Failed to save mitigation.' };
  }
});

export const handler = resolver.getDefinitions();
