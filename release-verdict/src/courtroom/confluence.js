import api, { route } from '@forge/api';
import {
  escapeXml,
  findSpaceByKey,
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
  const url = `${siteUrl}/browse/${encodeURIComponent(issue.key)}`;
  return `<li><a href="${escapeXml(url)}">${escapeXml(issue.key)}: ${escapeXml(issue.summary)}</a></li>`;
}

function caseList(items, emptyText) {
  return items.length
    ? `<ul>${items.map((item) => `<li>${escapeXml(item)}</li>`).join('')}</ul>`
    : `<p>${escapeXml(emptyText)}</p>`;
}

function evidenceList(findings) {
  if (!findings.length) return '<p>No matching historical findings were returned.</p>';
  return `<ul>${findings.map((finding) => {
    const text = `${finding.title}: ${finding.snippet || ''}`;
    return `<li>${finding.url
      ? `<a href="${escapeXml(finding.url)}">${escapeXml(text)}</a>`
      : escapeXml(text)}</li>`;
  }).join('')}</ul>`;
}

export async function publishVerdict({ snapshot, verdict, targetDate, rationale, spaceKey, siteUrl }) {
  const allowedVerdicts = new Set(['Approve Release', 'Delay Release', 'Ship with Conditions']);
  if (!allowedVerdicts.has(verdict)) throw new Error('Choose a valid release verdict.');
  if (typeof rationale !== 'string' || !rationale.trim() || rationale.length > 2000) {
    throw new Error('Enter a rationale of 1 to 2000 characters.');
  }
  if (typeof targetDate !== 'string' || targetDate.length > 120) {
    throw new Error('Target date or conditions must be 120 characters or fewer.');
  }

  // Keep the exact key from the selector: personal space keys are case-sensitive.
  const normalizedSpaceKey = normalizeSpaceKey(spaceKey);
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

  const cases = snapshot.cases;
  const savedAt = new Date().toISOString();
  const releaseName = cases.fixVersion || 'All project issues';
  const title = `Release Verdict - ${cases.projectKey} - ${releaseName} - ${savedAt.slice(0, 10)}`;
  const issues = snapshot.graph.nodes.filter((issue) => issue.inRelease);
  const findings = [
    ...snapshot.history.jiraFindings,
    ...snapshot.history.confluenceFindings,
  ].slice(0, 10);
  const body = [
    `<h1>Release Verdict: ${escapeXml(releaseName)}</h1>`,
    `<p><strong>Project:</strong> ${escapeXml(cases.projectKey)}</p>`,
    `<p><strong>Decision:</strong> ${escapeXml(verdict)}</p>`,
    `<p><strong>Target date or conditions:</strong> ${escapeXml(targetDate.trim() || 'Not specified')}</p>`,
    `<p><strong>Rationale:</strong> ${escapeXml(rationale.trim())}</p>`,
    `<p><strong>Saved at:</strong> ${escapeXml(savedAt)}</p>`,
    `<p><strong>Snapshot:</strong> ${cases.doneCount} of ${countLabel(cases.releaseCount, 'issue')} Done; ${countLabel(cases.blockers.length, 'overdue dependency blocker')}; ${countLabel(cases.highRiskCount, 'high-risk historical match', 'high-risk historical matches')}.</p>`,
    '<h2>Ship case</h2>',
    caseList(cases.shipCase, 'No positive evidence was available.'),
    '<h2>Do not ship case</h2>',
    caseList(cases.dontShipCase, 'No blocking evidence was found in the connected sources.'),
    '<h2>Next steps</h2>',
    caseList([cases.actionPlan?.oneLineRecommendation].filter(Boolean), 'Review the blockers and confirm the next release decision in Jira.'),
    '<h2>Caveats</h2>',
    caseList(cases.caveats || [], 'None.'),
    '<h2>Release issues</h2>',
    `<ul>${issues.map((issue) => issueLink(siteUrl, issue)).join('')}</ul>`,
    '<h2>Historical evidence</h2>',
    evidenceList(findings),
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
  return {
    title: page.title || title,
    pageUrl,
    verdict,
    lastModified: page.version?.createdAt || savedAt,
  };
}
