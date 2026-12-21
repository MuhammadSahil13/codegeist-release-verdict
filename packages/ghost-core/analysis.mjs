import { completeExcerpt, truncateAtWord } from './text.mjs';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'have',
  'will', 'should', 'must', 'need', 'needs', 'when', 'where', 'what', 'which',
  'about', 'after', 'before', 'been', 'being', 'also', 'more', 'most', 'some',
  'such', 'than', 'then', 'them', 'they', 'their', 'there', 'these', 'those',
  'add', 'update', 'create', 'make', 'fix', 'new', 'use', 'using', 'work',
  'task', 'story', 'ticket', 'issue', 'feature', 'page', 'app', 'user', 'users',
  'confirm', 'verify', 'check', 'ensure', 'review', 'prepare', 'document',
  'validate', 'coordinate', 'implement', 'complete', 'follow', 'steps',
  'details', 'notes', 'status', 'report', 'list', 'only', 'same', 'other',
  'verification', 'operations', 'checklist', 'launch', 'readiness', 'testing', 'test', 'plan', 'regression', 'checks', 'release',
  'one', 'two', 'three', 'new', 'old', 'all', 'any', 'can', 'how',
]);

const RISK_TERMS = [
  'rollback', 'rolled back', 'revert', 'reverted', 'incident', 'postmortem',
  'post-mortem', 'outage', 'double', 'charge', 'charged', 'duplicate',
  'regression', 'hotfix', 'broken', 'failure', 'failed', 'crash', 'crashed',
  'security', 'leak', 'timeout', 'corrupt', 'verdict', 'delay', 'delayed',
  'blocked', 'bug', 'defect', 'sev1', 'sev2', 'p0', 'p1',
];

export function extractAdfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.text === 'string') return node.text;
  return Array.isArray(node.content)
    ? node.content.map(extractAdfText).filter(Boolean).join(' ')
    : '';
}

export function extractKeywords(summary, descriptionText, labels = [], components = []) {
  const raw = [summary, descriptionText, ...labels, ...components]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const tokens = raw.match(/[a-z0-9]+/g) || [];
  const counts = new Map();
  for (const token of tokens) {
    if (token.length < 3 || STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 8)
    .map(([word]) => word);
}

export function deriveSearchTerms(parts) {
  const values = Array.isArray(parts) ? parts : [parts];
  return extractKeywords('', values.filter(Boolean).join(' '));
}

export function analyzeMatch(candidateText, keywords) {
  const text = String(candidateText || '');
  const hasTerm = (value, term) => {
    const tokens = value.toLowerCase().match(/[a-z0-9]+/g) || [];
    const words = term.toLowerCase().match(/[a-z0-9]+/g) || [];
    return words.length > 0 && tokens.some((_, start) =>
      words.every((word, index) => tokens[start + index] === word));
  };
  const matchedKeywords = [...new Set(keywords)].filter((keyword) => hasTerm(text, keyword));
  const matchedRisks = RISK_TERMS.filter((term) => hasTerm(text, term));
  const score = matchedKeywords.length * 2 + matchedRisks.length * 3;
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 12);

  let bestSnippet = sentences[0] || text;
  let bestSentenceScore = -1;
  for (const sentence of sentences) {
    const sentenceScore = matchedRisks.filter((risk) => hasTerm(sentence, risk)).length * 3
      + matchedKeywords.filter((keyword) => hasTerm(sentence, keyword)).length * 2;
    if (sentenceScore > bestSentenceScore) {
      bestSentenceScore = sentenceScore;
      bestSnippet = sentence;
    }
  }
  return {
    matchedKeywords,
    matchedRisks,
    score,
    snippet: truncateAtWord(bestSnippet, 220),
    fullSnippet: bestSnippet,
  };
}

export function evaluateHistoricalEntry(entry, keywords) {
  const text = `${entry.title || ''}. ${entry.text || ''}`.trim();
  const analysis = analyzeMatch(text, keywords);
  if (!analysis.matchedKeywords.length) return null;

  const priorVerdict = entry.source === 'CONFLUENCE' && /release verdict|verdict:/i.test(entry.title || '');
  if (!priorVerdict && !analysis.matchedRisks.length && analysis.matchedKeywords.length < 2) return null;

  const title = String(entry.title || '');
  const incidentTitle = /\b(?:incident|post[- ]?mortem|outage|double charges?|duplicate charges?)\b/i.test(title);
  const routineTitle = /\b(?:verification|checklists?|runbooks?|test plans?|release notes)\b/i.test(title)
    || /\b(?:launch|release|operations)\s+(?:plan|readiness|checklist)\b/i.test(title);
  // Planning and verification pages can mention contingencies without recording a past failure.
  const severity = routineTitle && !incidentTitle && !priorVerdict ? 'LOW'
    : analysis.matchedRisks.length > 0 && analysis.matchedKeywords.length >= 2
      ? 'HIGH'
      : analysis.matchedRisks.length ? 'MEDIUM' : 'LOW';
  return {
    ...entry,
    source: priorVerdict ? 'VERDICT' : entry.source,
    severity,
    score: analysis.score,
    matchedKeywords: analysis.matchedKeywords,
    matchedRisks: analysis.matchedRisks,
    snippet: completeExcerpt(analysis.snippet),
    fullSnippet: analysis.fullSnippet,
  };
}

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

export function isLowRelevanceConfluencePage(title) {
  return /^\s*template\b/i.test(String(title || ''));
}

export function normalizeSearchTerms(value) {
  const inputs = Array.isArray(value) ? value : String(value || '').split(',');
  const unique = new Set();
  for (const input of inputs) {
    const words = String(input).toLowerCase().match(/[a-z0-9]+/g) || [];
    for (const word of words) {
      if (word.length >= 2) unique.add(word);
      if (unique.size === 10) return [...unique];
    }
  }
  return [...unique];
}

export function summarizeRisk(findings, jiraStatus, confluenceStatus) {
  if (confluenceStatus === undefined) {
    confluenceStatus = jiraStatus;
    jiraStatus = 'ok';
  }
  if (findings.some((finding) => finding.severity === 'HIGH')) return 'HIGH';
  if (findings.some((finding) => finding.severity === 'MEDIUM')) return 'MEDIUM';
  if (jiraStatus !== 'ok' || confluenceStatus !== 'ok') return 'UNKNOWN';
  return 'LOW';
}
