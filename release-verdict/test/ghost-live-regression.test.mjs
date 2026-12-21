import test from 'node:test';
import assert from 'node:assert/strict';
import { scanGhostHistory } from '../../packages/ghost-core/index.mjs';

const route = (strings, ...values) => String.raw({ raw: strings }, ...values);
const ok = (body) => ({ ok: true, json: async () => body });
const march = { title: 'March Incident: One-Click Payment Double Charge and Rollback',
  content: { id: '295127', _links: { webui: '/spaces/EO/pages/295127' } }, excerpt: 'March payment incident' };
const priorVerdict = { title: 'Release Verdict - PLAT - Shopping App v2.0 - 2025-03-01T00:00:00.000Z',
  content: { id: '999', _links: { webui: '/spaces/PLAT/pages/999' } },
  excerpt: 'Delay release because of an unresolved blocker.' };
const checkout = { key: 'PLAT-33511', fields: {
  project: { key: 'PLAT' }, summary: 'Checkout payment integration test',
  description: 'Verify checkout uses the Payment API idempotency key and rejects duplicate submissions.',
} };
const readiness = { key: 'PLAT-33513', fields: { project: { key: 'PLAT' },
  summary: 'Shopping App v2.0 release readiness',
  description: 'Coordinate release readiness, dependency checks, and operational sign-off for Shopping App v2.0.',
  issuelinks: [{ type: { inward: 'is blocked by' }, inwardIssue: {
    key: 'PLAT-33512', fields: { summary: 'Add one-click payment', status: { statusCategory: { key: 'new' } } },
  } }],
} };
const options = { route, api: { asUser: () => ({
  requestJira: async (url) => url.includes('/search/jql')
    ? ok({ issues: [{ key: 'PLAT-170', fields: { summary: 'Analytics dashboard integration',
      description: 'An unrelated analytics dashboard integration was validated in a test checkout.' } }] })
    : url.includes('/properties/') ? { ok: false, status: 404 } : ok(url.includes('33513') ? readiness : checkout),
  requestConfluence: async (url) => {
    if (url.includes('/api/v2/pages/295127')) return ok({ body: { storage: {
      value: '<p>A checkout payment retry without an idempotency key caused a duplicate charge.</p>',
    } } });
    return url.includes('title ~ "incident"') && url.includes('text ~ "payment"')
      ? ok({ results: [march] }) : ok({ results: [] });
  },
}) } };
const site = 'https://demo.atlassian.net';
const verdictOnlyOptions = {
  ...options,
  api: { asUser: () => ({
    ...options.api.asUser(),
    requestConfluence: async () => ok({ results: [priorVerdict] }),
  }) },
};

test('checkout Ghost pulls the March incident from a focused query and uses the actual evidence body', async () => {
  const model = await scanGhostHistory(checkout.key, site, options);
  assert.equal(model.riskLevel, 'HIGH');
  assert.deepEqual(model.findings.map(({ id }) => id), ['295127']);
  assert.match(model.findings[0].snippet, /idempotency key/);
});

test('release readiness shows real high past risk through an open blocker, across panel and preloaded paths', async () => {
  const model = await scanGhostHistory(readiness.key, site, options);
  const preloaded = await scanGhostHistory(readiness.key, site, { ...options, issueData: readiness });
  assert.equal(model.riskLevel, 'HIGH');
  assert.equal(model.findings[0].id, '295127');
  assert.match(model.findings[0].snippet, /^Via upstream blocker PLAT-33512:/);
  assert.deepEqual(model.findings, preloaded.findings);
  const noBlocker = { ...readiness, fields: { ...readiness.fields, issuelinks: [] } };
  assert.equal((await scanGhostHistory(readiness.key, site, { ...options, issueData: noBlocker })).riskLevel, 'LOW');
});

test('Release Verdict pages are not historical Ghost evidence, while the March incident remains so', async () => {
  const ownVerdictOnly = await scanGhostHistory(readiness.key, site, verdictOnlyOptions);
  assert.equal(ownVerdictOnly.riskLevel, 'LOW');
  assert.equal(ownVerdictOnly.findingsCount, 0);
  assert.deepEqual(ownVerdictOnly.findings, []);

  const marchIncident = await scanGhostHistory(readiness.key, site, options);
  assert.equal(marchIncident.riskLevel, 'HIGH');
  assert.equal(marchIncident.findingsCount, 1);
  assert.equal(marchIncident.findings[0].id, '295127');
});
