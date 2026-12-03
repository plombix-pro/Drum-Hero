'use strict';

// Generates scripts/assets/demo-groove.mid — a synthetic, copyright-free drum
// + bass loop used for the README screenshot and manual testing.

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

const DIV = 480; // ticks per quarter
const BAR = DIV * 4; // 4/4
const BARS = 8;
const BPM = 100;
const usPerBeat = Math.round(60000000 / BPM);

function chunk(events) {
  // events: [{tick, bytes:[...]}]
  events.sort((a, b) => a.tick - b.tick);
  const body = [];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  body.push(...vlq(0), 0xff, 0x2f, 0x00);
  const len = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff, ...body];
}

const nameMeta = (s) => [0xff, 0x03, s.length, ...Buffer.from(s)];

// ---- Conductor: tempo + time signature ----
const conductor = chunk([
  { tick: 0, bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff] },
  { tick: 0, bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] },
]);

// ---- Drums (channel 9) ----
const drums = [];
const dOn = (tick, note, vel = 100) => drums.push({ tick, bytes: [0x99, note, vel] });
const dOff = (tick, note) => drums.push({ tick, bytes: [0x89, note, 0] });
const hit = (tick, note, len = 60, vel = 100) => { dOn(tick, note, vel); dOff(tick + len, note); };

drums.push({ tick: 0, bytes: nameMeta('Drums') });
const progEighth = [42, 42, 42, 42, 42, 42, 42, 42];

for (let bar = 0; bar < BARS; bar++) {
  const base = bar * BAR;

  // Crash at the top of the phrase
  if (bar === 0 || bar === 4) hit(base, 49, 90, 110);

  // Hi-hat on eighths (open on the last eighth of odd bars, foot-chick accents)
  for (let e = 0; e < 8; e++) {
    const t = base + e * (DIV / 2);
    if (bar % 2 === 1 && e === 7) hit(t, 46, 120, 90); // open
    else if (bar % 2 === 0 && e === 6) hit(t, 44, 40, 85); // foot chick
    else hit(t, 42, 55, 85); // closed
  }

  // Kick + snare
  hit(base + 0, 36, 60, 115);
  hit(base + 2 * DIV, 36, 60, 105);
  if (bar % 4 === 3) hit(base + 3 * DIV + DIV / 2, 36, 50, 95);
  hit(base + DIV, 38, 55, 110);
  hit(base + 3 * DIV, 38, 55, 110);

  // Ride bell accents in the second half
  if (bar >= 4) hit(base + DIV / 2, 53, 70, 80);

  // Tom fill on the last bar
  if (bar === BARS - 1) {
    hit(base + 3 * DIV, 50, 60, 110);
    hit(base + 3 * DIV + DIV / 2, 48, 60, 110);
    hit(base + 4 * DIV - DIV / 2, 45, 60, 110);
    hit(base + 4 * DIV - DIV / 4, 43, 60, 110);
  }
}
const drumTrack = chunk(drums);

// ---- Bass (channel 1) ----
const bass = [];
const bOn = (tick, note, vel = 100) => bass.push({ tick, bytes: [0x91, note, vel] });
const bOff = (tick, note) => bass.push({ tick, bytes: [0x81, note, 0] });
bass.push({ tick: 0, bytes: nameMeta('Bass') });
bass.push({ tick: 0, bytes: [0xc1, 33] }); // fingered bass
const roots = [40, 40, 45, 45, 43, 43, 38, 38]; // E E A A G G D D
for (let bar = 0; bar < BARS; bar++) {
  const base = bar * BAR;
  const r = roots[bar % roots.length];
  for (let q = 0; q < 4; q++) {
    bOn(base + q * DIV, r - 12, 95);
    bOff(base + q * DIV + DIV - 20, r - 12);
  }
}
const bassTrack = chunk(bass);

const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, (DIV >> 8) & 0xff, DIV & 0xff];
const bytes = [header, conductor, drumTrack, bassTrack].flat();
const out = path.join(__dirname, 'assets', 'demo-groove.mid');
fs.writeFileSync(out, Buffer.from(bytes));
console.log('wrote', out, bytes.length, 'bytes');
