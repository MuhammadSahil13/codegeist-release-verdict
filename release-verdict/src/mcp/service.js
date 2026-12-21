import api, { route } from '@forge/api';
import { extractAdfText } from '@codegeist/ghost-core/analysis';
import { saveMitigation, scanGhostHistory } from '../resolvers/ghost';
import { getSavedReleaseVerdict } from '../dashboard/service';
import { listCourtroomVersions, loadCourtroomSnapshot } from '../courtroom/service';
import { rankStoriesByImpact } from '../blast-radius/graph.mjs';
import { blastImpactSummary } from '../dashboard/presentation.mjs';

const isIssueKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(value.trim());
const isProjectKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*$/i.test(value.trim());

export async function checkReleaseReadiness({ projectKey, fixVersion = '', siteUrl = '', timeZone }) {
  const project = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';
  if (!isProjectKey(project)) throw new Error('Provide a valid Jira project key.');
  if (typeof fixVersion !== 'string') throw new Error('fixVersion must be a release name.');
  const versions = await listCourtroomVersions(project);
  const requestedRelease = fixVersion.trim();
  const releaseName = /^all project issues$/i.test(requestedRelease) ? '' : requestedRelease;
  const version = releaseName
    ? versions.find((candidate) => candidate.name.toLowerCase() === releaseName.toLowerCase())
    : null;
  if (releaseName && !version) {
    throw new Error(`Jira release "${releaseName}" was not found in project ${project}.`);
  }

  const snapshot = await loadCourtroomSnapshot({
    projectKey: project,
    versionId: version?.id || '',
    siteUrl,
    timeZone,
  });
  const verdict = await getSavedReleaseVerdict({
    projectKey: project,
    fixVersion: releaseName,
    siteUrl,
  });
  return {
    contract: 'ReleaseReadiness/v1',
    projectKey: project,
    fixVersion: snapshot.cases.fixVersion,
    readiness: snapshot.cases.riskLevel,
    issueCount: snapshot.cases.releaseCount,
    doneCount: snapshot.cases.doneCount,
    activeBlockers: snapshot.blast.findings.activeBlockers,
    blockedItems: snapshot.blast.findings.blockedItems,
    impactSummary: blastImpactSummary(snapshot.blast.findings),
    historicalRisk: snapshot.historicalRisk,
    latestVerdict: verdict,
    generatedAt: snapshot.graph.computedAt,
  };
}

export async function getHistoricalRisks(issueKey, siteUrl = '') {
  const key = typeof issueKey === 'string' ? issueKey.trim().toUpperCase() : '';
  if (!isIssueKey(key)) throw new Error('Provide a valid Jira issue key.');
  const result = await scanGhostHistory(key, siteUrl);
  return {
    contract: 'HistoricalRisk/v1',
    issue: result.issue,
    riskLevel: result.riskLevel,
    headline: result.headline,
    findings: result.findings,
    jiraStatus: result.jiraStatus,
    confluenceStatus: result.confluenceStatus,
    mitigation: result.mitigation,
  };
}

/**
 * MCP Tool (GET): Returns active non-Done stories ranked by our own Butterfly Effect
 * downstream blast radius + lateness + Jira priority, so the IDE can guide the developer
 * on what to focus on first today.
 */
