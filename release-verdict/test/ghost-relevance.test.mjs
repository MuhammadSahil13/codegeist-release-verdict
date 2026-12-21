import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMatch } from '../../packages/ghost-core/analysis.mjs';
import { scanGhostHistory } from '../../packages/ghost-core/index.mjs';

const docs = [
  ['1', 'Shopping App Checkout Verification Plan', 'Test payment retries, cart totals, refunds, and payment behavior.'],
  ['2', 'Shopping App Launch Operations Checklist', 'Confirm payment API monitoring, support, and rollback owner before launch. Test checkout.'],
  ['3', 'March Incident: One-Click Payment Double Charge and Rollback', 'A payment retry charged customers twice. The team rolled back checkout.'],
];
const version = { id: '8', name: 'Version 2.0' };
function fixture(summary, description) {
  const issueData = { key: 'SHOP-8', fields: { summary, description, project: { key: 'SHOP' }, fixVersions: [version] } };
  const seen = [];
  const ok = (value) => ({ ok: true, json: async () => value });
  const notFound = { ok: false, status: 404 };
  const forge = {
    route: (parts, ...values) => String.raw({ raw: parts }, ...values),
    api: { asUser: () => ({
      requestJira: async (path, options) => {
        if (path.includes('/properties/')) return notFound;
        if (path.includes('/search/')) {
          seen.push(JSON.parse(options.body).jql);
          return ok({ issues: [issueData, { key: 'SHOP-9', fields: {
            summary: 'Payment Checkout Incident', description: 'Duplicate charge rolled back.', fixVersions: [version],
          } }] });
        }
        return ok(issueData);
      },
      requestConfluence: async () => ok({ results: docs.map(([id, title, excerpt]) =>
        ({ title, excerpt, content: { id, _links: { webui: '/spaces/SD/pages/' + id } } })) }),
    }) },
  };
  return { issueData, forge, seen };
}

test('exact terms avoid substring noise and detect a hyphenated failure phrase', () => {
  assert.deepEqual(analyzeMatch('Debug a discharge for repaint; a post-mortem followed.', ['pay', 'charge']).matchedKeywords, []);
  assert.ok(analyzeMatch('Post-mortem recorded a duplicate-charge.', ['charge']).matchedRisks.includes('duplicate'));
});

test('checkout integration surfaces the incident above routine verification and launch documents', async () => {
  const { forge, seen, issueData } = fixture('Checkout payment integration test',
    'Verify that checkout payment retries work; link the payment integration test.');
  const panel = await scanGhostHistory(issueData.key, 'https://test.atlassian.net', forge);
  const fromContext = await scanGhostHistory(issueData.key, 'https://test.atlassian.net', { ...forge, issueData });
  assert.equal(panel.riskLevel, 'HIGH');
  assert.equal(panel.findings[0].id, '3');
  assert.equal(panel.findings[0].severity, 'HIGH');
  assert.equal(panel.findings.find(({ id }) => id === '1')?.severity, 'LOW');
  assert.equal(panel.findings.find(({ id }) => id === '2')?.severity, 'LOW');
  assert.equal(panel.findings.some(({ source }) => source === 'JIRA'), false);
  assert.deepEqual(panel, fromContext);
  assert.equal(seen[0], seen[1]);
  assert.match(seen[0], /Version 2.0/);
});

test('announcement is not high risk on generic launch gating and a shared payment mention', async () => {
  const { forge, issueData } = fixture('Friday sale announcement',
    'Publish the launch announcement only after the release gate and payment regression checks pass.');
  const result = await scanGhostHistory(issueData.key, 'https://test.atlassian.net', forge);
  assert.notEqual(result.riskLevel, 'HIGH');
  assert.equal(result.findings.some((finding) => finding.severity === 'HIGH'), false);
});

test('open Jira matches outside the fixVersion remain current and cannot establish history', async () => {
  const { forge, issueData } = fixture('Checkout payment integration test', 'Payment idempotency retries and duplicate charge checks.');
  const issue = (key, category, versionName) => ({
    key,
    fields: {
      summary: 'Payment checkout incident after duplicate charge',
      description: 'A payment retry charged the customer twice and required a rollback.',
      status: { name: category === 'done' ? 'Closed' : 'In Progress', statusCategory: { key: category } },
      fixVersions: [{ id: '99', name: versionName }],
    },
  });
  const activeLink = issue('SHOP-11', 'indeterminate', 'Outside v1');
  issueData.fields.issuelinks = [{ type: { inward: 'is blocked by' }, inwardIssue: activeLink }];
  const viewer = forge.api.asUser();
  const client = { ...forge, api: { asUser: () => ({
    ...viewer, requestJira: async (path, options) => path.includes('/search/jql')
      ? { ok: true, json: async () => ({ issues: [activeLink, issue('SHOP-15', 'new', 'Outside v1'), issue('SHOP-16', 'done', 'Previous v1')] }) }
      : viewer.requestJira(path, options),
  }) } };
  const result = await scanGhostHistory(issueData.key, 'https://test.atlassian.net', { ...client, issueData });
  assert.equal(result.riskLevel, 'HIGH');
  assert.ok(result.findings.some((finding) => finding.id === '3' && finding.severity === 'HIGH'));
  assert.deepEqual(result.findings.filter(({ source }) => source === 'JIRA').map(({ id }) => id), ['SHOP-16']);
  assert.deepEqual(result.currentReleaseLinks.map(({ key, scope, status }) => [key, scope, status]), [
    ['SHOP-11', 'linked', 'In Progress'], ['SHOP-15', 'active', 'In Progress'],
  ]);
});
