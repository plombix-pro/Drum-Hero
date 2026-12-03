import { AlphaTabApi, PlayerMode, ScrollMode, Settings, synth, model } from '@coderline/alphatab';
import { buildDrumTimeline, detectDrumTracks } from './model/score';
import { interpolatePosition } from './song/position';
import type { TempoMap } from './song/tempo';
import type { DrumEvent, SongSource, SongTrack } from './song/types';

type Score = model.Score;
type Track = model.Track;

export interface VdrumFile {
  name: string;
  path: string;
  data: Uint8Array;
}

export interface AppEvents {
  onScoreLoaded?: (score: Score) => void;
  onError?: (message: string) => void;
}

function assetUrl(relative: string): string {
  return new URL(relative, document.baseURI).href;
}

/**
 * Guitar Pro / MusicXML source. Implements {@link SongSource} and owns the
 * alphaTab renderer + synthesizer.
 */
export class AppController implements SongSource {
  readonly kind = 'alphatab' as const;
  readonly hasNotation = true;

  readonly api: AlphaTabApi;

  tracks: SongTrack[] = [];
  drumEvents: DrumEvent[] = [];

  onPosition?: (currentMs: number, endMs: number) => void;
  onState?: (playing: boolean) => void;
  onEnded?: () => void;

  private readonly events: AppEvents;
  private _score: Score | null = null;
  private _alphaTracks: Track[] = [];
  private _playing = false;
  private _endMs = 0;
  private _speed = 1;
  private _reportedMs = 0;
  private _reportedAt = 0;
  private _tempo: TempoMap | null = null;

  constructor(host: HTMLElement, events: AppEvents = {}) {
    this.events = events;

    const settings = new Settings();
    settings.core.fontDirectory = assetUrl('font/');
    settings.display.scale = 1.05;
    settings.player.playerMode = PlayerMode.EnabledSynthesizer;
    settings.player.soundFont = assetUrl('soundfont/sonivox.sf2');
    settings.player.enableCursor = true;
    settings.player.enableUserInteraction = true;
    settings.player.scrollMode = ScrollMode.Continuous;

    this.api = new AlphaTabApi(host, settings);
    this.applyPalette(document.documentElement.dataset.theme !== 'light');

    this.api.scoreLoaded.on((score) => {
      this._score = score;
      this._alphaTracks = score.tracks;
      this.tracks = score.tracks.map((t, i) => ({
        id: i,
        name: t.name,
        isDrum: detectDrumTracks(score).includes(t),
        channel: t.playbackInfo?.primaryChannel ?? i,
      }));
      const timeline = buildDrumTimeline(score);
      this.drumEvents = timeline.events;
      this._tempo = timeline.tempo;
      this._endMs = Math.max(this.api.endTime || 0, lastTime(this.drumEvents) + 2000);
      this._reportedMs = 0;
      this._reportedAt = performance.now();
      this.events.onScoreLoaded?.(score);
    });

    this.api.playerStateChanged.on((args) => {
      this._playing = !args.stopped && args.state === synth.PlayerState.Playing;
      // Re-anchor interpolation whenever playback (re)starts.
      if (this._playing) this._reportedAt = performance.now();
      this.onState?.(this._playing);
    });

    this.api.playerPositionChanged.on((args) => {
      // NOTE: alphaTab's `currentTime` is wall-clock and is NOT scaled by
      // playbackSpeed (verified), so it desyncs when slowed. The tick clock IS
      // scaled. Convert ticks -> song-ms with the same tempo map used for the
      // drum events so audio and highway share one timeline.
      if (this._tempo) {
        this._reportedMs = this._tempo.tickToMs(args.currentTick);
        if (args.endTick > 0) this._endMs = this._tempo.tickToMs(args.endTick);
      } else {
        this._reportedMs = args.currentTime;
        if (args.endTime > 0) this._endMs = args.endTime;
      }
      this._reportedAt = performance.now();
      this.onPosition?.(this._reportedMs, this._endMs);
    });

    this.api.playerFinished.on(() => {
      this._playing = false;
      this.onEnded?.();
    });

    this.api.error.on((err) => {
      this.events.onError?.(err?.message ? String(err.message) : String(err));
    });
  }

