import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const moduleUrl = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const service = readFileSync(new URL('../src/seeder/service.js', import.meta.url), 'utf8');
const venue = 'https://example.atlassian.net';
const sourceTickets = new Map(Array.from({ length: 20 }, (_, index) =>
  [String(index + 1).padStart(2, '0'), { key: 'DEMO-' + (100 + index) }]));
const titleVerification = 'Shopping App v2.0 Checkout Verification Plan';
const titleLaunch = 'Shopping App v2.0 Launch Operations Checklist';

async function runFixture(existing = []) {
  const forge = moduleUrl(`
    export const posts = [];
    const existing = ${JSON.stringify(existing)};
    export function route(parts, ...values) {
      return parts.reduce((url, part, i) => url + part + (i < values.length ? encodeURIComponent(values[i]) : ''), '');
    }
    export default { asUser: () => ({ requestConfluence: async (path, options) => {
      if (options.method === 'POST') posts.push(JSON.parse(options.body));
      else if (options.method) throw new Error('Existing pages must not be modified');
      const title = new URL('https://example.invalid' + path).searchParams.get('title');
      const results = existing.includes(title) ? [{ id: '123', title }] : [];
      return { ok: true, text: async () => JSON.stringify({ results }) };
    } }) };
  `);
  const patched = service
    .replace("'@forge/api'", JSON.stringify(forge))
    .replace("'../blast-radius/forge-adapter'", JSON.stringify(moduleUrl('export const listBlastRadiusVersions = () => {};')))
    .replace("'../courtroom/logic.mjs'", JSON.stringify(new URL('../src/courtroom/logic.mjs', import.meta.url).href));
  const { ensureScenarioPages } = await import(moduleUrl(patched + '\nexport { ensureScenarioPages };'));
  const { posts } = await import(forge);
  const created = await ensureScenarioPages({ id: '10' }, venue, sourceTickets);
  return { created, posts };
}

test('new demo plans describe proposed checks and gates and link the seeded work, not fabricated results', async () => {
  const { created, posts } = await runFixture();
  assert.equal(created, 3);
  const verification = posts.find(({ title }) => title === titleVerification).body.value;
  const launch = posts.find(({ title }) => title === titleLaunch).body.value;
  assert.match(verification, /does not record test execution or results/);
  assert.match(verification, /Expect one charge and one order/);
  assert.match(verification, /Hold one-click payment if the regression fails/);
  assert.match(verification, /https:\/\/example\.atlassian\.net\/browse\/DEMO-101/);
  assert.match(verification, /https:\/\/example\.atlassian\.net\/browse\/DEMO-117/);
  assert.match(launch, /not evidence of sign-off/);
  assert.match(launch, /pause rollout, turn off the one-click flag/);
  assert.match(launch, /Keep the announcement on hold/);
  assert.match(launch, /https:\/\/example\.atlassian\.net\/browse\/DEMO-119/);
  assert.match(launch, /https:\/\/example\.atlassian\.net\/browse\/DEMO-104/);
});

test('a same-title existing page is skipped, not edited or replaced', async () => {
  const { created, posts } = await runFixture([titleVerification, titleLaunch]);
  assert.equal(created, 1);
  assert.deepEqual(posts.map(({ title }) => title), ['March Incident: One-Click Payment Double Charge and Rollback']);
});
