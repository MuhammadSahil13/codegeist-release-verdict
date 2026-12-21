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
  const source = ['../src/rovo/releaseAdvisorActions.js', '../src/mcp/handlers.js', '../src/rovo/advisorEvidenceActions.js', '../src/rovo/verdictActions.js', '../src/rovo/jiraConfirmedActions.js', '../src/seeder/rovo.js'].map(read).join('\n');
  const section = (name, next) => manifest.split('  ' + name + ':\n')[1].split('  ' + next + ':\n')[0];
  const refs = [section('rovo:agent', 'rovo:mcp'), section('rovo:mcp', 'action')]
    .flatMap((part) => [...part.matchAll(/^        - ([a-z][a-z-]+)$/gm)].map((match) => match[1]));
  const actions = [...section('action', 'function').matchAll(/^    - key: ([\w-]+)$/gm)];
  const funcs = new Map([...manifest.matchAll(/^    - key: ([\w-]+)\n      handler: index\.(\w+)$/gm)]
    .map(([, name, fn]) => [name, fn]));
  for (const key of funcs.keys()) assert.ok(key.length <= 23, key);
  assert.doesNotMatch(section('rovo:mcp', 'action'), /preview-courtroom-verdict-update|update-courtroom-verdict|get-release-risk-label-state|add-release-risk-label|get-release-transition-plan|transition-release-issue|get-release-comment-plan|add-release-comment|plan-shopping-demo/);
  assert.equal(refs.length, 25);
  assert.equal(new Set(refs).size, 22);
  assert.match(section('rovo:agent', 'rovo:mcp'), /name: Release Verdict Agent/);
  assert.equal(refs.filter((ref) => ref === 'get-priority-sprint-stories').length, 2);
  assert.equal(refs.filter((ref) => ref === 'match-active-story').length, 2);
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
  assert.equal(actions.length, 22);
  assert.equal((manifest.match(/^  jira:issueContext:/gm) ?? []).length, 1);
  assert.doesNotMatch(manifest, /^  jira:issuePanel:/m);
  for (const [, path] of manifest.matchAll(/^    path: (\S+)$/gm)) {
    assert.ok(existsSync(new URL('../' + path, import.meta.url)), path);
  }
});

