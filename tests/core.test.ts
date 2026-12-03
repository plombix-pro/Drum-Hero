import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as at from '@coderline/alphatab';
import { buildDrumEvents, detectDrumTracks, isDrumTrack } from '../src/model/score';
import {
  clearLaneOverrides,
  LANES,
  mapMidiNoteToLane,
  resolveLaneForNote,
  setLaneOverride,
  setLaneOverrides,
} from '../src/practice/lanes';

describe('score import (alphaTab)', () => {
  it('imports a percussion MusicXML score and detects the drum track', () => {
    const bytes = new Uint8Array(readFileSync(new URL('./fixtures/drums.musicxml', import.meta.url)));
    const score = at.importer.ScoreLoader.loadScoreFromBytes(bytes);

    expect(score.tracks.length).toBe(2);
    const drums = detectDrumTracks(score);
    expect(drums).toHaveLength(1);
    expect(drums[0].name).toContain('Drums');
    expect(isDrumTrack(drums[0])).toBe(true);
    expect(score.tracks.filter(isDrumTrack)).toHaveLength(1);
  });

  it('builds a tempo-aware drum timeline (lanes + ms)', () => {
    const bytes = new Uint8Array(readFileSync(new URL('./fixtures/drums.musicxml', import.meta.url)));
    const score = at.importer.ScoreLoader.loadScoreFromBytes(bytes);
    const events = buildDrumEvents(score);

    // 7 hi-hats + 1 snare + 1 kick from the fixture
    expect(events).toHaveLength(9);
    const lanes = new Set(events.map((e) => e.lane));
    expect(lanes.has(1)).toBe(true);
    expect(lanes.has(2)).toBe(true);
    expect(lanes.has(4)).toBe(true);
    // 120 BPM => eighth note = 250 ms
    expect(events.filter((e) => e.lane === 1).map((e) => e.timeMs)[0]).toBe(0);
    expect(events.filter((e) => e.lane === 1).map((e) => e.timeMs)[1]).toBeCloseTo(250, 0);
    expect(events.every((e) => e.hit === false && e.missed === false)).toBe(true);
  });
});

describe('GM drum -> lane mapping', () => {
  it('maps hi-hat keys to lane 1 with sub-types', () => {
    expect(mapMidiNoteToLane(42)).toEqual({ lane: 1, hhType: 'closed' });
    expect(mapMidiNoteToLane(46)).toEqual({ lane: 1, hhType: 'open' });
    expect(mapMidiNoteToLane(44)).toEqual({ lane: 1, hhType: 'pedal' });
  });

  it('maps the core kit pieces to their lanes', () => {
    expect(mapMidiNoteToLane(49)?.lane).toBe(0); // crash
    expect(mapMidiNoteToLane(38)?.lane).toBe(2); // snare
    expect(mapMidiNoteToLane(48)?.lane).toBe(3); // tom 1
    expect(mapMidiNoteToLane(35)?.lane).toBe(4); // kick
    expect(mapMidiNoteToLane(45)?.lane).toBe(5); // tom 2
    expect(mapMidiNoteToLane(41)?.lane).toBe(6); // tom 3
    expect(mapMidiNoteToLane(51)?.lane).toBe(7); // ride
  });

  it('returns null for unmapped notes and every lane note resolves', () => {
    expect(mapMidiNoteToLane(20)).toBeNull();
    for (const lane of LANES) {
      for (const note of lane.gmNotes) {
        const mapped = mapMidiNoteToLane(note);
        expect(mapped, `note ${note}`).not.toBeNull();
        expect(mapped!.lane).toBe(lane.id);
      }
    }
  });
});

describe('lane remap (MIDI learn)', () => {
  afterEach(() => clearLaneOverrides());

  it('falls back to the default GM mapping', () => {
    expect(resolveLaneForNote(40)?.lane).toBe(2); // snare rim -> snare
    expect(resolveLaneForNote(42)).toEqual({ lane: 1, hhType: 'closed' });
  });

  it('honours a learned note -> lane override', () => {
    setLaneOverride(40, 5);
    expect(resolveLaneForNote(40)).toEqual({ lane: 5, hhType: null });
  });

  it('loads a full override map, normalising string keys', () => {
    setLaneOverrides({ '50': 0, '99': 6 } as unknown as Record<number, number>);
    expect(resolveLaneForNote(50)?.lane).toBe(0);
    expect(resolveLaneForNote(99)?.lane).toBe(6);
  });

  it('ignores out-of-range lane ids', () => {
    setLaneOverride(40, 9);
    expect(resolveLaneForNote(40)?.lane).toBe(2); // unchanged default
  });

  it('resets back to defaults', () => {
    setLaneOverride(40, 5);
    clearLaneOverrides();
    expect(resolveLaneForNote(40)?.lane).toBe(2);
  });
});