  /** Repaint the notation for the given theme (dark ink on light, or inverse). */
  setTheme(dark: boolean): void {
    this.applyPalette(dark);
    // Per alphaTab docs: after mutating settings, updateSettings() then render().
    this.api.updateSettings();
    if (this._score) this.api.render();
  }

  private applyPalette(dark: boolean): void {
    const r = this.api.settings.display.resources;
    if (dark) {
      r.mainGlyphColor = new model.Color(235, 240, 248);
      r.secondaryGlyphColor = new model.Color(168, 180, 198);
      r.staffLineColor = new model.Color(88, 97, 112);
      r.barSeparatorColor = new model.Color(148, 160, 178);
      r.barNumberColor = new model.Color(96, 165, 250);
      r.scoreInfoColor = new model.Color(214, 223, 238);
    } else {
      r.mainGlyphColor = new model.Color(15, 23, 42);
      r.secondaryGlyphColor = new model.Color(71, 85, 105);
      r.staffLineColor = new model.Color(148, 163, 184);
      r.barSeparatorColor = new model.Color(100, 116, 139);
      r.barNumberColor = new model.Color(37, 99, 235);
      r.scoreInfoColor = new model.Color(51, 65, 85);
    }
  }

  get score(): Score | null { return this._score; }
  get drumTrackIds(): number[] { return this.tracks.filter((t) => t.isDrum).map((t) => t.id); }
  get durationMs(): number { return this._endMs; }
  get speed(): number { return this._speed; }

  load(file: VdrumFile): void {
    try {
      this.api.load(file.data);
    } catch (err) {
      this.events.onError?.(`Could not read "${file.name}". Is it a valid Guitar Pro / MusicXML file?`);
      console.error(err);
    }
  }

  isPlaying(): boolean { return this._playing; }

  /** Smooth, speed-aware song position (anchored to the audio clock). */
  positionMs(): number {
    return interpolatePosition(
      this._reportedMs,
      this._reportedAt,
      performance.now(),
      this._speed,
      this._playing,
      this._endMs,
    );
  }

  play(): void {
    this._reportedAt = performance.now();
    this.api.play();
  }

  pause(): void {
    // Freeze the interpolated clock at the current estimate before pausing.
    this._reportedMs = this.positionMs();
    this._reportedAt = performance.now();
    this.api.pause();
  }

  stop(): void {
    this.api.stop();
    this._reportedMs = 0;
    this._reportedAt = performance.now();
  }

  seekMs(ms: number): void {
    const target = Math.max(0, this._endMs > 0 ? Math.min(ms, this._endMs) : ms);
    this._reportedMs = target;
    this._reportedAt = performance.now();
    // Seek by tick (speed-independent) so it is correct at any playback speed.
    if (this._tempo) this.api.tickPosition = this._tempo.msToTick(target);
    else this.api.timePosition = target;
  }

  setSpeed(ratio: number): void {
    this._speed = ratio;
    this.api.playbackSpeed = ratio;
  }

  setMute(trackId: number, mute: boolean): void {
    const t = this._alphaTracks[trackId];
    if (t) this.api.changeTrackMute([t], mute);
  }

  setSolo(trackId: number, solo: boolean): void {
    const t = this._alphaTracks[trackId];
    if (t) this.api.changeTrackSolo([t], solo);
  }

  setVolume(trackId: number, volume: number): void {
    const t = this._alphaTracks[trackId];
    if (t) this.api.changeTrackVolume([t], volume);
  }

  resetDrumState(): void {
    for (const e of this.drumEvents) { e.hit = false; e.missed = false; }
  }

  dispose(): void {
    this.api.destroy();
  }
}

function lastTime(events: DrumEvent[]): number {
  return events.length ? events[events.length - 1].timeMs : 0;
}
