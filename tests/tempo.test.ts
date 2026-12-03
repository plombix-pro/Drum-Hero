import { describe, expect, it } from 'vitest';
import { makeTempoMap } from '../src/song/tempo';

describe('tempo map', () => {
  it('converts ticks to ms at a constant tempo', () => {
    const map = makeTempoMap([{ tick: 0, bpm: 120 }], 960);
    expect(map.tickToMs(960)).toBe(500); // one quarter at 120bpm
    expect(map.tickToMs(1920)).toBe(1000);
  });

  it('honours tempo changes', () => {
    const map = makeTempoMap(
      [
        { tick: 0, bpm: 120 },
        { tick: 1920, bpm: 60 },
      ],
      960,
    );
    expect(map.tickToMs(1920)).toBe(1000); // 2 quarters at 120bpm
    expect(map.tickToMs(2880)).toBe(2000); // +1 quarter at 60bpm
  });

  it('round-trips tick -> ms -> tick', () => {
    const map = makeTempoMap(
      [
        { tick: 0, bpm: 100 },
        { tick: 960, bpm: 140 },
      ],
      960,
    );
    for (const tick of [0, 480, 960, 1440, 3000, 10000]) {
      const ms = map.tickToMs(tick);
      expect(map.msToTick(ms)).toBeCloseTo(tick, 3);
    }
  });
});
