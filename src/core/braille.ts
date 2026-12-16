/**
 * Unified English Braille, Grade 1 (uncontracted) → Unicode braille patterns.
 *
 * Unicode braille cells start at U+2800; dot n sets bit (n - 1).
 */

function cell(...dots: number[]): string {
  let bits = 0;
  for (const d of dots) bits |= 1 << (d - 1);
  return String.fromCodePoint(0x2800 + bits);
}

const LETTERS: Record<string, string> = {
  a: cell(1), b: cell(1, 2), c: cell(1, 4), d: cell(1, 4, 5), e: cell(1, 5),
  f: cell(1, 2, 4), g: cell(1, 2, 4, 5), h: cell(1, 2, 5), i: cell(2, 4), j: cell(2, 4, 5),
  k: cell(1, 3), l: cell(1, 2, 3), m: cell(1, 3, 4), n: cell(1, 3, 4, 5), o: cell(1, 3, 5),
  p: cell(1, 2, 3, 4), q: cell(1, 2, 3, 4, 5), r: cell(1, 2, 3, 5), s: cell(2, 3, 4), t: cell(2, 3, 4, 5),
  u: cell(1, 3, 6), v: cell(1, 2, 3, 6), w: cell(2, 4, 5, 6), x: cell(1, 3, 4, 6), y: cell(1, 3, 4, 5, 6),
  z: cell(1, 3, 5, 6),
};

/** Digits 1–9, 0 reuse letters a–j after the numeric indicator. */
const DIGITS: Record<string, string> = {
  '1': LETTERS.a, '2': LETTERS.b, '3': LETTERS.c, '4': LETTERS.d, '5': LETTERS.e,
  '6': LETTERS.f, '7': LETTERS.g, '8': LETTERS.h, '9': LETTERS.i, '0': LETTERS.j,
};

const PUNCTUATION: Record<string, string> = {
  ',': cell(2),
  ';': cell(2, 3),
  ':': cell(2, 5),
  '.': cell(2, 5, 6),
  '!': cell(2, 3, 5),
  '?': cell(2, 3, 6),
  "'": cell(3),
  '-': cell(3, 6),
  '/': cell(5) + cell(3, 4),
  '(': cell(5) + cell(1, 2, 6),
  ')': cell(5) + cell(3, 4, 5),
  '"': cell(2, 3, 6),
  '&': cell(4) + cell(1, 2, 3, 4, 6),
};

export const NUMERIC_INDICATOR = cell(3, 4, 5, 6);
export const CAPITAL_INDICATOR = cell(6);
export const CAPITAL_WORD_INDICATOR = cell(6) + cell(6);
/** Grade 1 indicator: needed before a–j directly after a number, so they are not read as digits. */
export const GRADE1_INDICATOR = cell(5, 6);
export const SPACE = '⠀';

/**
 * Translate text to Grade 1 braille. Handles letters, capitals (single and
 * whole-word), numbers, common punctuation and spaces. Unknown characters are
 * dropped rather than guessed.
 */
export function toBraille(text: string): string {
  let out = '';
  const words = text.split(/(\s+)/);
  for (const word of words) {
    if (/^\s+$/.test(word)) {
      out += SPACE;
      continue;
    }
    if (word === '') continue;
    const letters = word.replace(/[^A-Za-z]/g, '');
    const allCaps = letters.length >= 2 && letters === letters.toUpperCase();
    if (allCaps) out += CAPITAL_WORD_INDICATOR;

    let inNumber = false;
    for (const ch of word) {
      if (/[0-9]/.test(ch)) {
        if (!inNumber) out += NUMERIC_INDICATOR;
        inNumber = true;
        out += DIGITS[ch];
        continue;
      }
      if (inNumber && (ch === '.' || ch === ',')) {
        // Decimal point / thousands separator stay in numeric mode.
        out += PUNCTUATION[ch];
        continue;
      }
      const wasNumber = inNumber;
      inNumber = false;
      const lower = ch.toLowerCase();
      if (LETTERS[lower]) {
        if (wasNumber && /[a-j]/.test(lower)) out += GRADE1_INDICATOR;
        if (!allCaps && ch !== lower) out += CAPITAL_INDICATOR;
        out += LETTERS[lower];
      } else if (PUNCTUATION[ch]) {
        out += PUNCTUATION[ch];
      }
    }
  }
  return out;
}
