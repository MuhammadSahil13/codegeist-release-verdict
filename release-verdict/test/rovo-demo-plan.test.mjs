import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Rovo discovers, previews and hands off without any mutation', async () => {
  const source = readFileSync(new URL('../src/seeder/rovo.js', import.meta.url), 'utf8').replace(/^import .+;$/gm, '');
  const fixture = [
    'const route = (strings) => strings[0];',
    'let reads = 0; export const count = () => reads;',
    'const project = {key:"DEMO",name:"Demo"}, space = {key:"SD",name:"Sample",type:"global"};',
    'const api = {asUser:()=>({requestJira:async()=>{reads++;return {ok:true,json:async()=>({values:[project]})};},requestConfluence:async()=>{reads++;return {ok:true,json:async()=>({results:[space]})};}})};',
    'const previewShoppingScenario = async (scope) => { if (scope.projectKey!=="DEMO" || scope.spaceKey!=="SD") throw new Error("wrong target"); return {createVersion:true,createIssues:[],createPages:[],createDependencies:[],preview:"internal review payload"}; };',
  ].join('\n');
  const module = await import('data:text/javascript;base64,' + Buffer.from(fixture + '\n' + source).toString('base64'));
  const discovery = await module.planShoppingDemoAction();
  assert.equal(discovery.status, 'choose-destination');
  assert.deepEqual(discovery.projects, [{key:'DEMO',name:'Demo'}]);
  assert.deepEqual(discovery.spaces, [{key:'SD',name:'Sample'}]);
  const ready = await module.planShoppingDemoAction({payload:{spaceKey:'SD',confirmed:true}}, {extension:{project:{key:'DEMO'}}});
  assert.equal(ready.status, 'ready');
  assert.equal(ready.changed, false);
  assert.equal(ready.handoff.surface, 'Tools');
  assert.equal(ready.plan.createVersion, true);
  assert.equal(ready.preview, undefined);
  assert.equal((await module.planShoppingDemoAction({projectKey:'DEMO',spaceKey:'~personal'})).status, 'unavailable');
  assert.equal(module.count(), 2);
});
