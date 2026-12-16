import { describe, expect, it } from 'vitest';
import { CAPITAL_INDICATOR, NUMERIC_INDICATOR, toBraille } from '../../src/core/braille';

describe('Grade 1 braille', () => {
  it('maps letters', () => {
    expect(toBraille('abc')).toBe('⠁⠃⠉');
    expect(toBraille('sun')).toBe('⠎⠥⠝');
    expect(toBraille('xyz')).toBe('⠭⠽⠵');
    expect(toBraille('w')).toBe('⠺');
  });

  it('marks capitals and capital words', () => {
    expect(toBraille('Sun')).toBe(CAPITAL_INDICATOR + '⠎⠥⠝');
    expect(toBraille('SUN')).toBe(CAPITAL_INDICATOR + CAPITAL_INDICATOR + '⠎⠥⠝');
  });

  it('handles numbers with the numeric indicator', () => {
    expect(toBraille('12')).toBe(NUMERIC_INDICATOR + '⠁⠃');
    expect(toBraille('3 cats')).toBe(NUMERIC_INDICATOR + '⠉⠀⠉⠁⠞⠎');
    expect(toBraille('0')).toBe(NUMERIC_INDICATOR + '⠚');
  });

  it('inserts grade 1 indicator for a-j after digits', () => {
    expect(toBraille('2b')).toBe(NUMERIC_INDICATOR + '⠃⠰⠃');
    expect(toBraille('2x')).toBe(NUMERIC_INDICATOR + '⠃⠭');
  });

  it('handles spaces and punctuation', () => {
    expect(toBraille('hi, you!')).toBe('⠓⠊⠂⠀⠽⠕⠥⠖');
    expect(toBraille('tree-top.')).toBe('⠞⠗⠑⠑⠤⠞⠕⠏⠲');
  });

  it('drops unknown characters', () => {
    expect(toBraille('a☃b')).toBe('⠁⠃');
  });
});
