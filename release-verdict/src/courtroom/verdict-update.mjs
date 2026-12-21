import { normalizeVerdictTarget } from './logic.mjs';

export const managedMarker = (app, project, release, space) =>
  `<p><strong>Managed verdict:</strong> ${app} / ${project} / ${release} / ${space}</p>`;

const fields = [['verdict', 'Decision'], ['targetDate', 'Target date or conditions'], ['rationale', 'Rationale']];
const allowed = new Set(['Approve Release', 'Delay Release', 'Ship with Conditions']);
const escape = (value) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const decode = (value) => value.replace(/&(amp|lt|gt|quot|apos|#39);/g, (entity) => ({
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'",
}[entity]));

export function buildVerdictUpdate({ app, page, spaceId, input }) {
  const { pageId, projectKey, releaseName, spaceKey, verdict, targetDate, rationale } = input;
  const version = page?.version?.number;
  if (!/^[1-9]\d*$/.test(pageId || '') || !/^[A-Z][A-Z0-9_]*$/.test(projectKey || '')
    || typeof releaseName !== 'string' || !releaseName.trim() || releaseName.length > 255
    || typeof spaceKey !== 'string' || !spaceKey.trim()) throw new Error('Select an exact page, project, release, and space.');
  const body = page?.body?.storage?.value;
  const marker = managedMarker(app, projectKey, escape(releaseName), escape(spaceKey));
  if (String(page?.id) !== String(pageId) || !spaceId || String(page?.spaceId) !== String(spaceId)
    || page.status !== 'current' || !Number.isSafeInteger(version) || version < 1
    || typeof page.title !== 'string' || !page.title.startsWith(`${app} - ${projectKey} - ${releaseName} - `)
    || typeof body !== 'string' || body.split(marker).length !== 2) {
    throw new Error('This page is not a managed verdict for that exact project, release, and space.');
  }
  if (!allowed.has(verdict) || typeof targetDate !== 'string' || targetDate.length > 120
    || typeof rationale !== 'string' || !rationale.trim() || rationale.length > 2000) {
    throw new Error('Choose a verdict and enter valid conditions and rationale.');
  }
  const before = {};
  const after = {
    verdict,
    targetDate: normalizeVerdictTarget(targetDate, verdict),
    rationale: rationale.trim(),
  };
  let updatedBody = body;
  for (const [key, label] of fields) {
    const prefix = `<p><strong>${label}:</strong> `;
    const parts = body.split(prefix);
    const match = parts.length === 2 && /^([^<]*)<\/p>/.exec(parts[1]);
    if (!match) throw new Error('The managed verdict fields cannot be identified safely.');
    before[key] = decode(match[1]);
    updatedBody = updatedBody.replace(prefix + match[0], () => `${prefix}${escape(after[key])}</p>`);
  }
  if (fields.every(([key]) => before[key] === after[key])) throw new Error('No verdict changes to save.');
  return { updatedBody, preview: { pageId: String(pageId), projectKey, releaseName, spaceKey, title: page.title, version, before, after } };
}

export function assertReviewedVerdict(reviewed, current) {
  const keys = ['pageId', 'projectKey', 'releaseName', 'spaceKey', 'title', 'version'];
  if (keys.some((key) => reviewed?.[key] !== current[key])
    || ['before', 'after'].some((step) => fields.some(([key]) => reviewed?.[step]?.[key] !== current[step][key]))) {
    throw new Error('The verdict changed since review. Preview the latest version before confirming.');
  }
}

export async function persistReviewedVerdict({ current, updatedBody, spaceId, requestDraft, writePage, readPage }) {
  const draft = await requestDraft();
  if (draft.status !== 404) throw new Error('An active draft exists or could not be ruled out. No verdict update was sent.');
  const version = current.version + 1;
  const response = await writePage({ id: current.pageId, status: 'current', title: current.title,
    body: { representation: 'storage', value: updatedBody }, version: { number: version } });
  if (response.status === 409) throw new Error('The page changed. No verdict update was saved; preview again.');
  if (!response.ok) throw new Error('Confluence did not confirm the verdict update. Inspect the page before retrying.');
  let verified = false;
  try {
    const readback = await readPage();
    const saved = readback.ok ? await readback.json() : null;
    verified = Boolean(saved && saved.version?.number === version && saved.status === 'current'
      && String(saved.id) === current.pageId && String(saved.spaceId) === String(spaceId)
      && saved.title === current.title && saved.body?.storage?.value === updatedBody);
  } catch { /* An accepted update is not safe to retry solely on readback failure. */ }
  return { verified, version };
}
