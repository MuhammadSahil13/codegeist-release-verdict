import api, { route } from '@forge/api';
import { assertReviewedVerdict, buildVerdictUpdate, managedMarker, persistReviewedVerdict } from './verdict-update.mjs';
import { buildCourtroomCases, escapeXml, validSpaceKey } from './logic.mjs';

export async function listCourtroomSpaces() {
  const response = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=100`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Could not list accessible Confluence spaces (HTTP ${response.status}).`);
  const data = await response.json();
  return (data.results || [])
    .filter((item) => item.id && item.name && validSpaceKey(item.key))
    .map(({ key, name }) => ({ key, name }));
}

const verdicts = new Set(['Approve Release', 'Delay Release', 'Ship with Conditions']);

export async function publishVerdict({ snapshot, verdict, targetDate, rationale, spaceKey, siteUrl }) {
  if (!verdicts.has(verdict)) throw new Error('Choose a valid release verdict.');
  if (typeof rationale !== 'string' || !rationale.trim() || rationale.length > 2000) {
    throw new Error('Enter a rationale of 1 to 2000 characters.');
  }
  if (typeof targetDate !== 'string' || targetDate.length > 120) {
    throw new Error('Target date or conditions must be 120 characters or fewer.');
  }
  const normalizedSpaceKey = typeof spaceKey === 'string' ? spaceKey.trim() : '';
  if (!validSpaceKey(normalizedSpaceKey)) throw new Error('Enter a valid Confluence space key.');

  const spaceResponse = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces?keys=${normalizedSpaceKey}&limit=1`,
    { headers: { Accept: 'application/json' } },
  );
  if (!spaceResponse.ok) {
    throw new Error(`Could not find the Confluence space (HTTP ${spaceResponse.status}).`);
  }
  const spaceData = await spaceResponse.json();
  const space = (spaceData.results || []).find((item) => item.key === normalizedSpaceKey);
  if (!space?.id) throw new Error(`Confluence space "${normalizedSpaceKey}" was not found or is not accessible.`);

  const cases = snapshot.cases || buildCourtroomCases(snapshot);
  const savedAt = new Date().toISOString();
  const title = `Ticket Courtroom - ${cases.projectKey} - ${cases.fixVersion} - ${savedAt}`;
  const list = (items, fallback) => items.length
    ? `<ul>${items.map((item) => `<li>${escapeXml(item)}</li>`).join('')}</ul>`
    : `<p>${escapeXml(fallback)}</p>`;
  const body = [
    managedMarker(APP_LABEL, cases.projectKey, escapeXml(cases.fixVersion), escapeXml(normalizedSpaceKey)),
    `<h1>Release Verdict: ${escapeXml(cases.fixVersion)}</h1>`,
    `<p><strong>Project:</strong> ${escapeXml(cases.projectKey)}</p>`,
    `<p><strong>Decision:</strong> ${escapeXml(verdict)}</p>`,
    `<p><strong>Target date or conditions:</strong> ${escapeXml(targetDate.trim() || 'Not specified')}</p>`,
    `<p><strong>Rationale:</strong> ${escapeXml(rationale.trim())}</p>`,
    `<p><strong>Saved at:</strong> ${escapeXml(savedAt)}</p>`,
    '<h2>Ship case</h2>',
    list(cases.shipCase, 'No positive evidence was available.'),
    '<h2>Do not ship case</h2>',
    list(cases.dontShipCase, 'No blocking evidence was found in the connected sources.'),
    '<h2>Evidence limitations</h2>',
    list(cases.caveats, 'None reported.'),
    `<p><strong>Snapshot:</strong> ${cases.doneCount} of ${cases.releaseCount} issues Done; ${cases.blockers.length} overdue dependency blockers; ${cases.highRiskCount} high-risk historical matches.</p>`,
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
    if (page?.id) {
      const readback = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${page.id}?body-format=storage`,
        { headers: { Accept: 'application/json' } });
      const saved = readback.ok ? await readback.json() : null;
      verified = Boolean(saved && String(saved.id) === String(page.id) && String(saved.spaceId) === String(space.id)
        && saved.status === 'current' && saved.title === title && saved.body?.storage?.value === body);
    }
  } catch { /* A successful POST is not safe to retry. */ }
  const webui = page?._links?.webui;
  const pageUrl = webui
    ? (webui.startsWith('http') ? webui : `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`)
    : (page?.id ? `${siteUrl}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(page.id)}` : null);
  return { title: page?.title || title, pageUrl, verified };
}

const APP_LABEL = 'Ticket Courtroom';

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
