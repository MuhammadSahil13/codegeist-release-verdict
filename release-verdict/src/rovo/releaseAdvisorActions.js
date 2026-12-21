import api, { route } from '@forge/api';
import {
  applyScheduleCompression,
  deferIssuesFromRelease,
  listCourtroomVersions,
  loadCourtroomSnapshot,
} from '../courtroom/service';

const isProjectKey = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/i.test(value.trim());

/**
 * Rovo Action (GET): Analyzes a Jira project/release and returns the full
 * actionable rescue plan — root-cause blockers, story-by-story focus queue,
 * Cut & Ship scope-cut recommendation, and Schedule Compression proposal.
 */
export async function proposeReleaseRescueAction(payload = {}) {
  const input = payload?.payload || payload || {};
  const projectKey = String(input.projectKey || '').trim().toUpperCase();
  const requested = String(input.fixVersion || '').trim();
  const fixVersion = /^all project issues$/i.test(requested) ? '' : requested;
  if (!isProjectKey(projectKey)) {
    return { error: 'Provide a valid Jira project key (for example, APP).' };
  }

  try {
    const versions = await listCourtroomVersions(projectKey);
    const matchedVersion = fixVersion
      ? versions.find((v) => v.name.toLowerCase() === fixVersion.toLowerCase())
      : null;

    if (fixVersion && !matchedVersion) {
      return { error: `Release "${fixVersion}" was not found in project ${projectKey}.` };
    }

    const snapshot = await loadCourtroomSnapshot({
      projectKey,
      versionId: matchedVersion?.id || '',
    });
    const plan = snapshot.cases.actionPlan;
    const versionId = matchedVersion?.id || '';
    const withLink = (item) => ({ ...item, url: '/browse/' + item.key });
    const deferrals = versionId ? (plan.deferKeys || []).map((key) => withLink({
      key, versionId, before: 'Included in ' + matchedVersion.name, after: 'Removed from ' + matchedVersion.name,
    })) : [];
    const compressionPlan = plan.compressionPlan ? {
      ...plan.compressionPlan,
      proposedUpdates: plan.compressionPlan.proposedUpdates
        .filter((item) => item.currentDueDate !== item.proposedDueDate)
        .map((item) => withLink({ ...item, expectedDueDate: item.currentDueDate ?? null })),
    } : null;
    return {
      projectKey,
      versionId,
      fixVersion: snapshot.cases.fixVersion,
      riskLevel: snapshot.cases.riskLevel,
      doneCount: snapshot.cases.doneCount,
      releaseCount: snapshot.cases.releaseCount,
      oneLineRecommendation: 'Review the options below against the release evidence before deciding whether to ship.',
      rootCauseBlockers: (plan.rootCauseBlockers || []).map(withLink),
      focusQueue: (plan.focusQueue || []).map(withLink),
      cutAndShipSuggestion: versionId ? plan.cutAndShipSuggestion : null,
      deferKeys: deferrals.map(({ key }) => key),
      deferrals,
      compressionPlan,
      readOnly: true,
      partial: ['This proposal checks Jira scope and dependencies, not Confluence history or saved verdicts. Run get-courtroom-evidence before recommending a ship decision.'],
      unchanged: 'No Jira issues, release membership, dates, or Confluence pages were changed.',
      nextStep: 'Review the exact proposed changes and risk. Confirm a specific set only if you want it applied.',
    };
  } catch {
    return { error: 'Could not analyze release rescue options. Check the selection and retry.' };
  }
}

const issueKeyPattern = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const validDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

