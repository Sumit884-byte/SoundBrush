import { describe, expect, it } from 'vitest';
import { EARCONS, earconNotes } from '../../src/audio/earcons';
import { periodicWaveTables, renderModal, renderPluck, renderStruck, VOICES } from '../../src/audio/instruments';
import { COLORS } from '../../src/core/colors';

const SR = 48000;

/** Estimate pitch by autocorrelation over the first 100 ms. */
function pitch(buf: Float32Array, sr: number, min = 80, max = 2000): number {
  const n = Math.floor(sr * 0.1);
  const seg = buf.subarray(Math.floor(sr * 0.02), Math.floor(sr * 0.02) + n);
  let best = 0;
  let bestLag = 0;
  for (let lag = Math.floor(sr / max); lag <= Math.floor(sr / min); lag++) {
    let c = 0;
    for (let i = 0; i + lag < seg.length; i++) c += seg[i] * seg[i + lag];
    if (c > best) {
      best = c;
      bestLag = lag;
    }
  }
  return sr / bestLag;
}

describe('instrument synthesis', () => {
  it('renders every struck instrument without NaN, normalised, ending in silence', () => {
    for (const inst of ['marimba', 'glockenspiel', 'kalimba', 'steeldrum', 'harp', 'woodblock', 'tom'] as const) {
      const buf = renderStruck(inst, 440, SR);
      expect(buf.length).toBeGreaterThan(SR * 0.1);
      let peak = 0;
      for (const v of buf) {
        expect(Number.isFinite(v)).toBe(true);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak).toBeGreaterThan(0.5);
      expect(peak).toBeLessThanOrEqual(0.91);
      expect(Math.abs(buf[buf.length - 1])).toBeLessThan(1e-3);
    }
  });

  it('marimba and harp sound at the requested pitch', () => {
    expect(pitch(renderModal('marimba', 262, SR), SR)).toBeCloseTo(262, -1);
    expect(pitch(renderPluck(330, SR), SR)).toBeGreaterThan(315);
    expect(pitch(renderPluck(330, SR), SR)).toBeLessThan(345);
  });

  it('builds periodic-wave tables for each colour instrument', () => {
    for (const c of Object.values(COLORS)) {
      const { real, imag } = periodicWaveTables(VOICES[c.instrument]);
      expect(real.length).toBe(imag.length);
      expect(imag[1]).toBe(1); // fundamental
    }
    // Clarinet: odd harmonics dominate even ones.
    const cl = VOICES.clarinet.harmonics;
    expect(cl[2]).toBeGreaterThan(cl[1] * 5);
  });

  it('gives each colour a different instrument', () => {
    const instruments = Object.values(COLORS).map((c) => c.instrument);
    expect(new Set(instruments).size).toBe(instruments.length);
  });
});

describe('earcon grammar', () => {
  const ids = Object.keys(EARCONS) as (keyof typeof EARCONS)[];

  it('rising for on, falling for off', () => {
    const up = earconNotes(EARCONS['explore-on']);
    const down = earconNotes(EARCONS['explore-off']);
    expect(up[1].midi).toBeGreaterThan(up[0].midi);
    expect(down[1].midi).toBeLessThan(down[0].midi);
    expect(earconNotes(EARCONS.redo)[1].midi).toBeGreaterThan(earconNotes(EARCONS.redo)[0].midi);
    expect(earconNotes(EARCONS.undo)[1].midi).toBeLessThan(earconNotes(EARCONS.undo)[0].midi);
  });

  it('keeps every note on the C major pentatonic scale', () => {
    for (const id of ids) for (const n of earconNotes(EARCONS[id])) expect([0, 2, 4, 7, 9]).toContain(n.midi % 12);
  });

  it('every earcon is unique', () => {
    const sigs = ids.map((id) => `${EARCONS[id].instrument}:${earconNotes(EARCONS[id]).map((n) => n.midi).join(',')}`);
    expect(new Set(sigs).size).toBe(sigs.length);
  });

  it('families share an instrument', () => {
    expect(EARCONS.undo.instrument).toBe(EARCONS.redo.instrument);
    expect(EARCONS.save.instrument).toBe(EARCONS.export.instrument);
    expect(EARCONS.ask.instrument).toBe(EARCONS.guess.instrument);
    expect(EARCONS.play.instrument).toBe(EARCONS.delete.instrument);
  });

  it('notes are short (under half a second)', () => {
    for (const id of ids) expect(Math.max(...earconNotes(EARCONS[id]).map((n) => n.at))).toBeLessThan(0.5);
  });
});
