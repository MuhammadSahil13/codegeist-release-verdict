import api, { route } from '@forge/api';
import { listBlastRadiusVersions } from '../blast-radius/forge-adapter';
import { escapeXml, findSpaceByKey, normalizeSpaceKey, validSpaceKey } from '../courtroom/logic.mjs';

const scenarioLabel = 'rv-shopping-v2';
const scenarioIssues = [
  { index: '01', summary: 'Payment API idempotency support', description: 'Implement idempotency keys for payment requests; this overdue blocker affects checkout and the launch.', dueOffset: -3 },
  { index: '02', summary: 'Checkout payment integration test', description: 'Verify checkout uses the Payment API idempotency key and rejects duplicate submissions.', dueOffset: -1 },
  { index: '03', summary: 'Add one-click payment', description: 'Add one-click payment to checkout. Confirm retries cannot charge a customer twice and link the March incident regression test.', dueOffset: 0 },
  { index: '04', summary: 'Shopping App v2.0 release readiness', description: 'Coordinate release readiness, dependency checks, and operational sign-off for Shopping App v2.0.', dueOffset: 1 },
  { index: '05', summary: 'Friday sale announcement', description: 'Publish the launch announcement only after the release gate and payment regression checks pass.', dueOffset: 2 },
  { index: '06', summary: 'Cart total rounding validation', description: 'Verify cart totals and currency rounding for the new checkout.', dueOffset: 0 },
  { index: '07', summary: 'Payment retry telemetry', description: 'Add monitoring for retry rates, duplicate requests, and payment failures.', dueOffset: 1 },
  { index: '08', summary: 'Customer receipt email update', description: 'Update receipts to reflect the new one-click checkout flow.', dueOffset: 2 },
  { index: '09', summary: 'Load test checkout service', description: 'Run a checkout load test and record capacity thresholds.', dueOffset: 1 },
  { index: '10', summary: 'Fraud review for express checkout', description: 'Review risk checks that apply to express and one-click payments.', dueOffset: 2 },
  { index: '11', summary: 'Mobile checkout accessibility', description: 'Validate keyboard and screen-reader access for checkout.', dueOffset: 3 },
  { index: '12', summary: 'Payment support runbook', description: 'Document duplicate payment triage, safe rollback, and escalation steps.', dueOffset: 2 },
  { index: '13', summary: 'Feature flag for one-click payment', description: 'Add a release flag and document the rollback owner.', dueOffset: 1 },
  { index: '14', summary: 'Order confirmation consistency', description: 'Confirm order state and payment state remain consistent after retries.', dueOffset: 2 },
  { index: '15', summary: 'Checkout browser compatibility', description: 'Test checkout in supported desktop browsers.', dueOffset: 3 },
  { index: '16', summary: 'Payment API dashboard', description: 'Add a dashboard for latency, retries, and duplicate-charge alerts.', dueOffset: 2 },
  { index: '17', summary: 'Release notes for Shopping App v2.0', description: 'Prepare notes for the release after feature and support sign-off.', dueOffset: 4 },
  { index: '18', summary: 'Refund flow regression test', description: 'Verify refunds and cancellations following payment retries.', dueOffset: 3 },
  { index: '19', summary: 'Checkout analytics events', description: 'Validate analytics for checkout starts, payments, and completion.', dueOffset: 2 },
  { index: '20', summary: 'Operations launch checklist', description: 'Confirm monitoring, rollback ownership, and support readiness before launch.', dueOffset: 4 },
];
const scenarioLinks = [['01', '02'], ['01', '03'], ['02', '04'], ['03', '04'], ['04', '05']];
function scenarioSource(siteUrl, byIndex, index) {
  const issueKey = byIndex.get(index)?.key;
  const issue = scenarioIssues.find((item) => item.index === index);
  if (!issue || !/^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(issueKey || '')) {
    throw new Error('A source ticket is missing; the demo page was not created.');
  }
  return `<a href="${escapeXml(siteUrl)}/browse/${encodeURIComponent(issueKey)}">${escapeXml(issueKey)}: ${escapeXml(issue.summary)}</a>`;
}