export async function getPrioritySprintStories({ projectKey, fixVersion = '', siteUrl = '', timeZone }) {
  const project = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';
  if (!isProjectKey(project)) throw new Error('Provide a valid Jira project key.');
  const versions = await listCourtroomVersions(project);
  const requestedRelease = String(fixVersion || '').trim();
  const releaseName = /^all project issues$/i.test(requestedRelease) ? '' : requestedRelease;
  const version = releaseName
    ? versions.find((candidate) => candidate.name.toLowerCase() === releaseName.toLowerCase())
    : null;
  if (releaseName && !version) {
    throw new Error(`Jira release "${releaseName}" was not found in project ${project}.`);
  }

  const snapshot = await loadCourtroomSnapshot({
    projectKey: project,
    versionId: version?.id || '',
    siteUrl,
    timeZone,
  });
  const ranked = rankStoriesByImpact(snapshot.blast).slice(0, 10);
  const top = ranked[0] || null;
  const focusPrompt = top
    ? `The highest-priority story for you right now is ${top.key}: "${top.summary}" (${top.downstreamCount ? `blocks ${top.downstreamCount} downstream ${top.downstreamCount === 1 ? 'ticket' : 'tickets'}` : `priority ${top.priority}`}). Which story shall we focus on today?`
    : `No open stories found in ${project}${version ? ` (${version.name})` : ''}.`;

  return {
    contract: 'PrioritySprintStories/v1',
    projectKey: project,
    fixVersion: snapshot.cases.fixVersion,
    recommendedFocus: top,
    focusPrompt,
    stories: ranked,
  };
}

/**
 * MCP Tool (GET): Matches a developer's task description to the most relevant active
 * Jira story in the project (and attaches Ghost historical risk warnings) so the IDE
 * works from the real Jira story rather than guessing from a loose prompt.
 */
