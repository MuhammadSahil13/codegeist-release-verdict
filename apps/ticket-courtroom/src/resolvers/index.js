import Resolver from '@forge/resolver';
import {
  listCourtroomVersions,
  loadCourtroomSnapshot,
  saveCourtroomVerdict,
} from '../courtroom/service';

const resolver = new Resolver();

resolver.define('listCourtroomVersions', ({ context, payload }) =>
  listCourtroomVersions(payload?.projectKey || context?.extension?.project?.key));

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
    spaceKey: payload?.spaceKey,
    verdict: payload?.verdict,
    targetDate: payload?.targetDate,
    rationale: payload?.rationale,
  }));

export const handler = resolver.getDefinitions();
