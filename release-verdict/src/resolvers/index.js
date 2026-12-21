import { previewCourtroomVerdictUpdate, updateCourtroomVerdict } from '../courtroom/confluence';
import Resolver from '@forge/resolver';
import { listBlastRadiusVersions, loadBlastRadius, getBlastRadiusFindings } from '../blast-radius/forge-adapter';
import { scanGhostHistory, saveMitigation } from './ghost';
import {
  collectReleaseHistoricalRisk,
  getSavedReleaseVerdict,
  unavailableHistoricalRiskContract,
} from '../dashboard/service';
import {
  applyScheduleCompression,
  deferIssuesFromRelease,
  listCourtroomSpaces,
  listCourtroomVersions,
  loadCourtroomSnapshot,
  previewCourtroomVerdict,
  saveCourtroomVerdict,
} from '../courtroom/service';
import { previewShoppingScenario, seedShoppingScenario } from '../seeder/service';

const resolver = new Resolver();

resolver.define('getGhostAnalysis', async (req) => {
  const issueKey = req.context?.extension?.issue?.key;
  const siteUrl = req.context?.siteUrl || '';
  if (!issueKey) {
    return { error: 'Could not determine the current Jira issue key.' };
  }
  try {
    return await scanGhostHistory(issueKey, siteUrl, {
      cloudId: req.context?.cloudId || '',
    });
  } catch (err) {
    return { error: err?.message || 'Failed to run Ghost of Projects Past scan.' };
  }
});

resolver.define('saveMitigation', async (req) => {
  if (req.payload?.confirmed !== true) return { error: 'Confirm the past-risk status change first.' };
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: 'Could not determine the Jira issue key.' };
  }
  try {
    const mitigation = await saveMitigation(issueKey, {
      acknowledged: req.payload?.acknowledged,
      ignored: req.payload?.ignored,
      note: req.payload?.note,
    });
    return { issueKey, mitigation };
  } catch (err) {
    return { error: err?.message || 'Failed to save mitigation.' };
  }
});

resolver.define('listBlastRadiusVersions', ({ context, payload }) =>
  listBlastRadiusVersions(payload?.projectKey || context?.extension?.project?.key, { dashboard: true }));

resolver.define('loadBlastRadius', ({ context, payload }) => loadBlastRadius({
  projectKey: payload?.projectKey || context?.extension?.project?.key,
  versionId: payload?.versionId || '',
  siteUrl: context?.siteUrl || '',
  timeZone: payload?.timeZone,
  includeTeamworkGraph: true,
  dashboard: true,
}));

resolver.define('getBlastRadiusFindings', ({ context, payload }) =>
  getBlastRadiusFindings({
    projectKey: payload?.projectKey || context?.extension?.project?.key,
    versionId: payload?.versionId || '',
    siteUrl: context?.siteUrl || '',
    timeZone: payload?.timeZone,
  }).catch((err) => ({ error: err?.message ?? 'Could not compute blast radius findings.' }))
);

resolver.define('getReleaseHistoricalRisk', async ({ context, payload }) => {
  const issueKeys = payload?.issueKeys;
  try {
    return await collectReleaseHistoricalRisk(issueKeys, context?.siteUrl || '', {
      versionName: payload?.versionName || '',
      cloudId: context?.cloudId || '',
      excludedIssueKeys: payload?.releaseIssueKeys || issueKeys,
    });
  } catch (error) {
    return unavailableHistoricalRiskContract(
      error?.message || 'HistoricalRisk provider is unavailable.',
      Array.isArray(issueKeys) ? issueKeys.length : 0,
    );
  }
});

resolver.define('getSavedReleaseVerdict', async ({ context, payload }) => {
  try {
    return await getSavedReleaseVerdict({
      projectKey: payload?.projectKey || context?.extension?.project?.key,
      fixVersion: payload?.fixVersion,
      siteUrl: context?.siteUrl || '',
    });
  } catch (error) {
    return {
      status: 'unavailable',
      message: error?.message || 'Confluence verdict search failed.',
      title: '',
      url: '',
      lastModified: null,
    };
  }
});

