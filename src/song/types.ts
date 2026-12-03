/** Shared types for anything that can feed the highway / mixer / scorer. */

export type HHType = 'closed' | 'open' | 'pedal';

export interface DrumEvent {
  /** Absolute time within the song, in milliseconds. */
  timeMs: number;
  lane: number;
  hhType: HHType | null;
  velocity: number;
  hit: boolean;
  missed: boolean;
}

export interface SongTrack {
  id: number;
  name: string;
  isDrum: boolean;
  channel: number;
}

export interface SongSource {
  readonly kind: 'alphatab' | 'midi';
  readonly tracks: SongTrack[];
  /** Drum notes to chart, sorted by timeMs. Mutated by scoring (hit/missed). */
  readonly drumEvents: DrumEvent[];
  readonly durationMs: number;
  /** Whether a notation/score view is available (false for raw MIDI). */
  readonly hasNotation: boolean;

  isPlaying(): boolean;
  positionMs(): number;
  play(): void;
  pause(): void;
  stop(): void;
  seekMs(ms: number): void;
  setSpeed(ratio: number): void;

  setMute(trackId: number, mute: boolean): void;
  setSolo(trackId: number, solo: boolean): void;
  setVolume(trackId: number, volume: number): void;

  resetDrumState(): void;

  onPosition?: (currentMs: number, endMs: number) => void;
  onState?: (playing: boolean) => void;
  onEnded?: () => void;

  dispose(): void;
}