const seededPages = [
  {
    suffix: 'march-double-charge-incident',
    title: 'March Incident: One-Click Payment Double Charge and Rollback',
    body: (siteUrl, byIndex) => `<h1>March payment incident</h1>
      <p>A one-click payment retry without an idempotency key charged some customers twice. The team rolled back the checkout change and reconciled duplicate charges.</p>
      <p>Related current work: ${scenarioSource(siteUrl, byIndex, '03')}.</p>
      <h2>Required mitigation checks</h2>
      <ul><li>Use a stable payment idempotency key.</li><li>Add a regression test that retries the same payment request and verifies a single charge.</li><li>Monitor duplicate-charge alerts and confirm rollback ownership.</li></ul>`,
  },
  {
    suffix: 'checkout-test-plan',
    title: 'Shopping App v2.0 Checkout Verification Plan',
    body: (siteUrl, byIndex) => `<h1>Checkout verification</h1>
      <p>Illustrative demo plan. This page proposes checks and expected outcomes; it does not record test execution or results.</p>
      <ol>
        <li>In a sandbox, turn on the one-click flag. Resubmit the same payment with the same idempotency key after a simulated timeout. Expect one charge and one order. Sources: ${scenarioSource(siteUrl, byIndex, '01')}; ${scenarioSource(siteUrl, byIndex, '02')}.</li>
        <li>Use a cart with a fractional tax or discount. Verify the total, receipt, and payment amount agree after rounding and retry. Source: ${scenarioSource(siteUrl, byIndex, '06')}.</li>
        <li>After the retry, refund the order once. Confirm the order and payment states reconcile and a repeated refund cannot create a duplicate credit. Sources: ${scenarioSource(siteUrl, byIndex, '14')}; ${scenarioSource(siteUrl, byIndex, '18')}.</li>
      </ol>
      <p>Release gate: record environment, build, and actual results on ${scenarioSource(siteUrl, byIndex, '02')}. Hold one-click payment if the regression fails or evidence is missing; review the gate on ${scenarioSource(siteUrl, byIndex, '04')}.</p>`,
  },
  {
    suffix: 'launch-operations',
    title: 'Shopping App v2.0 Launch Operations Checklist',
    body: (siteUrl, byIndex) => `<h1>Launch operations</h1>
      <p>Illustrative demo checklist. These are launch conditions, not evidence of sign-off, monitoring, or a completed rollout.</p>
      <ol>
        <li>Before enabling one-click payment, confirm the payment retry regression has recorded results and the release owner records a go decision. Sources: ${scenarioSource(siteUrl, byIndex, '02')}; ${scenarioSource(siteUrl, byIndex, '04')}.</li>
        <li>Assign an on-call owner and check visibility of retries, payment failures, and duplicate-charge alerts. Sources: ${scenarioSource(siteUrl, byIndex, '16')}; ${scenarioSource(siteUrl, byIndex, '20')}.</li>
        <li>If a duplicate charge is reported or payment failures exceed the agreed alert threshold, pause rollout, turn off the one-click flag, and use the support runbook to triage affected orders. Record the rollback decision. Sources: ${scenarioSource(siteUrl, byIndex, '13')}; ${scenarioSource(siteUrl, byIndex, '12')}.</li>
      </ol>
      <p>Keep the announcement on hold until release sign-off and the operations owner both confirm readiness. Source: ${scenarioSource(siteUrl, byIndex, '05')}.</p>`,
  },
];

function descriptionDocument(text) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

function dueDate(offset) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

async function requestJira(path, options) {
  const response = await api.asUser().requestJira(path, {
    headers: { Accept: 'application/json', ...(options?.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  });
  if (!response.ok) {
    throw new Error(`Jira request failed (HTTP ${response.status}): ${await response.text()}`);
  }
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

async function requestConfluence(path, options) {
  const response = await api.asUser().requestConfluence(path, {
    headers: { Accept: 'application/json', ...(options?.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  });
  if (!response.ok) {
    throw new Error(`Confluence request failed (HTTP ${response.status}): ${await response.text()}`);
  }
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

async function getOrCreateVersion(projectKey) {
  const existing = await listBlastRadiusVersions(projectKey);
  const version = existing.find((item) => item.name === 'Shopping App v2.0');
  if (version) return version.id;
  const project = await requestJira(route`/rest/api/3/project/${projectKey}`);
  const created = await requestJira(route`/rest/api/3/version`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Shopping App v2.0', projectId: project.id }),
  });
  return created.id;
}

async function findSeedIssues(projectKey) {
  const labels = scenarioIssues.map((item) => `${scenarioLabel}-${item.index}`);
  const jql = `project = "${projectKey}" AND labels in (${labels.map((label) => `"${label}"`).join(', ')})`;
  const result = await requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    body: JSON.stringify({ jql, maxResults: 100, fields: ['labels', 'issuelinks'] }),
  });
  const indexed = new Map();
  for (const issue of result.issues || []) {
    const label = (issue.fields?.labels || []).find((value) => labels.includes(value));
    if (label) indexed.set(label.slice(`${scenarioLabel}-`.length), issue);
  }
  return indexed;
}

async function ensureScenarioIssues(projectKey, versionId, existing, assigneeAccountId) {
  const byIndex = new Map();
  for (const item of scenarioIssues) {
    const found = existing.get(item.index);
    if (found) {
      byIndex.set(item.index, found);
      continue;
    }

    const created = await requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      body: JSON.stringify({
        fields: {
          project: { key: projectKey },
          issuetype: { name: 'Task' },
          summary: item.summary,
          description: descriptionDocument(item.description),
          labels: [`${scenarioLabel}-${item.index}`],
          fixVersions: [{ id: versionId }],
          duedate: dueDate(item.dueOffset),
          ...(assigneeAccountId ? { assignee: { accountId: assigneeAccountId } } : {}),
        },
      }),
    });
    byIndex.set(item.index, { key: created.key, fields: { issuelinks: [] } });
  }
  return byIndex;
}

async function ensureScenarioLinks(byIndex) {
  for (const [fromIndex, toIndex] of scenarioLinks) {
    const from = byIndex.get(fromIndex);
    const to = byIndex.get(toIndex);
    const alreadyLinked = (from?.fields?.issuelinks || []).some((link) =>
      link.type?.outward === 'blocks' && link.outwardIssue?.key === to.key);
    if (alreadyLinked) continue;

    await requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      body: JSON.stringify({
        type: { name: 'Blocks' },
        inwardIssue: { key: from.key },
        outwardIssue: { key: to.key },
      }),
    });
  }
}

