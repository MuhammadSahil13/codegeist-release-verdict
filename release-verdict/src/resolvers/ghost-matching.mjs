import { truncateAtWord } from '../text.mjs';

const RISK_TERMS = [
  'rollback', 'rolled back', 'revert', 'reverted', 'incident', 'postmortem',
  'post-mortem', 'outage', 'double', 'charge', 'charged', 'duplicate',
  'regression', 'hotfix', 'broken', 'failure', 'failed', 'crash', 'crashed',
  'security', 'leak', 'timeout', 'corrupt', 'verdict', 'delay', 'delayed',
  'blocked', 'bug', 'defect', 'sev1', 'sev2', 'p0', 'p1',
];

export function isHistoricalIssueExcluded(issue, {
  currentIssueKey,
  excludedIssueKeys = [],
  fixVersionIds = [],
  fixVersionNames = [],
}) {
  const issueKey = String(issue?.key || '').toUpperCase();
  const excludedKeys = new Set([currentIssueKey, ...excludedIssueKeys]
    .filter(Boolean)
    .map((key) => String(key).toUpperCase()));
  if (excludedKeys.has(issueKey)) return true;

  const excludedIds = new Set(fixVersionIds.map(String));
  const excludedNames = new Set(fixVersionNames.map((name) => String(name).toLowerCase()));
  return (issue?.fields?.fixVersions || []).some((version) =>
    excludedIds.has(String(version.id))
    || excludedNames.has(String(version.name || '').toLowerCase()));
}

export function isGhostOwnedVerdictPage(title) {
  return /^\s*release verdict\s*[-:]|^\s*verdict\s*:/i.test(String(title || ''));
}

// Confluence ships blueprint pages ("Template - Meeting notes") that contain
// generic words but no project history. They are never useful Ghost evidence.
export function isLowRelevanceConfluencePage(title) {
  return /^\s*template\b/i.test(String(title || ''));
}

export function analyzeMatch(candidateText, keywords) {
  const lower = (candidateText || '').toLowerCase();
  const matchedKeywords = keywords.filter((keyword) => lower.includes(keyword));
  const matchedRisks = RISK_TERMS.filter((term) => lower.includes(term));
  const score = matchedKeywords.length * 2 + matchedRisks.length * 3;
  const sentences = (candidateText || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 12);

  let bestSnippet = sentences[0] || (candidateText || '');
  let bestSentenceScore = -1;
  for (const sentence of sentences) {
    const lowerSentence = sentence.toLowerCase();
    const sentenceScore = matchedRisks.filter((risk) => lowerSentence.includes(risk)).length * 3
      + matchedKeywords.filter((keyword) => lowerSentence.includes(keyword)).length * 2;
    if (sentenceScore > bestSentenceScore) {
      bestSentenceScore = sentenceScore;
      bestSnippet = sentence;
    }
  }

  // Cut on a word boundary and mark the cut so snippets never end mid-word.
  bestSnippet = truncateAtWord(bestSnippet, 220);
  return { matchedKeywords, matchedRisks, score, snippet: bestSnippet };
}
