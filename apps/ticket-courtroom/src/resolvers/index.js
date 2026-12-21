import { previewCourtroomVerdictUpdate, updateCourtroomVerdict } from '../courtroom/confluence';
import Resolver from '@forge/resolver';
import { listCourtroomSpaces } from '../courtroom/confluence';
import {
  listCourtroomVersions,
  loadCourtroomSnapshot,
  saveCourtroomVerdict,
} from '../courtroom/service';

const resolver = new Resolver();

resolver.define('listCourtroomVersions', ({ context, payload }) =>
  listCourtroomVersions(payload?.projectKey || context?.extension?.project?.key));

resolver.define('listCourtroomSpaces', () => listCourtroomSpaces());

resolver.define('loadCourtroom', ({ context, payload }) =>
  loadCourtroomSnapshot({
    projectKey: payload?.projectKey || context?.extension?.project?.key,
    versionId: payload?.versionId || '',
    siteUrl: context?.siteUrl || '',
    timeZone: payload?.timeZone,
  }));

resolver.define('saveCourtroomVerdict', ({ context, payload }) =>
  saveCourtroomVerdict({
    projectKey: payload?.projectKey || context?.extension?.project?.key,
    versionId: payload?.versionId || '',
    siteUrl: context?.siteUrl || '',
    timeZone: payload?.timeZone,
    confirmed: payload?.confirmed,
    spaceKey: payload?.spaceKey,
    verdict: payload?.verdict,
    targetDate: payload?.targetDate,
    rationale: payload?.rationale,
  }));

resolver.define('previewCourtroomVerdictUpdate', async ({ context, payload }) => {
  try { return await previewCourtroomVerdictUpdate({ ...payload, siteUrl: context?.siteUrl || '' }); }
  catch (error) { return { error: error.message }; }
});
resolver.define('updateCourtroomVerdict', async ({ context, payload }) => {
  try { return await updateCourtroomVerdict({ ...payload, siteUrl: context?.siteUrl || '' }); }
  catch (error) { return { error: error.message }; }
});

export const handler = resolver.getDefinitions();
