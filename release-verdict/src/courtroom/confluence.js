import { evidenceSpaceLabel, groupConfluenceEvidence } from '../dashboard/evidence-identity.mjs';
import api, { route } from '@forge/api';
import { assertReviewedVerdict, buildVerdictUpdate, managedMarker, persistReviewedVerdict } from './verdict-update.mjs';
import {
  escapeXml,
  verdictPageTitle,
  findSpaceByKey,
  matchesPublishedVerdict,
  normalizeSpaceKey,
  validSpaceKey,
} from './logic.mjs';
import { countLabel } from '../text.mjs';

export async function listCourtroomSpaces() {
  const response = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces?limit=100`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`Could not list accessible Confluence spaces (HTTP ${response.status}).`);
  }

  const data = await response.json();
  return (data.results || [])
    .filter((space) => space.id && space.key && space.name)
    .map(({ id, key, name, type }) => ({ id, key, name, type: type || '' }));
}

function issueLink(siteUrl, issue) {
  const text = `${issue.key}: ${issue.summary}${issue.scope ? ` — ${issue.scope}` : ''}`;
  if (!issue.linkable) return `<li>${escapeXml(text)}</li>`;
  const url = `${siteUrl}/browse/${encodeURIComponent(issue.key)}`;
  return `<li><a href="${escapeXml(url)}">${escapeXml(text)}</a></li>`;
}

function caseList(items, emptyText) {
  return items.length
    ? `<ul>${items.map((item) => `<li>${escapeXml(item)}</li>`).join('')}</ul>`
    : `<p>${escapeXml(emptyText)}</p>`;
}

function evidenceList(findings) {
  if (!findings.length) return '<p>No matching historical findings were returned.</p>';
  return `<ul>${groupConfluenceEvidence(findings).map((finding) => {
    const text = finding.snippet ? `${finding.title}: ${finding.snippet}` : finding.title;
    const sources = [finding, ...finding.evidenceCopies];
    const copies = finding.evidenceCopies.filter(({ url }) => url).map((copy) =>
      ` <a href="${escapeXml(copy.url)}">${escapeXml(evidenceSpaceLabel(copy))}</a>`).join('');
    const matched = [...new Set(sources.flatMap(({ matchedIssueKeys }) => matchedIssueKeys || []))];
    const primary = finding.url ? `<a href="${escapeXml(finding.url)}">${escapeXml(text)}</a>` : escapeXml(text);
    return `<li>${primary}${copies}${matched.length ? ` (Matches ${escapeXml(matched.join(', '))})` : ''}</li>`;
  }).join('')}</ul>`;
}

export async function publishVerdict({ record, siteUrl }) {
  if (record?.contract !== 'ReleaseVerdictSnapshot/v1') {
    throw new Error('Save a server-reviewed live verdict snapshot, not a browser draft.');
  }
  // Keep the exact key from the reviewed selector: personal keys are case-sensitive.
  const normalizedSpaceKey = normalizeSpaceKey(record.spaceKey);
  if (!validSpaceKey(normalizedSpaceKey)) throw new Error('Choose a valid Confluence space.');
  const spacesResponse = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces?keys=${normalizedSpaceKey}&limit=1`,
    { headers: { Accept: 'application/json' } },
  );
  if (!spacesResponse.ok) {
    throw new Error(`Could not find the Confluence space (HTTP ${spacesResponse.status}).`);
  }

  const spaces = await spacesResponse.json();
  const space = findSpaceByKey(spaces.results, normalizedSpaceKey);
  if (!space?.id) {
    throw new Error(`Confluence space "${normalizedSpaceKey}" was not found or is not accessible.`);
  }

  const savedAt = new Date().toISOString();
  const releaseName = record.fixVersion || 'All project issues';
  const title = verdictPageTitle(record.projectKey, releaseName, savedAt);
  const included = record.issues.filter((issue) => issue.linkable);
  const excluded = record.issues.filter((issue) => !issue.linkable);
  const body = [
    managedMarker(APP_LABEL, record.projectKey, escapeXml(releaseName), escapeXml(normalizedSpaceKey)),
    `<h1>Release Verdict: ${escapeXml(releaseName)}</h1>`,
    `<p><strong>Project:</strong> ${escapeXml(record.projectKey)}</p>`,
    `<p><strong>Decision:</strong> ${escapeXml(record.decision.label)}</p>`,
    `<p><strong>Courtroom recommendation:</strong> ${escapeXml(record.decision.recommendedLabel)}</p>`,
    `<p><strong>Target date or conditions:</strong> ${escapeXml(record.targetDate)}</p>`,
    `<p><strong>Rationale:</strong> ${escapeXml(record.rationale)}</p>`,
    ...(record.reviewerContext ? [`<p><strong>Reviewer context:</strong> ${escapeXml(record.reviewerContext)}</p>`] : []),
    `<p><strong>Saved at:</strong> ${escapeXml(savedAt)}</p>`,
    `<p><strong>Snapshot:</strong> ${record.counts.doneCount} of ${countLabel(record.counts.releaseCount, 'issue')} Done; ${countLabel(record.counts.blockerCount, 'active blocker')}; ${countLabel(record.counts.highRiskCount, 'high-risk historical match', 'high-risk historical matches')}.</p>`,
    `<p><strong>Dependency impact:</strong> ${escapeXml(record.impactSummary)}</p>`,
    '<h2>Ship case</h2>',
    caseList(record.caseDetails.ship, 'No positive evidence was available.'),
    '<h2>Do not ship case</h2>',
    caseList(record.caseDetails.hold, 'No blocking evidence was found in the connected sources.'),
    '<h2>Next steps</h2>',
    caseList([record.recommendation].filter(Boolean), 'Review the blockers and confirm the next release decision in Jira.'),
    '<h2>Caveats</h2>',
    caseList(record.caseDetails.caveats, 'None.'),
    '<h2>Release issues and active blockers</h2>',
    `<ul>${included.map((issue) => issueLink(siteUrl, issue)).join('')}</ul>`,
    '<h2>Excluded blocker keys</h2>',
    excluded.length ? `<ul>${excluded.map((issue) => issueLink(siteUrl, issue)).join('')}</ul>` : '<p>No unreadable blocker keys were excluded.</p>',
    '<h2>Historical evidence</h2>',
    evidenceList(record.evidence),
  ].join('');

  const response = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId: space.id,
      status: 'current',
      title,
      body: { representation: 'storage', value: body },
    }),
  });
  if (!response.ok) {
    throw new Error(`Could not save the verdict page (HTTP ${response.status}).`);
  }

  let page;
  let verified = false;
  try {
    page = await response.json();
    if (page.id) {
      const readback = await api.asUser().requestConfluence(
        route`/wiki/api/v2/pages/${page.id}?body-format=storage`,
        { headers: { Accept: 'application/json' } },
      );
      const saved = readback.ok ? await readback.json() : null;
      verified = matchesPublishedVerdict(saved, { id: page.id, spaceId: space.id, title, body });
    }
  } catch {
    // A successful POST is not retryable just because readback failed.
  }
  const webui = page?._links?.webui;
  const pageUrl = webui
    ? (webui.startsWith('http') ? webui : `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`)
    : (page?.id ? `${siteUrl}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(page.id)}` : null);
  return {
    title: page?.title || title,
    pageUrl,
    verified,
    decision: record.decision,
    snapshot: record.counts,
    impactSummary: record.impactSummary,
    lastModified: page?.version?.createdAt || savedAt,
  };
}

