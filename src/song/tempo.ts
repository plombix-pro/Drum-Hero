/** Tempo map helpers shared by the alphaTab and MIDI sources. */

export interface TempoPoint {
  tick: number;
  bpm: number;
}

export interface TempoMap {
  /** Convert a song tick to song-time milliseconds. */
  tickToMs(tick: number): number;
  /** Convert song-time milliseconds to a song tick. */
  msToTick(ms: number): number;
}

export const DEFAULT_BPM = 120;

function normalize(tempos: TempoPoint[]): TempoPoint[] {
  const map = tempos.slice().sort((a, b) => a.tick - b.tick);
  if (map.length === 0 || map[0].tick !== 0) map.unshift({ tick: 0, bpm: DEFAULT_BPM });
  return map;
}

/**
 * Build a bidirectional tempo map.
 * @param tempos tempo changes (tick + bpm); tempo is beats per minute.
 * @param division ticks per quarter note (alphaTab uses 960; SMF header varies).
 */
export function makeTempoMap(tempos: TempoPoint[], division: number): TempoMap {
  const map = normalize(tempos);

  const tickToMs = (tick: number): number => {
    let ms = 0;
    let lastTick = 0;
    let bpm = map[0].bpm;
    for (let i = 1; i < map.length; i++) {
      const seg = map[i];
      if (seg.tick >= tick) break;
      ms += ((seg.tick - lastTick) * 60000) / (bpm * division);
      lastTick = seg.tick;
      bpm = seg.bpm;
    }
    ms += ((tick - lastTick) * 60000) / (bpm * division);
    return ms;
  };

  const msToTick = (ms: number): number => {
    if (ms <= 0) return 0;
    let acc = 0;
    let lastTick = 0;
    let bpm = map[0].bpm;
    for (let i = 1; i < map.length; i++) {
      const seg = map[i];
      const segMs = ((seg.tick - lastTick) * 60000) / (bpm * division);
      if (acc + segMs >= ms) {
        return lastTick + ((ms - acc) * bpm * division) / 60000;
      }
      acc += segMs;
      lastTick = seg.tick;
      bpm = seg.bpm;
    }
    return lastTick + ((ms - acc) * bpm * division) / 60000;
  };

  return { tickToMs, msToTick };
}

/** Convenience wrapper kept for callers that only need tick -> ms. */
export function makeTickToMs(tempos: TempoPoint[], division: number): (tick: number) => number {
  return makeTempoMap(tempos, division).tickToMs;
}
