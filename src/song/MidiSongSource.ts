import { resolveLaneForNote } from '../practice/lanes';
import { parseStandardMidi } from './midiFile';
import { makeTickToMs } from './tempo';
import { playDrum, playNote, type SynthCtx } from './synth';
import type { DrumEvent, HHType, SongSource, SongTrack } from './types';

interface PlayEvent {
  timeMs: number;
  kind: 'drum' | 'note';
  trackId: number;
  lane?: number;
  hhType?: HHType | null;
  key?: number;
  velocity: number;
  durationMs?: number;
}

interface TrackMix {
  mute: boolean;
  solo: boolean;
  volume: number;
}

export class MidiSongSource implements SongSource {
  readonly kind = 'midi' as const;
  readonly hasNotation = false;

  readonly tracks: SongTrack[] = [];
  readonly drumEvents: DrumEvent[] = [];
  readonly durationMs: number;

  onPosition?: (currentMs: number, endMs: number) => void;
  onState?: (playing: boolean) => void;
  onEnded?: () => void;

  private readonly playEvents: PlayEvent[] = [];
  private readonly mix = new Map<number, TrackMix>();
  private readonly gains = new Map<number, GainNode>();

  private synth: SynthCtx | null = null;
  private timer: number | undefined;
  private pos = 0;
  private schedIndex = 0;
  private playing = false;
  private speed = 1;
  private lastWall = 0;

  constructor(bytes: Uint8Array) {
    const parsed = parseStandardMidi(bytes);
    const toMs = makeTickToMs(parsed.tempos, parsed.division);

    let endMs = 0;
    parsed.tracks.forEach((pt, i) => {
      const isDrum = pt.isDrum;
      this.tracks.push({ id: i, name: pt.name, isDrum, channel: pt.channel });
      this.mix.set(i, { mute: false, solo: false, volume: 1 });

      for (const n of pt.notes) {
        const startMs = toMs(n.startTick);
        const endNoteMs = toMs(n.startTick + n.lengthTicks);
        endMs = Math.max(endMs, endNoteMs);

        if (n.channel === 9) {
          const mapped = resolveLaneForNote(n.key);
          if (!mapped) continue;
          this.drumEvents.push({
            timeMs: startMs,
            lane: mapped.lane,
            hhType: mapped.hhType,
            velocity: n.velocity,
            hit: false,
            missed: false,
          });
          this.playEvents.push({
            timeMs: startMs,
            kind: 'drum',
            trackId: i,
            lane: mapped.lane,
            hhType: mapped.hhType,
            velocity: n.velocity,
          });
        } else {
          this.playEvents.push({
            timeMs: startMs,
            kind: 'note',
            trackId: i,
            key: n.key,
            velocity: n.velocity,
            durationMs: endNoteMs - startMs,
          });
        }
      }
    });

    this.drumEvents.sort((a, b) => a.timeMs - b.timeMs);
    this.playEvents.sort((a, b) => a.timeMs - b.timeMs);
    this.durationMs = Math.max(endMs + 1500, 1000);
  }

  get drumTrackIds(): number[] { return this.tracks.filter((t) => t.isDrum).map((t) => t.id); }
  get speedRatio(): number { return this.speed; }

  isPlaying(): boolean { return this.playing; }
  positionMs(): number { return this.pos; }

  play(): void {
    this.ensureAudio();
    if (this.pos >= this.durationMs - 5) this.seekMs(0);
    this.playing = true;
    this.lastWall = performance.now();
    this.onState?.(true);
    this.startTimer();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.stopTimer();
    this.onState?.(false);
  }

  stop(): void {
    this.playing = false;
    this.stopTimer();
    this.pos = 0;
    this.schedIndex = 0;
    this.onState?.(false);
    this.onPosition?.(0, this.durationMs);
  }

  seekMs(ms: number): void {
    this.pos = Math.min(Math.max(0, ms), this.durationMs);
    this.schedIndex = this.lowerBound(this.pos);
    this.onPosition?.(this.pos, this.durationMs);
  }

  setSpeed(ratio: number): void {
    this.speed = ratio;
    this.lastWall = performance.now();
  }

  setMute(trackId: number, mute: boolean): void {
    const m = this.mix.get(trackId); if (!m) return;
    m.mute = mute; this.applyGains();
  }
  setSolo(trackId: number, solo: boolean): void {
    const m = this.mix.get(trackId); if (!m) return;
    m.solo = solo; this.applyGains();
  }
  setVolume(trackId: number, volume: number): void {
    const m = this.mix.get(trackId); if (!m) return;
    m.volume = volume; this.applyGains();
  }

  resetDrumState(): void {
    for (const e of this.drumEvents) { e.hit = false; e.missed = false; }
  }

  dispose(): void {
    this.stopTimer();
    if (this.synth) { void this.synth.ctx.close(); this.synth = null; }
  }

  private ensureAudio(): void {
    if (this.synth) {
      if (this.synth.ctx.state === 'suspended') void this.synth.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    this.synth = { ctx, master };
    for (const t of this.tracks) {
      const g = ctx.createGain();
      g.connect(master);
      this.gains.set(t.id, g);
    }
    this.applyGains();
  }

  private applyGains(): void {
    if (!this.synth) return;
    const anySolo = [...this.mix.values()].some((m) => m.solo);
    for (const [id, m] of this.mix) {
      const g = this.gains.get(id);
      if (!g) continue;
      const audible = !m.mute && (!anySolo || m.solo);
      g.gain.setTargetAtTime(audible ? m.volume : 0, this.synth.ctx.currentTime, 0.01);
    }
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = window.setInterval(() => this.tick(), 16);
  }

  private stopTimer(): void {
    if (this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private tick(): void {
    if (!this.playing) return;
    const now = performance.now();
    this.pos += (now - this.lastWall) * this.speed;
    this.lastWall = now;

    while (this.schedIndex < this.playEvents.length && this.playEvents[this.schedIndex].timeMs <= this.pos) {
      this.trigger(this.playEvents[this.schedIndex]);
      this.schedIndex++;
    }

    if (this.pos >= this.durationMs) {
      this.pos = this.durationMs;
      this.playing = false;
      this.stopTimer();
      this.onPosition?.(this.pos, this.durationMs);
      this.onState?.(false);
      this.onEnded?.();
      return;
    }
    this.onPosition?.(this.pos, this.durationMs);
  }

  private trigger(ev: PlayEvent): void {
    if (!this.synth) return;
    const dest = this.gains.get(ev.trackId) ?? this.synth.master;
    if (ev.kind === 'drum') {
      playDrum(this.synth, dest, ev.lane!, ev.hhType ?? null, ev.velocity);
    } else {
      const durSec = (ev.durationMs ?? 200) / 1000;
      playNote(this.synth, dest, ev.key!, durSec, ev.velocity);
    }
  }

  private lowerBound(ms: number): number {
    let lo = 0;
    let hi = this.playEvents.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.playEvents[mid].timeMs < ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}