async function findSeedPage(spaceId, title) {
  const result = await requestConfluence(
    route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&limit=1`,
  );
  return (result.results || []).some((page) => page.title === title);
}

// Resolves the selected space as the viewer. Done before any Jira write so a bad
// space never leaves a half-seeded project behind.
async function resolveSpace(spaceKey) {
  const spaceResponse = await requestConfluence(
    route`/wiki/api/v2/spaces?keys=${spaceKey}&limit=1`,
  );
  const space = findSpaceByKey(spaceResponse.results, spaceKey);
  if (!space?.id) throw new Error(`Confluence space "${spaceKey}" was not found or is not accessible.`);
  return space;
}

async function ensureScenarioPages(space, siteUrl, byIndex) {
  let created = 0;
  for (const page of seededPages) {
    if (await findSeedPage(space.id, page.title)) continue;
    try {
      await requestConfluence(route`/wiki/api/v2/pages`, {
        method: 'POST',
        body: JSON.stringify({
          spaceId: space.id,
          status: 'current',
          title: page.title,
          body: { representation: 'storage', value: page.body(siteUrl, byIndex) },
        }),
      });
    } catch (error) {
      if (!error.message.includes('A page with this title already exists')) throw error;
      if (!await findSeedPage(space.id, page.title)) throw error;
      continue;
    }
    created += 1;
  }
  return created;
}

const DEMO_KEY_PREFIX = 'SHOP';
const DEMO_NAME_PREFIX = 'Shopping App Demo';

function makeRunSuffix() {
  return String(Date.now()).slice(-4);
}

async function createFreshDemoProject(fallbackProjectKey, accountId, runSuffix) {
  const freshKey = `${DEMO_KEY_PREFIX}${runSuffix}`;
  const freshName = `${DEMO_NAME_PREFIX} ${runSuffix}`;
  if (accountId) {
    try {
      const createResponse = await api.asUser().requestJira(route`/rest/api/3/project`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: freshKey,
          name: freshName,
          projectTypeKey: 'software',
          projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
          leadAccountId: accountId,
          assigneeType: 'PROJECT_LEAD',
        }),
      });
      if (createResponse.ok) {
        return { projectKey: freshKey, projectName: freshName, createdProject: true };
      }
    } catch {
      // Fall back to the selected project if project creation is restricted.
    }
  }
  return { projectKey: fallbackProjectKey, projectName: fallbackProjectKey, createdProject: false };
}

async function createFreshDemoSpace(fallbackSpaceKey, runSuffix) {
  const freshKey = `${DEMO_KEY_PREFIX}${runSuffix}`;
  const freshName = `${DEMO_NAME_PREFIX} ${runSuffix}`;
  try {
    const createResponse = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: freshKey,
        name: freshName,
        description: {
          representation: 'plain',
          value: 'Dedicated Release Verdict demo incident and verification docs.',
        },
      }),
    });
    if (createResponse.ok) {
      const created = JSON.parse(await createResponse.text());
      if (created?.id) {
        return {
          space: { id: created.id, key: created.key || freshKey, name: created.name || freshName },
          createdSpace: true,
        };
      }
    }
  } catch {
    // Fall back to the selected Confluence space if space creation is restricted.
  }
  const fallback = await resolveSpace(fallbackSpaceKey);
  return { space: fallback, createdSpace: false };
}

export async function previewShoppingScenario({ projectKey, spaceKey, createFreshSpace = false }) {
  const project = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';
  const space = normalizeSpaceKey(spaceKey);
  if (!/^[A-Z][A-Z0-9_]*$/.test(project)) throw new Error('Provide a valid Jira project key.');
  if (!validSpaceKey(space)) throw new Error('Choose a valid Confluence space.');
  if (createFreshSpace) {
    const plan = {
      projectKey: project,
      spaceKey: space,
      createFreshSpace: true,
      createVersion: true,
      createIssues: scenarioIssues.map((item) => ({ title: item.summary, due: dueDate(item.dueOffset) })),
      createPages: seededPages.map((page) => page.title),
      createDependencies: scenarioLinks.map(([from, to]) =>
        `${scenarioIssues.find((item) => item.index === from).summary} blocks ${scenarioIssues.find((item) => item.index === to).summary}`),
    };
    return { ...plan, preview: JSON.stringify(plan) };
  }
  const [resolvedSpace, versions, issues] = await Promise.all([
    resolveSpace(space), listBlastRadiusVersions(project), findSeedIssues(project),
  ]);
  const pages = await Promise.all(seededPages.map(async (page) => ({
    title: page.title, exists: await findSeedPage(resolvedSpace.id, page.title),
  })));
  const plan = {
    projectKey: project, spaceKey: space,
    createVersion: !versions.some((item) => item.name === 'Shopping App v2.0'),
    createIssues: scenarioIssues.filter((item) => !issues.has(item.index))
      .map((item) => ({ title: item.summary, due: dueDate(item.dueOffset) })),
    createPages: pages.filter((page) => !page.exists).map((page) => page.title),
    createDependencies: scenarioLinks.flatMap(([from, to]) => {
      const source = issues.get(from), target = issues.get(to);
      if (target && (source?.fields?.issuelinks || []).some((link) =>
        link.type?.outward === 'blocks' && link.outwardIssue?.key === target.key)) return [];
      return [`${source?.key || scenarioIssues.find((item) => item.index === from).summary} blocks ${target?.key || scenarioIssues.find((item) => item.index === to).summary}`];
    }),
  };
  return { ...plan, preview: JSON.stringify(plan) };
}

export async function seedShoppingScenario({
  projectKey, spaceKey, siteUrl, accountId = '', confirmed, preview, createFreshSpace = false,
}) {
  if (confirmed !== true || typeof preview !== 'string') throw new Error('Confirm the exact sample scenario first.');
  const project = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';
  // Personal space keys ("~7120...") are case-sensitive: never change their case.
  const space = normalizeSpaceKey(spaceKey);
  if (!/^[A-Z][A-Z0-9_]*$/.test(project)) throw new Error('Provide a valid Jira project key.');
  if (!validSpaceKey(space)) throw new Error('Choose a valid Confluence space.');
  if (typeof siteUrl !== 'string' || !/^https:\/\/[a-z0-9.-]+$/i.test(siteUrl)) {
    throw new Error('The Jira site URL is unavailable; reload the project page and retry.');
  }

  const latest = await previewShoppingScenario({ projectKey: project, spaceKey: space, createFreshSpace });
  if (latest.preview !== preview) throw new Error('Sample data changed. Review the updated preview before trying again.');

  let targetProject = project;
  let projectName = project;
  let createdProject = false;
  let resolvedSpace;
  let createdSpace = false;

  if (createFreshSpace) {
    const runSuffix = makeRunSuffix();
    const spaceResult = await createFreshDemoSpace(space, runSuffix);
    resolvedSpace = spaceResult.space;
    createdSpace = spaceResult.createdSpace;
    const projectResult = await createFreshDemoProject(project, accountId || null, runSuffix);
    targetProject = projectResult.projectKey;
    projectName = projectResult.projectName;
    createdProject = projectResult.createdProject;
  } else {
    resolvedSpace = await resolveSpace(space);
  }

  const versionId = await getOrCreateVersion(targetProject);
  const existing = await findSeedIssues(targetProject);
  const byIndex = await ensureScenarioIssues(targetProject, versionId, existing, accountId || null);
  await ensureScenarioLinks(byIndex);
  const createdPages = await ensureScenarioPages(resolvedSpace, siteUrl, byIndex);
  const createdIssues = scenarioIssues.filter((item) => !existing.has(item.index)).length;
  return {
    contract: 'JudgeScenarioSeed/v1',
    projectKey: targetProject,
    projectName,
    createdProject,
    spaceKey: resolvedSpace.key,
    spaceName: resolvedSpace.name || resolvedSpace.key,
    createdSpace,
    jiraSpaceUrl: `${siteUrl}/browse/${encodeURIComponent(targetProject)}`,
    confluenceSpaceUrl: `${siteUrl}/wiki/spaces/${encodeURIComponent(resolvedSpace.key)}`,
    versionId: String(versionId),
    fixVersion: 'Shopping App v2.0',
    createdIssues,
    existingIssues: scenarioIssues.length - createdIssues,
    linkedDependencies: scenarioLinks.length,
    createdPages,
    totalPages: seededPages.length,
  };
}