const APP_LABEL = 'Release Verdict';

async function loadManagedVerdict(input, siteUrl) {
  const key = typeof input.spaceKey === 'string' ? input.spaceKey.trim() : '';
  if (!validSpaceKey(key) || !/^[1-9]\d*$/.test(input.pageId || '')) throw new Error('Select an exact Confluence page ID and space.');
  const client = api.asUser();
  const options = { headers: { Accept: 'application/json' } };
  const spaces = await client.requestConfluence(route`/wiki/api/v2/spaces?keys=${key}&limit=1`, options);
  if (!spaces.ok) throw new Error('Could not identify the selected Confluence space.');
  const space = (await spaces.json()).results?.find((item) => item.key === key);
  if (!space?.id) throw new Error('Could not identify the selected Confluence space.');
  const res = await client.requestConfluence(route`/wiki/api/v2/pages/${input.pageId}?body-format=storage`, options);
  if (!res.ok) throw new Error('Could not read that Confluence page.');
  const page = await res.json();
  const result = buildVerdictUpdate({ app: APP_LABEL, page, spaceId: space.id, input: { ...input, spaceKey: key } });
  return { ...result, client, space, page, pageUrl: `${siteUrl || ''}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(input.pageId)}` };
}

export async function previewCourtroomVerdictUpdate({ siteUrl, ...input }) {
  const { preview, pageUrl } = await loadManagedVerdict(input, siteUrl);
  return { ...preview, pageUrl };
}

export async function updateCourtroomVerdict({ confirmed, preview, siteUrl }) {
  if (confirmed !== true) throw new Error('Review and confirm the exact verdict changes first.');
  const { preview: current, updatedBody, client, page, space, pageUrl } = await loadManagedVerdict(
    { ...preview, ...preview?.after }, siteUrl,
  );
  assertReviewedVerdict(preview, current);
  const { verified, version } = await persistReviewedVerdict({
    current, updatedBody, spaceId: space.id,
    requestDraft: () => client.requestConfluence(route`/wiki/api/v2/pages/${current.pageId}?get-draft=true&status=draft`,
      { headers: { Accept: 'application/json' } }),
    writePage: (body) => client.requestConfluence(route`/wiki/api/v2/pages/${current.pageId}`, {
      method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    readPage: () => client.requestConfluence(route`/wiki/api/v2/pages/${current.pageId}?body-format=storage`,
      { headers: { Accept: 'application/json' } }),
  });
  return { title: page.title, pageUrl, verified, version };
}
