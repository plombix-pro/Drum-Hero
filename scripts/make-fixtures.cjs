'use strict';

// Generates tests/fixtures/beat.mid — a small format-1 MIDI file with a
// channel-10 drum track and a bass track, for parser + source tests.

const fs = require('node:fs');
const path = require('node:path');

function vlq(n) {
  const bytes = [n & 0x7f];
  n >>= 7;
  while (n > 0) {
    bytes.unshift((n & 0x7f) | 0x80);
    n >>= 7;
  }
  return bytes;
}

function track(events) {
  const body = events.flat(Infinity);
  const len = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff, ...body];
}

const DIV = 480; // ticks per quarter
const EIGHTH = DIV / 2;

// Conductor: tempo 120 + time signature
const conductor = track([
  [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20],
  [0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08],
  [0x00, 0xff, 0x2f, 0x00],
]);

// Track name helper (meta 0x03)
const name = (s) => [0x00, 0xff, 0x03, s.length, ...Buffer.from(s)];

const drumEvents = [...name('Drums')];
let lastTick = 0;
const at = (tick, bytes) => { drumEvents.push(...vlq(tick - lastTick), ...bytes); lastTick = tick; };

// Hi-hat eighths (closed = 42) for one bar (8 eighths)
for (let i = 0; i < 8; i++) {
  const t = i * EIGHTH;
  at(t, [0x99, 42, 100]);
  at(t + 10, [0x89, 42, 0]);
}
// Kick (36) on beats 1 and 3, snare (38) on beats 2 and 4
at(0, [0x99, 36, 110]); at(60, [0x89, 36, 0]);
at(2 * EIGHTH, [0x99, 38, 110]); at(2 * EIGHTH + 60, [0x89, 38, 0]);
at(2 * DIV, [0x99, 36, 110]); at(2 * DIV + 60, [0x89, 36, 0]);
at(3 * DIV, [0x99, 38, 110]); at(3 * DIV + 60, [0x89, 38, 0]);
at(4 * DIV, [0xff, 0x2f, 0x00]);

const bassEvents = [...name('Bass'), ...[0x00, 0xc1, 33]];
lastTick = 0;
const atB = (tick, bytes) => { bassEvents.push(...vlq(tick - lastTick), ...bytes); lastTick = tick; };
atB(0, [0x91, 40, 100]); // E2
atB(4 * DIV - 10, [0x81, 40, 0]);
atB(4 * DIV, [0xff, 0x2f, 0x00]);

const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, (DIV >> 8) & 0xff, DIV & 0xff];
const bytes = [header, conductor, track([drumEvents]), track([bassEvents])].flat();

const out = path.join(__dirname, '..', 'tests', 'fixtures', 'beat.mid');
fs.writeFileSync(out, Buffer.from(bytes));
console.log('wrote', out, bytes.length, 'bytes');
