import api, { route } from '@forge/api';
import {
  readIssue as readSharedIssue,
  saveMitigation as saveSharedMitigation,
  scanGhostHistory,
  searchHistoricalRecords as searchSharedHistory,
} from '@codegeist/ghost-core';

export async function readIssue(issueKey) {
  const { issue, keywords } = await readSharedIssue(issueKey, { api, route });
  return { issue, keywords };
}

export async function searchHistoricalRecords(input) {
  return searchSharedHistory(input, { api, route });
}

export async function saveMitigation(issueKey, input = {}) {
  return saveSharedMitigation(issueKey, input, { api, route });
}

export async function scanIssueHistory(issueKey, siteUrl = '') {
  const history = await scanGhostHistory(issueKey, siteUrl, { api, route });
  const top = history.findings[0];
  return {
    ...history,
    actionPrompt: top
      ? 'Confirm the related failure mode is covered by a regression test or documented mitigation.'
      : 'Review the ticket’s tests and release checklist before shipping.',
  };
}