async function readIssueState(key) {
  const path = route`/rest/api/3/issue/${key}?fields=duedate,fixVersions`;
  const response = await api.asUser().requestJira(path, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Jira state could not be checked.');
  const { fields } = await response.json();
  if (!fields || !Array.isArray(fields.fixVersions) || !Object.hasOwn(fields, 'duedate')) throw new Error('Jira returned incomplete issue state.');
  return { dueDate: fields.duedate || null, versions: fields.fixVersions.map((version) => String(version.id)), url: '/browse/' + key };
}

async function runConfirmedBatch(rows, matchesBefore, matchesAfter, writeOne) {
  const checked = await Promise.all(rows.map(async (row) => {
    try { return { row, current: await readIssueState(row.key) }; }
    catch { return { row, current: null }; }
  }));
  const changedSinceReview = checked.filter(({ row, current }) => !current || !matchesBefore(row, current));
  if (changedSinceReview.length) {
    return {
      error: 'Jira changed or could not be checked. No writes were attempted. Review the exact values and confirm again.',
      unchanged: rows.map(({ key }) => key),
      needsReview: changedSinceReview.map(({ row }) => row.key),
    };
  }
  const updated = [], failed = [], unverified = [];
  for (const { row, current } of checked) {
    let accepted;
    try { accepted = await writeOne(row); }
    catch {
      unverified.push({ key: row.key, url: current.url, reason: 'Jira did not confirm whether the change was applied.' });
      continue;
    }
    if (!accepted) {
      failed.push({ key: row.key, url: current.url, reason: 'Jira did not apply the planned change; refresh before trying again.' });
      continue;
    }
    let verified = false;
    try { verified = matchesAfter(row, await readIssueState(row.key)); }
    catch { /* Keep accepted writes separate from verified writes. */ }
    if (verified) updated.push({ ...row, url: current.url });
    else unverified.push({ key: row.key, url: current.url, reason: 'Jira accepted the change but the new value could not be verified.' });
  }
  return { updated, failed, unverified, status: failed.length || unverified.length ? updated.length ? 'partial' : 'blocked' : 'verified' };
}

export async function applyScheduleCompressionAction(payload = {}) {
  const input = payload?.payload || payload || {};
  if (input.confirmed !== true) return { error: 'Confirm this exact Jira change before proceeding.' };
  let updates;
  try { updates = JSON.parse(String(input.updates || '')); }
  catch { return { error: 'Provide the exact confirmed due date changes as a list.' }; }
  if (!Array.isArray(updates) || !updates.length || updates.length > 15 || updates.some((item) =>
    !item || typeof item.key !== 'string' || !issueKeyPattern.test(item.key)
      || !Object.hasOwn(item, 'expectedDueDate')
      || (item.expectedDueDate !== null && !validDate(item.expectedDueDate)) || !validDate(item.proposedDueDate)
      || item.expectedDueDate === item.proposedDueDate)
    || new Set(updates.map((item) => item.key)).size !== updates.length) {
    return { error: 'Review 1 to 15 distinct Jira keys with an exact current and different proposed due date.' };
  }
  const rows = updates.map(({ key, expectedDueDate, proposedDueDate }) => ({ key, expectedDueDate, proposedDueDate }));
  return runConfirmedBatch(rows,
    (row, current) => current.dueDate === row.expectedDueDate,
    (row, current) => current.dueDate === row.proposedDueDate,
    async (row) => (await applyScheduleCompression({ updates: [row], confirmed: true })).updated.some(({ key }) => key === row.key));
}

export async function deferBlockedIssuesAction(payload = {}) {
  const input = payload?.payload || payload || {};
  if (input.confirmed !== true) return { error: 'Confirm this exact Jira change before proceeding.' };
  const versionId = String(input.versionId || '').trim();
  const keysRaw = input.issueKeys || '';
  const keys = Array.isArray(keysRaw) ? keysRaw : String(keysRaw).split(',');
  const issueKeys = keys.map((key) => typeof key === 'string' ? key.trim().toUpperCase() : '');
  if (!/^\d+$/.test(versionId) || !issueKeys.length || issueKeys.length > 10
    || issueKeys.some((key) => !issueKeyPattern.test(key)) || new Set(issueKeys).size !== issueKeys.length) {
    return { error: 'Review one exact release ID and 1 to 10 distinct Jira tickets to defer.' };
  }
  const rows = issueKeys.map((key) => ({ key, versionId }));
  return runConfirmedBatch(rows,
    (row, current) => current.versions.includes(row.versionId),
    (row, current) => !current.versions.includes(row.versionId),
    async (row) => (await deferIssuesFromRelease({ versionId: row.versionId, issueKeys: [row.key], confirmed: true })).updated.includes(row.key));
}
