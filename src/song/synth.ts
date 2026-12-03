/** Tiny WebAudio synth used by the MIDI source (drums + melodic backing). */

export interface SynthCtx {
  ctx: AudioContext;
  master: GainNode;
}

function noiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
  const size = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function noiseBurst(
  s: SynthCtx,
  dest: AudioNode,
  now: number,
  duration: number,
  freq: number,
  type: BiquadFilterType,
  volume: number,
): void {
  const src = s.ctx.createBufferSource();
  src.buffer = noiseBuffer(s.ctx, duration);
  const filter = s.ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  const gain = s.ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  src.connect(filter).connect(gain).connect(dest);
  src.start(now);
}

/** Synthesize one drum hit for the given highway lane. */
export function playDrum(
  s: SynthCtx,
  dest: AudioNode,
  lane: number,
  hhType: 'closed' | 'open' | 'pedal' | null,
  velocity: number,
): void {
  const now = s.ctx.currentTime;
  const vol = Math.max(0.05, velocity / 127);

  if (lane === 4) {
    const osc = s.ctx.createOscillator();
    const gain = s.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    gain.gain.setValueAtTime(vol * 1.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.33);
  } else if (lane === 2) {
    const osc = s.ctx.createOscillator();
    const gain = s.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.1);
    gain.gain.setValueAtTime(vol * 0.7, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.17);
    noiseBurst(s, dest, now, 0.18, 1200, 'highpass', vol * 0.6);
  } else if (lane === 3 || lane === 5 || lane === 6) {
    const pitch = lane === 3 ? 175 : lane === 5 ? 135 : 98;
    const osc = s.ctx.createOscillator();
    const gain = s.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.52, now + 0.24);
    gain.gain.setValueAtTime(vol * 0.85, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.29);
  } else if (lane === 1) {
    if (hhType === 'open') noiseBurst(s, dest, now, 0.38, 6500, 'highpass', vol * 0.4);
    else if (hhType === 'pedal') noiseBurst(s, dest, now, 0.05, 5000, 'bandpass', vol * 0.4);
    else noiseBurst(s, dest, now, 0.06, 7500, 'highpass', vol * 0.35);
  } else if (lane === 0 || lane === 7) {
    const dur = lane === 0 ? 0.75 : 0.45;
    noiseBurst(s, dest, now, dur, lane === 0 ? 4800 : 6200, 'highpass', vol * 0.4);
  }
}

/** Synthesize a melodic backing note. */
export function playNote(
  s: SynthCtx,
  dest: AudioNode,
  midiKey: number,
  durationSec: number,
  velocity: number,
): void {
  const now = s.ctx.currentTime;
  const freq = 440 * Math.pow(2, (midiKey - 69) / 12);
  const isBass = midiKey < 52;
  const dur = Math.min(Math.max(durationSec, 0.05), 1.2);

  const osc = s.ctx.createOscillator();
  const filter = s.ctx.createBiquadFilter();
  const gain = s.ctx.createGain();
  osc.type = isBass ? 'triangle' : 'sawtooth';
  osc.frequency.value = freq;
  filter.type = 'lowpass';
  filter.frequency.value = isBass ? 420 : 1800;

  const vol = (isBass ? 0.32 : 0.14) * (velocity / 127);
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

  osc.connect(filter).connect(gain).connect(dest);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}
