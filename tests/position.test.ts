import { describe, expect, it } from 'vitest';
import { interpolatePosition } from '../src/song/position';

describe('interpolatePosition', () => {
  it('returns the reported position when paused', () => {
    expect(interpolatePosition(1000, 0, 5000, 0.5, false, 10000)).toBe(1000);
  });

  it('advances at full speed', () => {
    expect(interpolatePosition(1000, 0, 100, 1, true, 10000)).toBe(1100);
  });

  it('advances at half speed when slowed down', () => {
    expect(interpolatePosition(1000, 0, 100, 0.5, true, 10000)).toBe(1050);
  });

  it('advances at quarter speed', () => {
    expect(interpolatePosition(1000, 0, 200, 0.25, true, 10000)).toBe(1050);
  });

  it('clamps to the end and never goes negative', () => {
    expect(interpolatePosition(9990, 0, 1000, 1, true, 10000)).toBe(10000);
    expect(interpolatePosition(0, 0, 100, 1, true, 0)).toBe(100);
  });
});