test('Advisor and MCP handlers reject absent, false, and string confirmations before writing', async () => {
  const advisor = await inject(read('../src/rovo/releaseAdvisorActions.js'), {
    '@forge/api': moduleUrl('export default {}; export const route = () => {};'),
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
    '../dashboard/presentation.mjs': new URL('../src/dashboard/presentation.mjs', import.meta.url).href,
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


test('Advisor opens Rovo without sending a prompt or the optional draft', () => {
  const manifest = read('../manifest.yml');
  const ui = read('../src/frontend/advisor.jsx');
  assert.match(ui, /agentName = 'Release Verdict Agent'/);
  assert.match(ui, /agentKey = 'release-verdict-advisor'/);
  const openStart = ui.indexOf('const open = async');
  const open = ui.slice(openStart, ui.indexOf('if (!visible)', openStart));
  assert.match(open, /await rovo\.open\(\{\s*type: 'forge', agentName, agentKey,\s*\}\);/);
  assert.doesNotMatch(open, /\bprompt\s*:/);
  assert.doesNotMatch(open, /\bquestion\b/);
  assert.match(ui, /Open Rovo Chat \(no prompt sent\)/);
  assert.match(ui, /Opening Rovo does not send this draft/);
  assert.match(ui, /Review the draft, then type or paste the question into Rovo Chat yourself/);
  for (const name of ['get-release-context', 'get-release-risk-summary', 'get-blast-radius',
    'get-past-risk', 'get-courtroom-evidence', 'get-priority-sprint-stories', 'match-active-story', 'propose-release-rescue']) {
    assert.match(manifest.split('conversationStarters:')[0], new RegExp(name));
  }
  assert.match(manifest, /re-read the affected Jira state/);
  assert.match(manifest, /Mark partial\s+scans as partial/);
});

test('Agent rescue and MCP priority keep the same all-issue release scope', async () => {
  const courtroom = moduleUrl([
    'export const listCourtroomVersions=async()=>[{id:"7",name:"Upcoming",released:false}];',
    'export const loadCourtroomSnapshot=async({versionId})=>({',
    '  cases:{fixVersion:versionId||"All project issues",actionPlan:{deferKeys:["KAN-4"],compressionPlan:{proposedUpdates:[{key:"KAN-4",currentDueDate:null,proposedDueDate:"2026-12-21"}]}},riskLevel:"UNKNOWN",doneCount:0,releaseCount:3},',
    '  blast:{items:[],findings:{activeBlockers:[],blockedItems:[]}},graph:{},historicalRisk:null',
    '});',
    'export const applyScheduleCompression=()=>{},deferIssuesFromRelease=()=>{};',
  ].join('\n'));
  const api = moduleUrl('export default {}; export const route = () => {};');
  const advisor = await inject(read('../src/rovo/releaseAdvisorActions.js'), {
    '@forge/api': api, '../courtroom/service': courtroom,
  });
  const mcp = await inject(read('../src/mcp/service.js'), {
    '@forge/api': api,
    '@codegeist/ghost-core/analysis': import.meta.resolve('@codegeist/ghost-core/analysis'),
    '../resolvers/ghost': stub('saveMitigation', 'scanGhostHistory'),
    '../dashboard/service': moduleUrl('export const getSavedReleaseVerdict=async()=>({status:"missing"});'),
    '../courtroom/service': courtroom,
    '../blast-radius/graph.mjs': moduleUrl('export const rankStoriesByImpact=()=>[];'),
    '../dashboard/presentation.mjs': new URL('../src/dashboard/presentation.mjs', import.meta.url).href,
  });
  assert.equal((await advisor.proposeReleaseRescueAction({ projectKey: 'KAN' })).versionId, '');
  const projectPlan = await advisor.proposeReleaseRescueAction({ projectKey: 'KAN' });
  assert.equal(projectPlan.readOnly, true);
  assert.deepEqual(projectPlan.deferrals, []);
  assert.match(projectPlan.partial[0], /not Confluence history/);
  const releasePlan = await advisor.proposeReleaseRescueAction({ projectKey: 'KAN', fixVersion: 'Upcoming' });
  assert.equal(releasePlan.versionId, '7');
  assert.deepEqual(releasePlan.deferrals, [{ key: 'KAN-4', versionId: '7', before: 'Included in Upcoming', after: 'Removed from Upcoming', url: '/browse/KAN-4' }]);
  assert.equal(releasePlan.compressionPlan.proposedUpdates[0].expectedDueDate, null);
  assert.equal(releasePlan.compressionPlan.proposedUpdates[0].url, '/browse/KAN-4');
  assert.equal((await mcp.getPrioritySprintStories({ projectKey: 'KAN' })).fixVersion, 'All project issues');
  assert.equal((await mcp.checkReleaseReadiness({ projectKey: 'KAN', fixVersion: 'All project issues' })).fixVersion, 'All project issues');
});

test('Agent preflights exact writes, rejects drift/no-op and reports read-back failures', async () => {
  const api = moduleUrl([
    'let replies = []; export const setReplies = (values) => { replies = [...values]; };',
    'export const route = (parts, ...args) => String.raw({raw:parts}, ...args);',
    'export default { asUser: () => ({requestJira: async()=>{',
    '  if (!replies.length) throw new Error("unexpected Jira request");',
    '  const value = replies.shift(); return {ok:!!value,json:async()=>({fields:value})};',
    '}})};',
  ].join('\n'));
  const courtroom = moduleUrl([
    'const calls=[]; export const observedWrites=()=>[...calls];',
    'export const applyScheduleCompression=async({updates,confirmed})=>{',
    'calls.push({updates,confirmed}); return {updated:updates.map(({key})=>({key}))};};',
    'export const deferIssuesFromRelease=async({issueKeys,confirmed})=>{calls.push({issueKeys,confirmed});return {updated:issueKeys};};',
    'export const listCourtroomVersions=()=>{},loadCourtroomSnapshot=()=>{};',
  ].join('\n'));
  const mock = await import(api);
  const writes = await import(courtroom);
  const agent = await inject(read('../src/rovo/releaseAdvisorActions.js'), {
    '@forge/api': api, '../courtroom/service': courtroom,
  });
  const original = { key: 'KAN-4', expectedDueDate: '2026-12-21', proposedDueDate: '2026-12-22' };
  const run = (...rows) => agent.applyScheduleCompressionAction({ confirmed: true, updates: JSON.stringify(rows) });
  assert.match((await run({ ...original, proposedDueDate: original.expectedDueDate })).error, /different proposed/);
  assert.match((await run({ ...original, proposedDueDate: '2026-02-30' })).error, /different proposed/);
  mock.setReplies([{ duedate: '2026-12-23', fixVersions: [] }]);
  assert.deepEqual((await run(original)).unchanged, ['KAN-4']);
  assert.equal(writes.observedWrites().length, 0);
  mock.setReplies([{ duedate: '2026-12-21', fixVersions: [] }, { duedate: '2026-12-22', fixVersions: [] }]);
  assert.equal((await run(original)).status, 'verified');
  mock.setReplies([{ duedate: '2026-12-21', fixVersions: [] }, null]);
  const unknown = await run(original);
  assert.equal(unknown.status, 'blocked');
  assert.equal(unknown.unverified[0].key, 'KAN-4');
  mock.setReplies([{ duedate: null, fixVersions: [{ id: '7' }] }, { duedate: null, fixVersions: [] }]);
  assert.equal((await agent.deferBlockedIssuesAction({ confirmed: true, versionId: '7', issueKeys: 'KAN-4' })).status, 'verified');
  assert.equal(writes.observedWrites().length, 3);
});

test('Rovo verdict requires explicit confirmation and exact preview input; reports unverifiable updates', async () => {
  const fixture = moduleUrl([
    'let written = []; export const writes = () => [...written];',
    'export const previewCourtroomVerdictUpdate = async ({ pageId, targetDate }) => ({ pageId, targetDate, version: 7, before: { verdict:"Wait" }, after: { verdict:"Ship" } });',
    'export const updateCourtroomVerdict = async ({ preview, confirmed }) => { written.push({ preview, confirmed }); return { verified:false, pageUrl:"/wiki/example" }; };',
  ].join('\n'));
  const api = await import(fixture);
  const actions = await inject(read('../src/rovo/verdictActions.js'), { '../courtroom/service': fixture });
  const proposal = await actions.previewCourtroomVerdictUpdateAction({ payload: { pageId: '125' } });
  assert.equal(proposal.targetDate, '');
  assert.deepEqual(api.writes(), []);
  for (const confirmed of [false, 'true', undefined]) {
    assert.match((await actions.updateCourtroomVerdictAction({ confirmed, reviewedPreview: proposal.reviewedPreview })).error, /confirm/i);
  }
  assert.match((await actions.updateCourtroomVerdictAction({ confirmed: true, reviewedPreview: '{}' })).error, /fresh verdict preview/i);
  assert.deepEqual(api.writes(), []);
  const result = await actions.updateCourtroomVerdictAction({ confirmed: true, reviewedPreview: proposal.reviewedPreview });
  assert.equal(result.status, 'unverified');
  assert.deepEqual(api.writes(), [{ confirmed: true, preview: JSON.parse(proposal.reviewedPreview) }]);
});
