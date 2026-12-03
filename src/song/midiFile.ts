import type { TempoPoint } from './tempo';

export interface ParsedNote {
  channel: number;
  key: number;
  velocity: number;
  startTick: number;
  lengthTicks: number;
}

export interface ParsedTrack {
  name: string;
  channel: number;
  program: number;
  notes: ParsedNote[];
  isDrum: boolean;
}

export interface ParsedMidi {
  division: number;
  tempos: TempoPoint[];
  tracks: ParsedTrack[];
  endTick: number;
}

/**
 * Minimal Standard MIDI File parser (format 0/1). Reads tempo, note on/off,
 * program changes and track name; ignores sysex and other meta events.
 */
export function parseStandardMidi(bytes: Uint8Array): ParsedMidi {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  const readStr = (len: number): string => {
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(data.getUint8(pos++));
    return s;
  };
  const readU32 = (): number => { const v = data.getUint32(pos); pos += 4; return v; };
  const readU16 = (): number => { const v = data.getUint16(pos); pos += 2; return v; };
  const readVLQ = (): number => {
    let val = 0;
    for (;;) {
      const b = data.getUint8(pos++);
      val = (val << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return val;
  };

  if (readStr(4) !== 'MThd') throw new Error('Not a MIDI file');
  const headerLen = readU32();
  readU16(); // format
  const numTracks = readU16();
  const division = readU16() & 0x7fff;
  pos = 8 + headerLen;

  const tempos: TempoPoint[] = [];
  const tracks: ParsedTrack[] = [];
  let endTick = 0;

  for (let t = 0; t < numTracks && pos + 8 <= bytes.byteLength; t++) {
    const chunkId = readStr(4);
    const chunkLen = readU32();
    const endPos = pos + chunkLen;
    if (chunkId !== 'MTrk') { pos = endPos; continue; }

    let tick = 0;
    let running = 0;
    const notes: ParsedNote[] = [];
    const pending = new Map<number, { startTick: number; velocity: number }>();
    const track: ParsedTrack = { name: `Track ${t + 1}`, channel: 0, program: 0, notes, isDrum: false };
    const channels = new Set<number>();

    while (pos < endPos) {
      tick += readVLQ();
      let status = data.getUint8(pos);
      if (status < 0x80) {
        status = running;
      } else {
        pos++;
        if (status < 0xf0) running = status;
      }

      if (status === 0xff) {
        const meta = data.getUint8(pos++);
        const len = readVLQ();
        if (meta === 0x03) {
          let s = '';
          for (let i = 0; i < len; i++) s += String.fromCharCode(data.getUint8(pos + i));
          track.name = s.trim() || track.name;
          pos += len;
        } else if (meta === 0x51 && len === 3) {
          const usPerBeat = (data.getUint8(pos) << 16) | (data.getUint8(pos + 1) << 8) | data.getUint8(pos + 2);
          tempos.push({ tick, bpm: 60000000 / usPerBeat });
          pos += 3;
        } else {
          pos += len;
        }
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVLQ();
        pos += len;
      } else {
        const cmd = status & 0xf0;
        const ch = status & 0x0f;
        channels.add(ch);
        const d1 = data.getUint8(pos++);
        if (cmd === 0xc0) {
          if (track.program === 0) track.program = d1;
        } else if (cmd === 0xd0) {
          // channel pressure: one data byte
        } else {
          const d2 = data.getUint8(pos++);
          if (cmd === 0x90 && d2 > 0) {
            pending.set(ch * 128 + d1, { startTick: tick, velocity: d2 });
          } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
            const key = ch * 128 + d1;
            const on = pending.get(key);
            if (on) {
              notes.push({
                channel: ch,
                key: d1,
                velocity: on.velocity,
                startTick: on.startTick,
                lengthTicks: Math.max(1, tick - on.startTick),
              });
              pending.delete(key);
            }
          }
        }
      }
    }

    // Close dangling notes at end of track.
    for (const [key, on] of pending) {
      const ch = Math.floor(key / 128);
      notes.push({ channel: ch, key: key % 128, velocity: on.velocity, startTick: on.startTick, lengthTicks: division / 4 });
    }

    if (notes.length > 0) {
      notes.sort((a, b) => a.startTick - b.startTick);
      track.channel = channels.has(9) ? 9 : [...channels][0] ?? 0;
      track.isDrum = channels.has(9);
      tracks.push(track);
      endTick = Math.max(endTick, notes[notes.length - 1].startTick);
    }
    pos = endPos;
  }

  if (tempos.length === 0) tempos.push({ tick: 0, bpm: 120 });
  return { division: division || 480, tempos, tracks, endTick };
}
