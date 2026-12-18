// Small, dependency-free text helpers shared by every Ghost surface (the
// integrated app and the standalone app) so snippets are identical everywhere.

// A finished sentence ("." "!" "?") or an ellipsis character we added ourselves.
const SENTENCE_END = /[.!?…]["')\]]?$/;

// A source-side cut such as "cart..." (Confluence excerpts end this way when
// they run out of room). It is NOT a finished sentence: the word before it may
// be incomplete, so it must be checked before SENTENCE_END.
const SOURCE_CUT = /\.{2,}["')\]]?$/;

// Highlight markers Confluence can leave in search excerpts.
const HIGHLIGHT_MARKERS = /@@@(?:end)?hl@@@/g;

/**
 * Shortens text to at most `max` characters without cutting a word in half.
 * A trailing ellipsis is added whenever text was removed.
 */
export function truncateAtWord(text, max) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const room = Math.max(1, max - 1);
  const cut = clean.slice(0, room);
  // Only back up to the previous space when the cut landed inside a word.
  const landedInWord = /\S/.test(clean[room]) && /\S$/.test(cut);
  const lastSpace = cut.lastIndexOf(' ');
  const base = landedInWord && lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,;:.\-–—]+$/, '')}…`;
}

/**
 * Confluence search excerpts are truncated by Confluence itself, often in the
 * middle of a word ("...the shopping cart t" or "...the shopping car..."). Unless
 * the excerpt already ends like a sentence, drop the possibly-partial last word
 * and mark the cut with a single ellipsis.
 */
export function completeExcerpt(excerpt, max = 220) {
  const clean = String(excerpt ?? '')
    .replace(HIGHLIGHT_MARKERS, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const sourceCut = SOURCE_CUT.test(clean);
  if (!sourceCut && SENTENCE_END.test(clean)) return truncateAtWord(clean, max);
  const body = sourceCut ? clean.replace(/\.{2,}["')\]]?$/, '').trim() : clean;
  const lastSpace = body.lastIndexOf(' ');
  const withoutPartialWord = lastSpace > 0 ? body.slice(0, lastSpace) : body;
  return truncateAtWord(`${withoutPartialWord.replace(/[\s,;:.\-–—]+$/, '')}…`, max);
}

/** "1 late blocker" / "2 late blockers". Keeps "1 blockers" style bugs out. */
export function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}
