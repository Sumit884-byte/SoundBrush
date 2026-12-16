import { describe, expect, it } from 'vitest';
import { midiToHz, SCALE, xToPan, yToHz, yToMidi } from '../../src/audio/mapping';

describe('pitch and pan mapping', () => {
  it('scale is C major pentatonic from C3 to C6', () => {
    expect(SCALE[0]).toBe(48);
    expect(SCALE[SCALE.length - 1]).toBe(84);
    expect(SCALE).toHaveLength(16);
    for (const n of SCALE) expect([0, 2, 4, 7, 9]).toContain(n % 12);
  });

  it('bottom is C3, top is C6', () => {
    expect(yToMidi(1000)).toBe(48);
    expect(yToMidi(0)).toBe(84);
    expect(yToHz(1000)).toBeCloseTo(130.81, 1);
    expect(yToHz(0)).toBeCloseTo(1046.5, 0);
  });

  it('pitch rises monotonically as y decreases', () => {
    let prev = -Infinity;
    for (let y = 1000; y >= 0; y -= 10) {
      const m = yToMidi(y);
      expect(m).toBeGreaterThanOrEqual(prev);
      prev = m;
    }
  });

  it('clamps out-of-range input', () => {
    expect(yToMidi(-50)).toBe(84);
    expect(yToMidi(5000)).toBe(48);
    expect(xToPan(-10)).toBe(-1);
    expect(xToPan(2000)).toBe(1);
  });

  it('pan goes left to right', () => {
    expect(xToPan(0)).toBe(-1);
    expect(xToPan(500)).toBe(0);
    expect(xToPan(1000)).toBe(1);
  });

  it('A4 is 440 Hz', () => {
    expect(midiToHz(69)).toBe(440);
  });
});
