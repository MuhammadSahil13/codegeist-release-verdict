import api, { route } from '@forge/api';
import { buildCourtroomCases, escapeXml, validSpaceKey } from './logic.mjs';

const verdicts = new Set(['Approve Release', 'Delay Release', 'Ship with Conditions']);

export async function publishVerdict({ snapshot, verdict, targetDate, rationale, spaceKey, siteUrl }) {
  if (!verdicts.has(verdict)) throw new Error('Choose a valid release verdict.');
  if (typeof rationale !== 'string' || !rationale.trim() || rationale.length > 2000) {
    throw new Error('Enter a rationale of 1 to 2000 characters.');
  }
  if (typeof targetDate !== 'string' || targetDate.length > 120) {
    throw new Error('Target date or conditions must be 120 characters or fewer.');
  }
  const normalizedSpaceKey = typeof spaceKey === 'string' ? spaceKey.trim().toUpperCase() : '';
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

  const cases = buildCourtroomCases(snapshot);
  const savedAt = new Date().toISOString();
  const title = `Release Verdict - ${cases.fixVersion} - ${savedAt.slice(0, 10)}`;
  const list = (items) => `<ul>${items.map((item) => `<li>${escapeXml(item)}</li>`).join('')}</ul>`;
  const body = [
    `<h1>Release Verdict: ${escapeXml(cases.fixVersion)}</h1>`,
    `<p><strong>Project:</strong> ${escapeXml(cases.projectKey)}</p>`,
    `<p><strong>Decision:</strong> ${escapeXml(verdict)}</p>`,
    `<p><strong>Target date or conditions:</strong> ${escapeXml(targetDate.trim() || 'Not specified')}</p>`,
    `<p><strong>Rationale:</strong> ${escapeXml(rationale.trim())}</p>`,
    `<p><strong>Saved at:</strong> ${escapeXml(savedAt)}</p>`,
    '<h2>Ship case</h2>',
    list(cases.shipCase),
    '<h2>Do not ship case</h2>',
    list(cases.dontShipCase),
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
  const page = await response.json();
  const webui = page._links?.webui || '';
  const pageUrl = webui.startsWith('http')
    ? webui
    : `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`;
  return { title: page.title || title, pageUrl };
}
