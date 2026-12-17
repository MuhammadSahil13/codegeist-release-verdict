const ignoredWords = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'have',
  'will', 'should', 'must', 'need', 'when', 'where', 'what', 'which', 'about',
  'after', 'before', 'been', 'also', 'more', 'some', 'such', 'than', 'then',
  'them', 'they', 'their', 'there', 'these', 'those', 'during', 'add', 'update',
  'create', 'make', 'fix', 'new', 'use', 'using', 'work', 'task', 'story',
  'ticket', 'issue', 'feature', 'page', 'app', 'user', 'users',
]);

const riskMarkers = [
  'rollback', 'rolled back', 'revert', 'reverted', 'incident', 'postmortem',
  'post-mortem', 'outage', 'duplicate', 'double charge', 'regression', 'hotfix',
  'failure', 'failed', 'crash', 'security', 'leak', 'timeout', 'corrupt',
  'verdict', 'delayed', 'blocked', 'defect', 'sev1', 'sev2', 'p0', 'p1',
];

export function extractDocumentText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.text === 'string') return value.text;
  return Array.isArray(value.content)
    ? value.content.map(extractDocumentText).filter(Boolean).join(' ')
    : '';
}

export function deriveSearchTerms(parts) {
  const frequency = new Map();
  const words = parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .match(/[a-z0-9]+/g) || [];
  for (const word of words) {
    if (word.length < 3 || /^\d+$/.test(word) || ignoredWords.has(word)) continue;
    frequency.set(word, (frequency.get(word) || 0) + 1);
  }
  return [...frequency.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 8)
    .map(([word]) => word);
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

function chooseSnippet(text, keywords, matchedRisks) {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter(Boolean);
  const best = sentences
    .map((sentence) => {
      const lower = sentence.toLowerCase();
      const score = keywords.filter((word) => lower.includes(word)).length * 2
        + matchedRisks.filter((word) => lower.includes(word)).length * 3;
      return { sentence, score };
    })
    .sort((left, right) => right.score - left.score)[0]?.sentence || text;
  return best.length > 220 ? `${best.slice(0, 217)}...` : best;
}

export function evaluateHistoricalEntry(entry, keywords) {
  const text = `${entry.title || ''}. ${entry.text || ''}`.trim();
  const lower = text.toLowerCase();
  const matchedKeywords = keywords.filter((word) => lower.includes(word));
  if (!matchedKeywords.length) return null;

  const matchedRisks = riskMarkers.filter((marker) => lower.includes(marker));
  const priorVerdict = entry.source === 'CONFLUENCE' && /release verdict|verdict:/i.test(entry.title || '');
  if (!priorVerdict && !matchedRisks.length && matchedKeywords.length < 2) return null;

  const score = matchedKeywords.length * 2 + matchedRisks.length * 3 + (priorVerdict ? 8 : 0);
  const severity = priorVerdict || matchedRisks.length >= 2
    || (matchedRisks.length > 0 && matchedKeywords.length >= 2)
    ? 'HIGH'
    : matchedRisks.length ? 'MEDIUM' : 'LOW';

  return {
    ...entry,
    source: priorVerdict ? 'VERDICT' : entry.source,
    severity,
    score,
    matchedKeywords,
    matchedRisks,
    snippet: chooseSnippet(text, matchedKeywords, matchedRisks),
  };
}

export function summarizeRisk(findings, confluenceStatus) {
  if (findings.some((finding) => finding.severity === 'HIGH')) return 'HIGH';
  if (findings.some((finding) => finding.severity === 'MEDIUM')) return 'MEDIUM';
  if (confluenceStatus !== 'ok') return 'UNKNOWN';
  return 'LOW';
}
