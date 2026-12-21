import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const url = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');

test('Rovo release context only lists actual Jira versions and never scans issues or calls serverInfo', async () => {
  const source = readFileSync(new URL('../src/rovo/advisorEvidenceActions.js', import.meta.url), 'utf8');
  const fixture = url([
    'const seen = []; export const calls = () => [...seen];',
    'export const listBlastRadiusVersions = async key => { seen.push(key); if (key === "DENIED") throw new Error("private error"); return [{name:"Pilot",released:false}]; };',
    'export const loadBlastRadius = () => { throw new Error("should not scan"); };',
  ].join('\n'));
  const prepared = source
    .replace("import { listBlastRadiusVersions, loadBlastRadius } from '../blast-radius/forge-adapter';",
      'import { listBlastRadiusVersions, loadBlastRadius } from ' + JSON.stringify(fixture) + ';')
    .replace(/^import .+;$/gm, (line) => line.includes(fixture) ? line : '');
  const action = (await import(url(prepared))).getReleaseContextAction;
  const valid = await action({ payload: { projectKey: 'plat', fixVersion: 'pilot' } });
  assert.equal(valid.release, 'Pilot');
  assert.equal(valid.status, 'ready');
  assert.equal(valid.issueCount, null);
  assert.equal(valid.doneCount, null);
  assert.deepEqual(valid.availableReleases, [{name:'Pilot',released:false}]);
  assert.equal((await action({ projectKey:'PLAT', fixVersion:'Missing' })).status, 'unavailable');
  assert.equal((await action({ projectKey:'PLAT', fixVersion:'All project issues' })).release, 'All project issues');
  assert.doesNotMatch((await action({ projectKey:'DENIED' })).message, /private error/);
  assert.equal((await action({ projectKey:'malformed!' })).status, 'unavailable');
  assert.deepEqual((await import(fixture)).calls(), ['PLAT', 'PLAT', 'PLAT', 'DENIED']);
});

test('Rovo risk summary preserves retrieved Jira issues on missing or timed-out evidence', async () => {
  const source = readFileSync(new URL('../src/rovo/advisorEvidenceActions.js', import.meta.url), 'utf8')
    .replace(/^import .+;$/gm, '');
  const fixture = [
    'const loadBlastRadius = async ({dashboard, includeTeamworkGraph}) => { if (!dashboard || includeTeamworkGraph) throw new Error("wrong budget"); return {budgetLimited:true, nodes:[{key:"PLAT-1", inRelease:true}]}; };',
    'const computeBlastRadius = () => ({cycles:[], findings:{activeBlockers:[{key:"PLAT-1"}],blockedItems:[], bufferedItems:[]}});',
    'const prioritizeHistoricalIssueKeys = keys => keys;',
    'const historyCoverage = (scan, count) => ({scannedCount:scan.scannedCount, requestedCount:count, complete:false});',
    'const scanAgentHistory = (keys, scan) => scan(keys);',
    'const projectedShipDate = () => null;',
    'const blastImpactSummary = () => "0 projected-delay impacted issues; 0 buffer-absorbed issues; chain affects 0 downstream tickets.";',
    'const collectReleaseHistoricalRisk = async () => { throw new Error("history unavailable"); };',
    'const getSavedReleaseVerdict = async () => { throw new Error("verdict unavailable"); };',
    'const historicalFindingsForCourtroom = history => history;',
    'const buildCourtroomCases = () => ({releaseCount:1,doneCount:0,riskLevel:"LOW",actionPlan:{recommendedVerdict:"Approve Release"}});',
    'const uniqueReleaseFindings = () => [];',
  ].join('\n');
  const action = (await import(url(fixture + '\n' + source))).getReleaseRiskSummaryAction;
  const result = await action({ payload:{ projectKey:'PLAT' }, context:{siteUrl:'https://demo.atlassian.net'} });
  assert.equal(result.issueCount, 1);
  assert.equal(result.recommendedVerdict, 'Need more evidence');
  assert.equal(result.blockers[0].key, 'PLAT-1');
  assert.deepEqual(result.savedVerdict, {status:'unavailable'});
  assert.deepEqual(result.historyCoverage, {scannedCount:0, requestedCount:1, complete:false});
  assert.match(result.partial.join(' '), /only retrieved issues.*scan did not finish.*verdict could not be checked/);
});

test('Rovo Past Risk keeps an authorized fresh issue when history is inaccessible and does not search inaccessible issues', async () => {
  const source = readFileSync(new URL('../src/rovo/advisorEvidenceActions.js', import.meta.url), 'utf8').replace(/^import .+;$/gm, '');
  const fixture = [
    'let historyCalls = 0; export const scans = () => historyCalls;',
    'const route = (strings, ...values) => String.raw({raw:strings}, ...values);',
    'const api = { asUser: () => ({ requestJira: async path => path.includes("PLAT-31") ? {ok:false,status:403} : {ok:true,json:async()=>({key:"PLAT-30",fields:{summary:"Live Jira title",status:{name:"In Progress"}}})} }) };',
    'const scanGhostHistory = async (_key,_site,options) => { if (!options.api || !options.route || options.issueData.key !== "PLAT-30") throw new Error("wrong historical context"); historyCalls++; return {jiraStatus:"unavailable (HTTP 403)",confluenceStatus:"ok",riskLevel:"LOW",findings:[]}; };',
    'const uniqueReleaseFindings = () => [];',
    'const console = {warn:()=>{}};',
  ].join('\n');
  const actions = await import(url(fixture + '\n' + source));
  const context = {siteUrl:'https://demo.atlassian.net'};
  const partial = await actions.getPastRiskAction({issueKey:'plat-30'}, context);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.riskLevel, 'UNKNOWN');
  assert.deepEqual(partial.issue, {key:'PLAT-30',summary:'Live Jira title',status:'In Progress',url:'https://demo.atlassian.net/browse/PLAT-30'});
  assert.deepEqual(partial.sources, {jiraHistory:'access-required',confluenceHistory:'ok'});
  const denied = await actions.getPastRiskAction({issueKey:'PLAT-31'}, context);
  assert.equal(denied.issueRead, 'access-required');
  assert.equal(denied.issue, undefined);
  assert.equal(actions.scans(), 1);
});
