import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const moduleUrl = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const stub = (...names) => moduleUrl(names.map((name) =>
  'export const ' + name + ' = () => { throw new Error("unexpected call: ' + name + '"); };').join('\n'));
const inject = (source, replacements) => import(moduleUrl(Object.entries(replacements).reduce(
  (text, [from, url]) => text.replaceAll("'" + from + "'", JSON.stringify(url)), source,
)));

test('Forge manifest resolves every agent and MCP reference and exposes only one ticket view', () => {
  const manifest = read('../manifest.yml').replace(/\r\n/g, '\n');
  const index = read('../src/index.js');
  const source = ['../src/rovo/releaseAdvisorActions.js', '../src/mcp/handlers.js', '../src/rovo/advisorEvidenceActions.js'].map(read).join('\n');
  const section = (name, next) => manifest.split('  ' + name + ':\n')[1].split('  ' + next + ':\n')[0];
  const refs = [section('rovo:agent', 'rovo:mcp'), section('rovo:mcp', 'action')]
    .flatMap((part) => [...part.matchAll(/^        - ([a-z][a-z-]+)$/gm)].map((match) => match[1]));
  const actions = [...section('action', 'function').matchAll(/^    - key: ([\w-]+)$/gm)];
  const funcs = new Map([...manifest.matchAll(/^    - key: ([\w-]+)\n      handler: index\.(\w+)$/gm)]
    .map(([, name, fn]) => [name, fn]));
  assert.equal(refs.length, 14);
  assert.equal(new Set(refs).size, 13);
  for (const readOnlyAction of ["get-release-context","get-release-risk-summary","get-blast-radius","get-past-risk","get-courtroom-evidence"]) {
    assert.equal(refs.filter((ref) => ref === readOnlyAction).length, 1);
  }
  assert.equal(refs.filter((ref) => ref === 'start-or-update-story').length, 2);
  for (const ref of refs) {
    const actionStart = manifest.indexOf('    - key: ' + ref + '\n      name:');
    assert.notEqual(actionStart, -1, ref);
    const action = manifest.slice(actionStart).split(/\n    - key: |\n  function:/)[0];
    const fn = funcs.get(action.match(/^      function: (\w+)$/m)?.[1]);
    assert.ok(fn, ref);
    assert.match(index, new RegExp('\\b' + fn + '\\b'));
    assert.match(source, new RegExp('export async function ' + fn + '\\('));
    if (/actionVerb: UPDATE/.test(action)) {
      assert.match(action, /confirmed:\n\s+title: .+\n\s+type: boolean\n\s+required: true/);
    }
  }
  assert.equal(actions.length, 13);
  assert.equal((manifest.match(/^  jira:issueContext:/gm) ?? []).length, 1);
  assert.doesNotMatch(manifest, /^  jira:issuePanel:/m);
  for (const [, path] of manifest.matchAll(/^    path: (\S+)$/gm)) {
    assert.ok(existsSync(new URL('../' + path, import.meta.url)), path);
  }
});

test('Advisor and MCP handlers reject absent, false, and string confirmations before writing', async () => {
  const advisor = await inject(read('../src/rovo/releaseAdvisorActions.js'), {
    '../courtroom/service': stub('applyScheduleCompression', 'deferIssuesFromRelease', 'listCourtroomVersions', 'loadCourtroomSnapshot'),
  });
  const mcp = await inject(read('../src/mcp/handlers.js'), {
    './service': stub('checkReleaseReadiness', 'getHistoricalRisks', 'getPrioritySprintStories', 'matchActiveStory', 'startOrUpdateStory'),
  });
  for (const run of [advisor.applyScheduleCompressionAction, advisor.deferBlockedIssuesAction, mcp.startOrUpdateStoryTool]) {
    for (const confirmed of [undefined, false, 'true', 1]) {
      const result = await run({ payload: { confirmed, issueKey: 'APP-4', comment: 'Do not post' } });
      assert.match(result.error, /Confirm this exact Jira change/);
    }
  }
  const calls = [];
  const allowed = await inject(read('../src/mcp/handlers.js'), {
    './service': moduleUrl(
      'export const checkReleaseReadiness=()=>{},getHistoricalRisks=()=>{},getPrioritySprintStories=()=>{},matchActiveStory=()=>{};'
      + 'export const startOrUpdateStory=(input)=>input;',
    ),
  });
  calls.push(await allowed.startOrUpdateStoryTool({ confirmed: true, issueKey: 'APP-4', comment: 'Approved' }));
  assert.equal(calls[0].confirmed, true);
  assert.equal(calls[0].comment, 'Approved');
});

test('MCP story service rejects no-op and failed Jira writes and reports any completed steps', async () => {
  const fake = moduleUrl([
    'let replies = []; export const setReplies = (values) => { replies = [...values]; };',
    'export const route = (parts, ...args) => String.raw({ raw: parts }, ...args);',
    'export default { asUser: () => ({ requestJira: async () => {',
    '  if (!replies.length) throw new Error("unexpected Jira request");',
    '  const response = replies.shift(); return { ...response, json: async () => response.body };',
    '} }) };',
  ].join('\n'));
  const service = await inject(read('../src/mcp/service.js'), {
    '@forge/api': fake,
    '@codegeist/ghost-core/analysis': import.meta.resolve('@codegeist/ghost-core/analysis'),
    '../resolvers/ghost': stub('saveMitigation', 'scanGhostHistory'),
    '../dashboard/service': stub('getSavedReleaseVerdict'),
    '../courtroom/service': stub('listCourtroomVersions', 'loadCourtroomSnapshot'),
    '../blast-radius/graph.mjs': new URL('../src/blast-radius/graph.mjs', import.meta.url).href,
  });
  const mock = await import(fake);
  const input = { confirmed: true, issueKey: 'APP-4' };
  await assert.rejects(service.startOrUpdateStory({ ...input, confirmed: 'true', comment: 'No' }), /Confirm this exact/);
  await assert.rejects(service.startOrUpdateStory({ ...input, comment: '   ' }), /Choose a status change/);
  mock.setReplies([{ ok: false, status: 403 }]);
  await assert.rejects(service.startOrUpdateStory({ ...input, transitionToInProgress: true }), /read available Jira transitions \(HTTP 403\)/);
  mock.setReplies([{ ok: true, body: { transitions: [] } }]);
  await assert.rejects(service.startOrUpdateStory({ ...input, transitionToInProgress: true }), /No In Progress transition/);
  const transitions = { ok: true, body: { transitions: [{ id: '3', name: 'Start Progress', to: { name: 'In Progress' } }] } };
  mock.setReplies([transitions, { ok: false, status: 409 }]);
  await assert.rejects(service.startOrUpdateStory({ ...input, transitionToInProgress: true }), /to In Progress \(HTTP 409\)/);
  mock.setReplies([transitions, { ok: true }, { ok: false, status: 403 }]);
  await assert.rejects(service.startOrUpdateStory({ ...input, transitionToInProgress: true, comment: 'Approved' }), (error) => {
    assert.match(error.message, /add a comment to APP-4 \(HTTP 403\)/);
    assert.deepEqual(error.actionsTaken, ['Transitioned APP-4 to In Progress']);
    return true;
  });
  mock.setReplies([{ ok: true }]);
  assert.deepEqual((await service.startOrUpdateStory({ ...input, comment: 'Approved' })).actionsTaken, ['Added comment to APP-4']);
});
