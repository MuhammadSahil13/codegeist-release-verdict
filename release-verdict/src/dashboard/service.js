import api, { route } from '@forge/api';
import { scanGhostHistory } from '../resolvers/ghost';
import {
  buildHistoricalRiskContract,
  unavailableHistoricalRiskContract,
} from '../contracts/historical-risk.mjs';
import { historicalRiskBatchSize } from './history.mjs';

const isIssueKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(value);
const isProjectKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*$/i.test(value);
const historicalScanConcurrency = 2;

export async function collectReleaseHistoricalRisk(
  issueKeys,
  siteUrl = '',
  { versionName = '', cloudId = '', excludedIssueKeys = issueKeys } = {},
) {
  if (!Array.isArray(issueKeys) || issueKeys.some((key) => !isIssueKey(key))) {
    throw new Error('HistoricalRisk requires a list of valid Jira issue keys.');
  }
  if (!Array.isArray(excludedIssueKeys) || excludedIssueKeys.some((key) => !isIssueKey(key))) {
    throw new Error('HistoricalRisk requires a list of valid release issue keys to exclude.');
  }
  if (typeof versionName !== 'string' || versionName.length > 255) {
    throw new Error('HistoricalRisk requires a valid Jira release name.');
  }

  const keys = [...new Set(issueKeys.map((key) => key.toUpperCase()))];
  if (!keys.length) return buildHistoricalRiskContract([], 0);
  if (keys.length > historicalRiskBatchSize) {
    throw new Error(`HistoricalRisk scans at most ${historicalRiskBatchSize} issues per request.`);
  }
  const releaseKeys = [...new Set(excludedIssueKeys.map((key) => key.toUpperCase()))];
  const exclusions = versionName.trim()
    ? { excludedIssueKeys: releaseKeys, excludedFixVersionNames: [versionName.trim()] }
    : { excludedIssueKeys: releaseKeys };
  const results = new Array(keys.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(historicalScanConcurrency, keys.length) },
    async () => {
      while (nextIndex < keys.length) {
        const index = nextIndex;
        nextIndex += 1;
        const issueKey = keys[index];
        try {
          const data = await scanGhostHistory(issueKey, siteUrl, { ...exclusions, cloudId });
          results[index] = data?.riskLevel
            ? { issueKey, data }
            : { issueKey, error: 'HistoricalRisk provider returned no risk level.' };
        } catch (error) {
          results[index] = {
            issueKey,
            error: error?.message || 'HistoricalRisk scan failed.',
          };
        }
      }
    },
  );
  await Promise.all(workers);
  return buildHistoricalRiskContract(results, keys.length);
}

function safeCqlValue(value) {
  return String(value || '')
    .replace(/[^a-z0-9 ._-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pageUrl(webui, siteUrl) {
  if (!webui) return '';
  if (webui.startsWith('http')) return webui;
  return `${siteUrl}/wiki${webui.startsWith('/wiki') ? webui.slice(5) : webui}`;
}

const decodeStorageText = (value) => String(value || '')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .trim();

function storageField(body, label) {
  const match = new RegExp(`<p><strong>${label}:</strong>\\s*([^<]*)<\\/p>`, 'i').exec(body || '');
  return match ? decodeStorageText(match[1]) : '';
}

function savedVerdictDetails(body) {
  const decisionLabel = storageField(body, 'Decision');
  const snapshot = storageField(body, 'Snapshot');
  const impactSummary = storageField(body, 'Dependency impact');
  const counts = /^(\d+) of (\d+) issues? Done; (\d+) active blockers?; (\d+) high-risk historical matches?\.$/.exec(snapshot);
  return {
    decision: decisionLabel ? { label: decisionLabel } : null,
    snapshot: counts ? {
      doneCount: Number(counts[1]), releaseCount: Number(counts[2]),
      blockerCount: Number(counts[3]), highRiskCount: Number(counts[4]),
    } : null,
    impactSummary,
  };
}

export async function getSavedReleaseVerdict({ projectKey, fixVersion, siteUrl = '' }) {
  if (!isProjectKey(projectKey)) throw new Error('Enter a valid Jira project key.');
  const version = safeCqlValue(fixVersion);

  const releaseClause = version ? ` AND title ~ "${version}"` : '';
  const cql = `type = "page" AND title ~ "Release Verdict"${releaseClause} AND text ~ "${projectKey.toUpperCase()}" ORDER BY lastmodified DESC`;
  try {
    const response = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=10&excerpt=indexed`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) {
      return {
        status: 'unavailable',
        message: `Confluence verdict search failed (HTTP ${response.status}).`,
        title: '',
        url: '',
        lastModified: null,
      };
    }

    const data = await response.json();
    const pages = (data.results || [])
      .filter((item) => {
        const prefix = ('Release Verdict - ' + projectKey.toUpperCase() + ' - ' + (fixVersion || 'All project issues') + ' - ').toLowerCase();
        const title = String(item.title || item.content?.title || '').toLowerCase();
        return title.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}t/.test(title.slice(prefix.length));
      })
      .sort((left, right) =>
        String(right.lastModified || '').localeCompare(String(left.lastModified || '')));
    const latest = pages[0];
    if (!latest) return { status: 'pending', title: '', url: '', lastModified: null };

    const content = latest.content || {};
    let details = { decision: null, snapshot: null, impactSummary: '' };
    if (content.id) {
      try {
        const page = await api.asUser().requestConfluence(
          route`/wiki/api/v2/pages/${content.id}?body-format=storage`,
          { headers: { Accept: 'application/json' } },
        );
        if (page.ok) details = savedVerdictDetails((await page.json())?.body?.storage?.value);
      } catch {
        // The page link remains useful when the optional structured read is unavailable.
      }
    }
    return {
      status: 'saved',
      title: latest.title || content.title || 'Saved release verdict',
      url: pageUrl(content._links?.webui || latest.url, siteUrl)
        || (content.id ? `${siteUrl}/wiki/pages/viewpage.action?pageId=${encodeURIComponent(content.id)}` : ''),
      lastModified: latest.lastModified || null,
      ...details,
    };
  } catch (error) {
    return {
      status: 'unavailable',
      message: error?.message || 'Confluence verdict search failed.',
      title: '',
      url: '',
      lastModified: null,
    };
  }
}

export { unavailableHistoricalRiskContract };
