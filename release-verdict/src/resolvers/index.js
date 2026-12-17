import Resolver from '@forge/resolver';
import { listBlastRadiusVersions, loadBlastRadius, getBlastRadiusFindings } from '../blast-radius/forge-adapter';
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

resolver.define('listBlastRadiusVersions', ({ context, payload }) =>
  listBlastRadiusVersions(payload?.projectKey || context?.extension?.project?.key));

resolver.define('loadBlastRadius', ({ context, payload }) => loadBlastRadius({
  projectKey: payload?.projectKey || context?.extension?.project?.key,
  versionId: payload?.versionId || '',
  siteUrl: context?.siteUrl || '',
  timeZone: payload?.timeZone,
}));

resolver.define('getBlastRadiusFindings', ({ context, payload }) =>
  getBlastRadiusFindings({
    projectKey: payload?.projectKey || context?.extension?.project?.key,
    versionId: payload?.versionId || '',
    siteUrl: context?.siteUrl || '',
    timeZone: payload?.timeZone,
  }).catch((err) => ({ error: err?.message ?? 'Could not compute blast radius findings.' }))
);

export const handler = resolver.getDefinitions();