export async function matchActiveStory({ projectKey, taskDescription = '', siteUrl = '' }) {
  const project = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';
  if (!isProjectKey(project)) throw new Error('Provide a valid Jira project key.');
  const queryText = String(taskDescription || '').trim();
  if (!queryText) throw new Error('Provide a brief taskDescription to match against active Jira stories.');

  const tokens = [...new Set(
    (queryText.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3),
  )].slice(0, 6);

  const textFilter = tokens.length
    ? ` AND (${tokens.map((t) => `text ~ "${t}"`).join(' OR ')})`
    : '';
  const jql = `project = "${project}" AND statusCategory != Done${textFilter} ORDER BY updated DESC`;

  const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql,
      maxResults: 10,
      fields: ['summary', 'description', 'status', 'priority', 'assignee', 'duedate', 'fixVersions', 'labels'],
    }),
  });
  if (!response.ok) {
    throw new Error(`Jira could not search active stories (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const candidates = (data.issues || []).map((issue) => {
    const f = issue.fields || {};
    const summaryLower = String(f.summary || '').toLowerCase();
    const score = tokens.filter((t) => summaryLower.includes(t)).length;
    return {
      key: issue.key,
      summary: f.summary || issue.key,
      description: extractAdfText(f.description).slice(0, 1000),
      status: f.status?.name || 'Unknown',
      priority: f.priority?.name || 'None',
      assignee: f.assignee?.displayName || 'Unassigned',
      dueDate: f.duedate || null,
      fixVersions: (f.fixVersions || []).map((v) => v.name),
      score,
    };
  }).sort((a, b) => b.score - a.score);

  const bestMatch = candidates[0] || null;
  let ghostSummary = null;
  let higherPriorityStories = [];
  if (bestMatch) {
    const [ghostResult, priorityResult] = await Promise.all([
      scanGhostHistory(bestMatch.key, siteUrl).catch(() => null),
      getPrioritySprintStories({ projectKey: project, siteUrl }).catch(() => null),
    ]);
    if (ghostResult) {
      ghostSummary = {
        riskLevel: ghostResult.riskLevel,
        headline: ghostResult.headline,
        findingsCount: ghostResult.findingsCount,
        findings: (ghostResult.findings || []).slice(0, 3).map((f) => ({
          title: f.title,
          source: f.source,
          severity: f.severity,
          contactName: f.contactName || '',
          url: f.url || '',
        })),
        mitigation: ghostResult.mitigation || null,
      };
    }
    if (priorityResult?.stories?.length) {
      higherPriorityStories = priorityResult.stories
        .filter((s) => s.key !== bestMatch.key && (s.downstreamCount > 0 || s.daysLate > 0))
        .slice(0, 3);
    }
  }

  const topHigher = higherPriorityStories[0];
  const priorityNote = topHigher
    ? ` Note: ${topHigher.key} ("${topHigher.summary}", ${topHigher.downstreamCount ? `blocks ${topHigher.downstreamCount} downstream` : `${topHigher.daysLate}d late`}) has higher release impact — should we focus on ${topHigher.key} first, or start ${bestMatch.key} now?`
    : ' Can I start working on it?';

  const confirmationPrompt = bestMatch
    ? `Matched active story ${bestMatch.key} — "${bestMatch.summary}" (Priority: ${bestMatch.priority}, Status: ${bestMatch.status}).${ghostSummary?.findingsCount ? ` Past Risk Check (${ghostSummary.riskLevel}): ${ghostSummary.headline}` : ''}${priorityNote}`
    : `No active Jira story matched "${queryText}" in ${project}. Would you like to pick from the sprint priority list instead?`;

  return {
    contract: 'MatchedActiveStory/v1',
    projectKey: project,
    bestMatch,
    ghostSummary,
    higherPriorityStories,
    confirmationPrompt,
    otherMatches: candidates.slice(1, 5),
  };
}

/**
 * MCP Tool (UPDATE): Human-confirmed write tool for the IDE coding agent.
 * Transitions a confirmed story to In Progress, posts a progress comment,
 * and/or saves a Ghost mitigation note directly from the IDE.
 */
export async function startOrUpdateStory({
  confirmed,
  issueKey,
  transitionToInProgress = false,
  comment = '',
  mitigationNote = '',
} = {}) {
  if (confirmed !== true) throw new Error('Confirm this exact Jira change before proceeding.');
  const key = typeof issueKey === 'string' ? issueKey.trim().toUpperCase() : '';
  if (!isIssueKey(key)) throw new Error('Provide a valid Jira issue key.');

  const shouldTransition = transitionToInProgress === true;
  const trimmedComment = typeof comment === 'string' ? comment.trim() : '';
  const trimmedMitigation = typeof mitigationNote === 'string' ? mitigationNote.trim() : '';
  if (!shouldTransition && !trimmedComment && !trimmedMitigation) {
    throw new Error('Choose a status change, comment, or mitigation note.');
  }

  const actionsTaken = [];
  try {
    if (shouldTransition) {
      const transRes = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/transitions`, {
        headers: { Accept: 'application/json' },
      });
      if (!transRes.ok) throw new Error(`Could not read available Jira transitions (HTTP ${transRes.status}).`);
      const transData = await transRes.json();
      const target = (transData.transitions || []).find((t) =>
        /^in progress$/i.test(t.to?.name || '') || /^(in progress|start progress|doing)$/i.test(t.name || ''));
      if (!target?.id) throw new Error(`No In Progress transition is available for ${key}.`);

      const postRes = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/transitions`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ transition: { id: target.id } }),
      });
      if (!postRes.ok) throw new Error(`Could not move ${key} to In Progress (HTTP ${postRes.status}).`);
      actionsTaken.push(`Transitioned ${key} to ${target.to?.name || target.name}`);
    }

    if (trimmedComment) {
      const commentRes = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: {
            type: 'doc',
            version: 1,
            content: [{ type: 'paragraph', content: [{ type: 'text', text: trimmedComment.slice(0, 1500) }] }],
          },
        }),
      });
      if (!commentRes.ok) throw new Error(`Could not add a comment to ${key} (HTTP ${commentRes.status}).`);
      actionsTaken.push(`Added comment to ${key}`);
    }

    if (trimmedMitigation) {
      await saveMitigation(key, { acknowledged: true, ignored: false, note: trimmedMitigation });
      actionsTaken.push(`Saved Ghost mitigation note on ${key}`);
    }
  } catch (error) {
    const failure = new Error(error?.message || 'Could not update Jira story.', { cause: error });
    // Jira writes are not transactional. Tell clients exactly what already happened before they retry.
    failure.actionsTaken = actionsTaken;
    throw failure;
  }

  return { contract: 'StoryUpdate/v1', issueKey: key, actionsTaken };
}
