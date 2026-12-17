import { scanGhostHistory } from '../resolvers/ghost';
import { getSavedReleaseVerdict } from '../dashboard/service';
import { listCourtroomVersions, loadCourtroomSnapshot } from '../courtroom/service';

const isIssueKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i.test(value.trim());
const isProjectKey = (value) => typeof value === 'string'
  && /^[A-Z][A-Z0-9_]*$/i.test(value.trim());

export async function checkReleaseReadiness({ projectKey, fixVersion = '', siteUrl = '', timeZone }) {
  const project = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';
  if (!isProjectKey(project)) throw new Error('Provide a valid Jira project key.');
  if (typeof fixVersion !== 'string') throw new Error('fixVersion must be a release name.');
  const versions = await listCourtroomVersions(project);
  const releaseName = fixVersion.trim();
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
    confluenceStatus: result.confluenceStatus,
    mitigation: result.mitigation,
  };
}