resolver.define('listCourtroomVersions', async ({ context, payload }) => {
  try {
    return await listCourtroomVersions(payload?.projectKey || context?.extension?.project?.key);
  } catch (error) {
    return { error: error?.message || 'Could not load Jira releases.' };
  }
});

resolver.define('listCourtroomSpaces', async () => {
  try {
    return await listCourtroomSpaces();
  } catch (error) {
    return { error: error?.message || 'Could not load Confluence spaces.' };
  }
});

resolver.define('loadCourtroomSnapshot', async ({ context, payload }) => {
  try {
    return await loadCourtroomSnapshot({
      projectKey: payload?.projectKey || context?.extension?.project?.key,
      versionId: payload?.versionId || '',
      siteUrl: context?.siteUrl || '',
      cloudId: context?.cloudId || '',
      timeZone: payload?.timeZone,
    });
  } catch (error) {
    return { error: error?.message || 'Could not load release evidence.' };
  }
});

resolver.define('previewCourtroomVerdict', async ({ context, payload }) => {
  try {
    return await previewCourtroomVerdict({
      ...payload,
      projectKey: payload?.projectKey || context?.extension?.project?.key,
      siteUrl: context?.siteUrl || '',
      cloudId: context?.cloudId || '',
    });
  } catch (error) {
    return { error: error?.message || 'Could not build a live verdict preview.' };
  }
});

resolver.define('saveCourtroomVerdict', async ({ context, payload }) => {
  try {
    return await saveCourtroomVerdict({
      ...payload,
      projectKey: payload?.projectKey || context?.extension?.project?.key,
      siteUrl: context?.siteUrl || '',
      cloudId: context?.cloudId || '',
    });
  } catch (error) {
    return { error: error?.message || 'Could not save the Confluence verdict.' };
  }
});

resolver.define('deferIssuesFromRelease', async ({ payload }) => {
  try {
    return await deferIssuesFromRelease({
      confirmed: payload?.confirmed,
      versionId: payload?.versionId,
      issueKeys: payload?.issueKeys,
    });
  } catch (error) {
    return { error: error?.message || 'Could not remove issues from the Jira release.' };
  }
});

resolver.define('applyScheduleCompression', async ({ payload }) => {
  try {
    return await applyScheduleCompression({
      confirmed: payload?.confirmed,
      updates: payload?.updates,
    });
  } catch (error) {
    return { error: error?.message || 'Could not update Jira due dates.' };
  }
});

resolver.define('previewShoppingScenario', async ({ context, payload }) => {
  try {
    return await previewShoppingScenario({
      projectKey: payload?.projectKey || context?.extension?.project?.key,
      spaceKey: payload?.spaceKey,
      createFreshSpace: Boolean(payload?.createFreshSpace),
    });
  } catch {
    return { error: 'Could not check what demo data is missing. Confirm project and space access and retry.' };
  }
});

resolver.define('seedShoppingScenario', async ({ context, payload }) => {
  try {
    return await seedShoppingScenario({
      projectKey: payload?.projectKey || context?.extension?.project?.key,
      spaceKey: payload?.spaceKey,
      siteUrl: context?.siteUrl || '',
      accountId: context?.accountId || '',
      confirmed: payload?.confirmed,
      preview: payload?.preview,
      createFreshSpace: Boolean(payload?.createFreshSpace),
    });
  } catch (error) {
    return { error: error?.message || 'Could not seed the Shopping App scenario.' };
  }
});

resolver.define('previewCourtroomVerdictUpdate', async ({ context, payload }) => {
  try { return await previewCourtroomVerdictUpdate({ ...payload, siteUrl: context?.siteUrl || '' }); }
  catch (error) { return { error: error.message }; }
});
resolver.define('updateCourtroomVerdict', async ({ context, payload }) => {
  try { return await updateCourtroomVerdict({ ...payload, siteUrl: context?.siteUrl || '' }); }
  catch (error) { return { error: error.message }; }
});

export const handler = resolver.getDefinitions();
