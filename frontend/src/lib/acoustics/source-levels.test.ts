import { describe, expect, it } from 'vitest';
import { soundLevelAt1m, sourceLevelsOf } from './source-levels';

describe('sourceLevelsOf', () => {
  const volumes: Record<string, number> = { s1: -18, s2: -18, s3: -6 };
  const volumeOf = (id: string) => volumes[id];

  it('sounds of one source add in energy', () => {
    const levels = sourceLevelsOf({ a: ['s1', 's2'] }, volumeOf, new Set());
    expect(levels.a).toBeCloseTo(soundLevelAt1m(-18) + 10 * Math.log10(2), 6);
  });

  it('muted / not-soloed sounds are dropped; a fully silenced source is null', () => {
    const levels = sourceLevelsOf({ a: ['s1', 's2'], b: ['s3'] }, volumeOf, new Set(['s2', 's3']));
    expect(levels.a).toBeCloseTo(soundLevelAt1m(-18), 6);
    expect(levels.b).toBeNull();
  });

  it('deleted sounds are ignored', () => {
    expect(sourceLevelsOf({ a: ['gone'] }, volumeOf, new Set()).a).toBeNull();
  });
});
