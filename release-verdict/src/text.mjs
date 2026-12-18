// Small, dependency-free text helpers shared by the backend and the UI Kit frontends.

/**
 * Returns "1 late blocker" / "2 late blockers". Pass an explicit plural for
 * irregular words. Keeping this in one place stops "1 blockers" style bugs.
 */
export function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

const SENTENCE_END = /[.!?…]["')\]]?$/;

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
 * middle of a word ("...the shopping cart t"). Unless the excerpt already ends
 * like a sentence, drop the possibly-partial last word and mark the cut.
 */
export function completeExcerpt(excerpt, max = 220) {
  const clean = String(excerpt ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (SENTENCE_END.test(clean)) return truncateAtWord(clean, max);
  const lastSpace = clean.lastIndexOf(' ');
  const withoutPartialWord = lastSpace > 0 ? clean.slice(0, lastSpace) : clean;
  return truncateAtWord(`${withoutPartialWord.replace(/[\s,;:.\-–—]+$/, '')}…`, max);
}
