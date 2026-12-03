/**
 * Pure helpers behind the teleprompter: script parsing, token normalisation and
 * "where am I in the script?" matching against live speech.
 *
 * Everything here is deterministic and dependency free so it can be unit tested
 * without a browser or model weights.
 */

export interface ScriptLine {
  index: number;
  text: string;
  words: string[];
}

const MAX_LINES = 500;

/** How many lines ahead of the last known position we are willing to search. */
const SEARCH_AHEAD = 40;

/** Sentence terminators for Latin and CJK scripts. */
const SENTENCE_BREAK = /(?<=[.!?…。！？])\s+/;

/**
 * Split a pasted script into prompt-sized lines: hard line breaks first, then
 * sentence terminators. Empty lines are dropped and the result is capped so a
 * runaway paste cannot stall rendering.
 */
export function parseScript(text: string): ScriptLine[] {
  const lines: ScriptLine[] = [];

  for (const block of text.split(/\r?\n/)) {
    for (const sentence of block.split(SENTENCE_BREAK)) {
      const trimmed = sentence.trim();
      if (trimmed.length === 0) continue;

      lines.push({
        index: lines.length,
        text: trimmed,
        words: normalizeTokens(trimmed),
      });

      if (lines.length >= MAX_LINES) return lines;
    }
  }

  return lines;
}

/** Lowercase, strip punctuation/diacritics and split into word tokens. */
export function normalizeTokens(text: string): string[] {
  const folded = text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

  if (folded.length === 0) return [];
  return folded.split(" ").filter((token) => token.length > 0);
}

/** Levenshtein distance between two tokens. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array<number>(b.length + 1).fill(0);
    current[0] = i;

    for (let j = 1; j <= b.length; j += 1) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }

    previous = current;
  }

  return previous[b.length];
}

/** Tokens are equal, or within one edit when both are long enough to be a typo. */
function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  return editDistance(a, b) <= 1;
}

/**
 * Score how likely `line` is the line currently being read, in the range 0..1.
 * Combines vocabulary overlap with an in-order match over the most recent part
 * of the spoken text.
 */
export function matchScore(line: ScriptLine, spokenTokens: string[]): number {
  if (line.words.length === 0 || spokenTokens.length === 0) return 0;

  const spoken = new Set(spokenTokens);
  let hits = 0;

  for (const word of line.words) {
    if (spoken.has(word)) {
      hits += 1;
      continue;
    }
    if (word.length >= 4 && spokenTokens.some((token) => tokensMatch(word, token))) {
      hits += 1;
    }
  }

  const overlap = hits / line.words.length;

  const window = spokenTokens.slice(-Math.max(line.words.length * 2, 16));
  let cursor = 0;
  let ordered = 0;

  for (const word of line.words) {
    while (cursor < window.length) {
      const token = window[cursor];
      cursor += 1;
      if (tokensMatch(word, token)) {
        ordered += 1;
        break;
      }
    }
  }

  const progression = ordered / line.words.length;

  return Math.min(1, overlap * 0.6 + progression * 0.4);
}

function clampIndex(index: number, length: number): number {
  if (length <= 0 || !Number.isFinite(index)) return 0;
  return Math.min(length - 1, Math.max(0, Math.round(index)));
}

/**
 * Pick the script line that best matches the live transcript.
 *
 * The search starts two lines back so a small correction does not lose the
 * position; when nothing matches at all the previous index is kept.
 */
export function findCurrentLine(
  lines: ScriptLine[],
  spokenText: string,
  previousIndex: number,
): number {
  if (lines.length === 0) return 0;

  const tokens = normalizeTokens(spokenText);
  const fallback = clampIndex(previousIndex, lines.length);
  if (tokens.length === 0) return fallback;

  const start = Math.max(0, previousIndex - 2);
  const end = Math.min(lines.length, start + SEARCH_AHEAD);

  let bestIndex = fallback;
  let bestScore = 0;

  for (let index = start; index < end; index += 1) {
    const score = matchScore(lines[index], tokens);
    const closer = Math.abs(index - previousIndex) < Math.abs(bestIndex - previousIndex);

    if (score > bestScore || (score === bestScore && score > 0 && closer)) {
      bestScore = score;
      bestIndex = index;
    }
  }

  return bestScore > 0 ? bestIndex : fallback;
}
