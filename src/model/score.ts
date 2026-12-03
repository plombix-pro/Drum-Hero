import { Settings, midi } from '@coderline/alphatab';
import type { model } from '@coderline/alphatab';
import { resolveLaneForNote } from '../practice/lanes';
import { makeTempoMap, type TempoMap, type TempoPoint } from '../song/tempo';
import type { DrumEvent } from '../song/types';

type Score = model.Score;
type Track = model.Track;

/** Percussion tracks = tracks with at least one percussion staff. */
export function detectDrumTracks(score: Score): Track[] {
  return score.tracks.filter((t) => t.staves.some((s) => s.isPercussion));
}

/** True if the track is (at least partly) a drum/percussion track. */
export function isDrumTrack(track: Track): boolean {
  return track.staves.some((s) => s.isPercussion);
}

interface RawNote { tick: number; key: number; velocity: number; channel: number }

/** Collects percussion notes + tempo changes while alphaTab generates the MIDI. */
class DrumCollector extends midi.AlphaSynthMidiFileHandler {
  readonly notes: RawNote[] = [];
  readonly tempos: TempoPoint[] = [];

  constructor() {
    super(new midi.MidiFile());
  }

  override addNote(
    track: number,
    start: number,
    length: number,
    key: number,
    velocity: number,
    channel: number,
  ): void {
    this.notes.push({ tick: start, key, velocity, channel });
    super.addNote(track, start, length, key, velocity, channel);
  }

  override addTempo(tick: number, tempo: number): void {
    this.tempos.push({ tick, bpm: tempo });
    super.addTempo(tick, tempo);
  }
}

export interface DrumTimeline {
  events: DrumEvent[];
  /** Maps the player's tick position to the same song-time used for events. */
  tempo: TempoMap;
}

/**
 * Generate the drum-note timeline (ms) plus the tempo map, using alphaTab's
 * MIDI generator so repeats and tempo changes are handled correctly. The tempo
 * map lets us convert the player's tick clock into the same song-time space.
 */
export function buildDrumTimeline(score: Score): DrumTimeline {
  const collector = new DrumCollector();
  const generator = new midi.MidiFileGenerator(score, new Settings(), collector);
  generator.generate();

  const tempo = makeTempoMap(collector.tempos, 960);
  const events: DrumEvent[] = [];
  for (const n of collector.notes) {
    if (n.channel !== 9) continue;
    const mapped = resolveLaneForNote(n.key);
    if (!mapped) continue;
    events.push({
      timeMs: tempo.tickToMs(n.tick),
      lane: mapped.lane,
      hhType: mapped.hhType,
      velocity: n.velocity,
      hit: false,
      missed: false,
    });
  }
  events.sort((a, b) => a.timeMs - b.timeMs);
  return { events, tempo };
}

/** Convenience: just the drum events. */
export function buildDrumEvents(score: Score): DrumEvent[] {
  return buildDrumTimeline(score).events;
}
