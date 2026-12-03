import { LANES } from './lanes';
import type { DrumEvent, HHType, SongSource } from '../song/types';

const LOOK_AHEAD_SEC = 2.2;
const HIT_LINE_RATIO = 0.72;
const PERFECT_SEC = 0.065;
const GOOD_SEC = 0.15;
const MISS_SEC = 0.18;

export interface PracticeCallbacks {
  onHud?: (score: number, combo: number, hits: number, total: number) => void;
  onJudgement?: (text: string, color: string) => void;
  /** Pad-remap ("learn") mode: clicks pick a lane instead of scoring. */
  isEditing?: () => boolean;
  onEditPick?: (lane: number) => void;
  editingLane?: () => number | null;
}

export class PracticeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly getSource: () => SongSource | null;
  private readonly cb: PracticeCallbacks;

  private raf = 0;
  private running = false;
  private readonly padFlash = new Array(8).fill(0) as number[];

  score = 0;
  combo = 0;
  hits = 0;

  /** Audio-latency compensation in ms (added to visual time). */
  calibrationMs = 0;

  private missCursor = 0;
  private lastFrame = 0;

  // Note-crossing "blink" cues (fire when a note reaches the hit line).
  private readonly lanePulse = new Array(8).fill(0) as number[];
  private linePulse = 0;
  private flashCursor = 0;
  private prevPosMs = 0;

  constructor(canvas: HTMLCanvasElement, getSource: () => SongSource | null, cb: PracticeCallbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.getSource = getSource;
    this.cb = cb;

    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const laneWidth = rect.width / 8;
      const lane = Math.floor((e.clientX - rect.left) / laneWidth);
      if (lane < 0 || lane >= 8) return;
      if (this.cb.isEditing?.()) this.cb.onEditPick?.(lane);
      else this.registerHit(lane, null, 100);
    });
    window.addEventListener('resize', () => this.resize());
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.resize();
    this.lastFrame = performance.now();
    this.loop();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  reset(): void {
    this.score = 0;
    this.combo = 0;
    this.hits = 0;
    this.missCursor = 0;
    const src = this.getSource();
    src?.resetDrumState();
    this.flashCursor = 0;
    this.linePulse = 0;
    this.lanePulse.fill(0);
    this.prevPosMs = src?.positionMs() ?? 0;
    this.emitHud();
  }

  resize(): void {
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Flash a lane's pad (used to confirm a learned assignment) without scoring. */
  flash(lane: number): void {
    if (lane >= 0 && lane < 8) this.padFlash[lane] = 1;
  }

  registerHit(lane: number, hhType: HHType | null, velocity: number): void {
    this.padFlash[lane] = 1;
    const src = this.getSource();
    if (!src || !src.isPlaying()) return;

    const events = src.drumEvents;
    const pos = (src.positionMs() - this.calibrationMs) / 1000;
    const start = lowerBound(events, (pos - GOOD_SEC) * 1000);

    let best: DrumEvent | null = null;
    let bestDiff = Infinity;
    for (let i = start; i < events.length; i++) {
      const ev = events[i];
      if (ev.timeMs / 1000 > pos + GOOD_SEC) break;
      if (ev.hit || ev.missed || ev.lane !== lane) continue;
      const diff = Math.abs(ev.timeMs / 1000 - pos);
      if (diff <= GOOD_SEC && diff < bestDiff) { bestDiff = diff; best = ev; }
    }

    if (!best) return;
    best.hit = true;
    this.combo += 1;
    this.hits += 1;
    const perfect = bestDiff <= PERFECT_SEC;
    const mult = Math.min(4, 1 + Math.floor(this.combo / 10));
    this.score += (perfect ? 100 : 50) * mult * (0.5 + velocity / 254);
    this.cb.onJudgement?.(perfect ? 'PERFECT' : 'GOOD', perfect ? '#34d399' : '#38bdf8');
    this.emitHud();
    void hhType;
  }

  private loop = (): void => {
    if (!this.running) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    const src = this.getSource();
    if (src && src.isPlaying()) {
      this.pulseOnCrossings(src);
      this.autoMiss(src);
    }
    for (let i = 0; i < 8; i++) {
      this.padFlash[i] = Math.max(0, this.padFlash[i] - dt * 4.5);
      this.lanePulse[i] = Math.max(0, this.lanePulse[i] - dt * 5);
    }
    this.linePulse = Math.max(0, this.linePulse - dt * 5);

    this.draw(src);
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Blink the hit line + target whenever a note reaches it. */
  private pulseOnCrossings(src: SongSource): void {
    const events = src.drumEvents;
    const pos = src.positionMs();
    // Ignore jumps (seek): re-sync the cursor instead of firing everything at once.
    if (pos < this.prevPosMs || pos - this.prevPosMs > 200) {
      this.flashCursor = lowerBound(events, pos);
      this.prevPosMs = pos;
      return;
    }
    while (this.flashCursor < events.length && events[this.flashCursor].timeMs <= pos) {
      const ev = events[this.flashCursor];
      this.lanePulse[ev.lane] = 1;
      this.linePulse = 1;
      this.flashCursor++;
    }
    this.prevPosMs = pos;
  }

  private autoMiss(src: SongSource): void {
    const events = src.drumEvents;
    const pos = src.positionMs() - this.calibrationMs;
    while (this.missCursor < events.length && events[this.missCursor].timeMs < pos - MISS_SEC * 1000) {
      const ev = events[this.missCursor];
      if (!ev.hit && !ev.missed) {
        ev.missed = true;
        this.combo = 0;
        this.cb.onJudgement?.('MISS', '#f43f5e');
        this.emitHud();
      }
      this.missCursor++;
    }
  }

  private emitHud(): void {
    const total = this.getSource()?.drumEvents.length ?? 0;
    this.cb.onHud?.(this.score, this.combo, this.hits, total);
  }

  private draw(src: SongSource | null): void {
    const parentRect = this.canvas.parentElement!.getBoundingClientRect();
    const W = parentRect.width;
    const H = parentRect.height;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    const hitLineY = Math.round(H * HIT_LINE_RATIO);
    const laneW = W / 8;
    const pxPerSec = (hitLineY - 24) / LOOK_AHEAD_SEC;
    const posMs = src ? src.positionMs() : 0;

    // Lanes
    for (let i = 0; i < 8; i++) {
      const x = i * laneW;
      const lane = LANES[i];
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.15)';
      ctx.fillRect(x, 0, laneW, hitLineY);

      if (this.padFlash[i] > 0.01) {
        const grad = ctx.createLinearGradient(0, hitLineY - 140, 0, hitLineY);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(1, lane.glow);
        ctx.globalAlpha = this.padFlash[i] * 0.5;
        ctx.fillStyle = grad;
        ctx.fillRect(x, hitLineY - 140, laneW, 140);
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();

      ctx.fillStyle = 'rgba(18,20,28,0.85)';
      ctx.fillRect(x + 4, 6, laneW - 8, 22);
      ctx.fillStyle = lane.color;
      ctx.font = '700 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lane.name, x + laneW / 2, 20);
    }

    // Notes
    if (src) {
      for (const ev of src.drumEvents) {
        const dt = (ev.timeMs - posMs) / 1000;
        if (dt < -0.18 || dt > LOOK_AHEAD_SEC) continue;
        if (ev.hit && dt < 0) continue;
        this.drawNote(ev, hitLineY - dt * pxPerSec, ev.lane * laneW + laneW / 2, laneW);
      }
    }

    // Hit line + receptacles (pulse brighter when a note touches the line)
    const pulse = this.linePulse;
    if (pulse > 0.02) {
      const aura = ctx.createLinearGradient(0, hitLineY - 34, 0, hitLineY + 34);
      aura.addColorStop(0, 'transparent');
      aura.addColorStop(0.5, `rgba(103, 232, 249, ${0.45 * pulse})`);
      aura.addColorStop(1, 'transparent');
      ctx.fillStyle = aura;
      ctx.fillRect(0, hitLineY - 34, W, 68);
    }

    ctx.save();
    ctx.strokeStyle = pulse > 0.05 ? '#d7f7ff' : '#f8fafc';
    ctx.lineWidth = 2.5 + pulse * 3.5;
    ctx.shadowColor = pulse > 0.05 ? '#67e8f9' : '#38bdf8';
    ctx.shadowBlur = 14 + pulse * 30;
    ctx.beginPath();
    ctx.moveTo(0, hitLineY);
    ctx.lineTo(W, hitLineY);
    ctx.stroke();

    for (let i = 0; i < 8; i++) {
      const cx = i * laneW + laneW / 2;
      const lane = LANES[i];
      const flash = Math.max(this.padFlash[i], this.lanePulse[i]);
      ctx.fillStyle = flash > 0.1 ? lane.color : '#1e2230';
      ctx.strokeStyle = lane.color;
      ctx.lineWidth = 2 + flash * 1.5;
      if (flash > 0.05) {
        ctx.shadowColor = lane.color;
        ctx.shadowBlur = 22 * flash;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.beginPath();
      ctx.arc(cx, hitLineY, 8 + flash * 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    this.drawKit(W, H, hitLineY, laneW);

    // Learn-mode highlight: outline the lane currently being remapped.
    const editLane = this.cb.editingLane?.() ?? null;
    if (this.cb.isEditing?.() && editLane !== null) {
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(editLane * laneW + 2, 2, laneW - 4, H - 4);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LEARN', editLane * laneW + laneW / 2, H - 30);
      ctx.restore();
    }
  }

  private drawNote(ev: DrumEvent, y: number, cx: number, laneW: number): void {
    const ctx = this.ctx;
    const lane = LANES[ev.lane];
    ctx.save();
    ctx.shadowColor = lane.color;
    ctx.shadowBlur = 12;

    if (ev.lane === 1) {
      if (ev.hhType === 'pedal') {
        const w = Math.min(22, laneW * 0.34);
        const h = 11;
        ctx.strokeStyle = '#fbbf24';
        ctx.shadowColor = '#fbbf24';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - w, y - h * 0.5);
        ctx.lineTo(cx, y + h * 0.6);
        ctx.lineTo(cx + w, y - h * 0.5);
        ctx.stroke();
      } else if (ev.hhType === 'open') {
        const r = Math.min(16, laneW * 0.25);
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#cffafe';
        ctx.font = '800 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('O', cx, y + 0.5);
      } else {
        const r = Math.min(14, laneW * 0.22);
        ctx.fillStyle = lane.color;
        ctx.beginPath();
        ctx.arc(cx, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ev.lane === 4) {
      const pw = Math.min(laneW * 0.76, 68);
      const ph = 14;
      ctx.fillStyle = lane.color;
      roundRect(ctx, cx - pw / 2, y - ph / 2, pw, ph, 7);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(cx - pw * 0.25, y - 2, pw * 0.5, 4);
    } else if (ev.lane === 0 || ev.lane === 7) {
      const rx = Math.min(24, laneW * 0.34);
      const ry = 10;
      ctx.fillStyle = lane.color;
      ctx.beginPath();
      ctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(cx, y, rx * 0.35, ry * 0.35, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const pw = Math.min(laneW * 0.68, 56);
      const ph = 16;
      ctx.fillStyle = lane.color;
      roundRect(ctx, cx - pw / 2, y - ph / 2, pw, ph, 8);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawKit(W: number, H: number, topY: number, laneW: number): void {
    const ctx = this.ctx;
    const zoneH = H - topY;
    const centerY = topY + zoneH * 0.54;

    const grad = ctx.createLinearGradient(0, topY, 0, H);
    grad.addColorStop(0, '#131620');
    grad.addColorStop(1, '#090b10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, topY + 2, W, zoneH - 2);

    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(laneW * 0.5, centerY - 12);
    ctx.quadraticCurveTo(W * 0.5, centerY - 36, W - laneW * 0.5, centerY - 12);
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < 8; i++) {
      const cx = i * laneW + laneW / 2;
      const lane = LANES[i];
      const flash = this.padFlash[i];

      ctx.strokeStyle = lane.color;
      ctx.globalAlpha = 0.14 + flash * 0.35;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, topY + 8);
      ctx.lineTo(cx, centerY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      ctx.save();
      if (flash > 0.02) { ctx.shadowColor = lane.color; ctx.shadowBlur = 22 * flash; }

      if (i === 0 || i === 7) {
        const r = Math.min(laneW * 0.38, zoneH * 0.3, 44);
        ctx.fillStyle = flash > 0.1 ? lane.color : '#1e293b';
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, centerY - 6, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, centerY - 6, r * 0.32, 0, Math.PI * 2);
        ctx.stroke();
      } else if (i === 1) {
        const r = Math.min(laneW * 0.34, zoneH * 0.24, 36);
        ctx.fillStyle = flash > 0.1 ? lane.color : '#164e63';
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, centerY - 14, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const pedW = Math.min(24, laneW * 0.32);
        const pedH = Math.min(28, zoneH * 0.22);
        const pedY = centerY - 14 + r + 8;
        ctx.fillStyle = flash > 0.1 ? '#fbbf24' : '#334155';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.5;
        roundRect(ctx, cx - pedW / 2, pedY, pedW, pedH, 4);
        ctx.fill();
        ctx.stroke();
      } else if (i === 2) {
        const r = Math.min(laneW * 0.4, zoneH * 0.32, 46);
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, centerY + 6, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = flash > 0.1 ? lane.color : '#e2e8f0';
        ctx.beginPath();
        ctx.arc(cx, centerY + 6, r * 0.78, 0, Math.PI * 2);
        ctx.fill();
      } else if (i === 4) {
        const padW = Math.min(laneW * 0.46, 44);
        const padH = 18;
        const padY = centerY - 18;
        ctx.fillStyle = flash > 0.1 ? lane.color : '#1e293b';
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 2.5;
        roundRect(ctx, cx - padW / 2, padY, padW, padH, 6);
        ctx.fill();
        ctx.stroke();
        const boardW = Math.min(28, laneW * 0.34);
        const boardH = Math.min(38, zoneH * 0.3);
        ctx.fillStyle = flash > 0.1 ? '#fdba74' : '#475569';
        roundRect(ctx, cx - boardW / 2, padY + padH + 4, boardW, boardH, 5);
        ctx.fill();
      } else {
        const r = Math.min(laneW * 0.35, zoneH * 0.27, 38);
        const tomY = i === 6 ? centerY + 6 : centerY - 8;
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, tomY, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = flash > 0.1 ? lane.color : '#cbd5e1';
        ctx.beginPath();
        ctx.arc(cx, tomY, r * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(ctx, cx - 22, H - 22, 44, 16, 4);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 9px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), cx, H - 11);
    }
  }
}

function lowerBound(events: DrumEvent[], timeMs: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].timeMs < timeMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
