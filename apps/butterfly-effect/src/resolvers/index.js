import Resolver from '@forge/resolver';
import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';

const resolver = new Resolver();

resolver.define('listBlastRadiusVersions', ({ context, payload }) =>
  listBlastRadiusVersions(payload?.projectKey || context?.extension?.project?.key));

resolver.define('loadBlastRadius', ({ context, payload }) =>
  loadBlastRadius({
    projectKey: payload?.projectKey || context?.extension?.project?.key,
    versionId: payload?.versionId || '',
    siteUrl: context?.siteUrl || '',
    timeZone: payload?.timeZone,
  }));

export const handler = resolver.getDefinitions();
