import api, { route } from '@forge/api';
import { previewShoppingScenario } from './service';

const normalized = (value) => typeof value === 'string' ? value.trim() : '';
const validProject = (key) => /^[A-Z][A-Z0-9_]*$/.test(key);
const validSpace = (key) => /^[A-Za-z0-9_-]{1,100}$/.test(key);

async function bounded(task) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(task),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Read timed out.')), 12000); }),
    ]);
  } finally { clearTimeout(timer); }
}

async function destinations(projectKey, spaceKey) {
  const viewer = api.asUser();
  const read = async (request, path) => {
    const response = await request.call(viewer, path, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Destination read failed.');
    return response.json();
  };
  const [projects, spaces] = await Promise.allSettled([
    projectKey ? [] : bounded(async () => (await read(viewer.requestJira,
      route`/rest/api/3/project/search?maxResults=20&orderBy=name`)).values
      .filter(({ key }) => validProject(key)).map(({ key, name }) => ({ key, name }))),
    spaceKey ? [] : bounded(async () => (await read(viewer.requestConfluence,
      route`/wiki/api/v2/spaces?type=global&limit=20`)).results
      .filter(({ key, type }) => validSpace(key) && type === 'global').map(({ key, name }) => ({ key, name }))),
  ]);
  return {
    projects: projects.status === 'fulfilled' ? projects.value : null,
    spaces: spaces.status === 'fulfilled' ? spaces.value : null,
  };
}

export async function planShoppingDemoAction(event = {}, context = {}) {
  const input = event.payload || event;
  const projectKey = normalized(input.projectKey || context.extension?.project?.key).toUpperCase();
  const spaceKey = normalized(input.spaceKey);
  const base = { changed: false, scenario: 'Shopping App v2.0' };
  if ((projectKey && !validProject(projectKey)) || (spaceKey && !validSpace(spaceKey))) {
    return { ...base, status: 'unavailable', message: 'Choose a Jira project key and a non-personal Confluence space key.' };
  }
  try {
    if (!projectKey || !spaceKey) {
      return {
        ...base, status: 'choose-destination', projectKey, spaceKey,
        ...(await destinations(projectKey, spaceKey)),
        message: 'Choose a demo project and space. These are up to 20 visible destinations per product; visibility does not grant write access.',
      };
    }
    const { createVersion, createIssues, createPages, createDependencies } =
      await bounded(() => previewShoppingScenario({ projectKey, spaceKey }));
    return {
      ...base, status: 'ready', projectKey, spaceKey,
      plan: { createVersion, createIssues, createPages, createDependencies },
      handoff: { surface: 'Tools', action: 'preview-shopping-scenario', projectKey, spaceKey, projectUrl: '/browse/' + encodeURIComponent(projectKey) },
      message: 'Open Release Verdict in the selected Jira project, then Tools. Select this space, review a fresh preview and confirm there. Nothing was created.',
    };
  } catch {
    return { ...base, status: 'unavailable', projectKey, spaceKey, message: 'Could not verify the demo destination or preview. Check project and space access and try again.' };
  }
}
