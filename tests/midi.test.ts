import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStandardMidi } from '../src/song/midiFile';
import { MidiSongSource } from '../src/song/MidiSongSource';

function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
}

describe('SMF parser', () => {
  it('reads tempo, tracks, drum flag and notes', () => {
    const parsed = parseStandardMidi(fixture('beat.mid'));
    expect(parsed.division).toBe(480);
    expect(parsed.tempos[0].bpm).toBeCloseTo(120, 1);
    expect(parsed.tracks).toHaveLength(2);

    const drums = parsed.tracks.find((t) => t.isDrum);
    expect(drums).toBeTruthy();
    expect(drums!.name).toBe('Drums');
    expect(drums!.notes.length).toBeGreaterThan(0);

    const bass = parsed.tracks.find((t) => !t.isDrum);
    expect(bass?.name).toBe('Bass');
  });
});

describe('MidiSongSource', () => {
  it('builds drum events with lanes and timing, and marks drums', () => {
    const source = new MidiSongSource(fixture('beat.mid'));

    expect(source.hasNotation).toBe(false);
    expect(source.tracks).toHaveLength(2);
    expect(source.tracks.find((t) => t.isDrum)?.name).toBe('Drums');

    // 8 hi-hats + 2 kicks + 2 snares
    expect(source.drumEvents).toHaveLength(12);

    const lanes = new Set(source.drumEvents.map((e) => e.lane));
    expect(lanes.has(1)).toBe(true); // hi-hat
    expect(lanes.has(4)).toBe(true); // kick
    expect(lanes.has(2)).toBe(true); // snare

    // At 120 BPM an eighth note is 250ms.
    const times = source.drumEvents.map((e) => e.timeMs).sort((a, b) => a - b);
    expect(times[0]).toBe(0);
    expect(times[1]).toBeCloseTo(250, 0);

    expect(source.durationMs).toBeGreaterThan(1000);
  });
});
