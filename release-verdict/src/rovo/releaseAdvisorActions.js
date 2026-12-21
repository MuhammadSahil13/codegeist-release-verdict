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
  const fixVersion = String(input.fixVersion || '').trim();
  if (!isProjectKey(projectKey)) {
    return { error: 'Provide a valid Jira project key (for example, APP).' };
  }

  try {
    const versions = await listCourtroomVersions(projectKey);
    const matchedVersion = fixVersion
      ? versions.find((v) => v.name.toLowerCase() === fixVersion.toLowerCase())
      : versions.find((v) => !v.released) || null;

    if (fixVersion && !matchedVersion) {
      return { error: `Release "${fixVersion}" was not found in project ${projectKey}.` };
    }

    const snapshot = await loadCourtroomSnapshot({
      projectKey,
      versionId: matchedVersion?.id || '',
    });
    const plan = snapshot.cases.actionPlan;
    return {
      projectKey,
      versionId: matchedVersion?.id || '',
      fixVersion: snapshot.cases.fixVersion,
      riskLevel: snapshot.cases.riskLevel,
      doneCount: snapshot.cases.doneCount,
      releaseCount: snapshot.cases.releaseCount,
      oneLineRecommendation: plan.oneLineRecommendation,
      rootCauseBlockers: plan.rootCauseBlockers,
      focusQueue: plan.focusQueue,
      cutAndShipSuggestion: plan.cutAndShipSuggestion,
      deferKeys: plan.deferKeys,
      compressionPlan: plan.compressionPlan ? {
        ...plan.compressionPlan,
        proposedUpdates: plan.compressionPlan.proposedUpdates
          .filter((item) => item.currentDueDate !== item.proposedDueDate)
          .map((item) => ({ ...item, expectedDueDate: item.currentDueDate })),
      } : null,
    };
  } catch (error) {
    return { error: error?.message || 'Could not analyze release rescue options.' };
  }
}

/**
 * Rovo Action (UPDATE): Human-confirmed schedule compression.
 * Updates Jira due dates ONLY after the user approves the proposed plan.
 */
export async function applyScheduleCompressionAction(payload = {}) {
  const input = payload?.payload || payload || {};
  if (input.confirmed !== true) return { error: 'Confirm this exact Jira change before proceeding.' };
  let updates;
  try {
    updates = JSON.parse(String(input.updates || ''));
  } catch {
    return { error: 'Provide the exact confirmed due date changes as a list.' };
  }
  if (!Array.isArray(updates) || !updates.length || updates.some((item) =>
    !item || !Object.hasOwn(item, 'expectedDueDate')
      || (item.expectedDueDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(item.expectedDueDate)))) {
    return { error: 'Each proposed date needs the reviewed current due date (or null for no due date).' };
  }

  try {
    return await applyScheduleCompression({ updates, confirmed: true });
  } catch (error) {
    return { error: error?.message || 'Could not update Jira due dates.' };
  }
}

/**
 * Rovo Action (UPDATE): Human-confirmed Cut & Ship action.
 * Removes confirmed late/blocked issues from a Jira fixVersion so the rest can ship.
 */
export async function deferBlockedIssuesAction(payload = {}) {
  const input = payload?.payload || payload || {};
  if (input.confirmed !== true) return { error: 'Confirm this exact Jira change before proceeding.' };
  const versionId = String(input.versionId || '').trim();
  const keysRaw = input.issueKeys || '';
  const issueKeys = Array.isArray(keysRaw)
    ? keysRaw
    : String(keysRaw).split(',').map((k) => k.trim()).filter(Boolean);

  try {
    return await deferIssuesFromRelease({ versionId, issueKeys, confirmed: true });
  } catch (error) {
    return { error: error?.message || 'Could not remove issues from the release.' };
  }
}
