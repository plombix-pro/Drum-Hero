# Drum Hero — agent guide

Electron + Vite + TypeScript drum trainer.
- **Guitar Pro / MusicXML** → `src/app.ts` (alphaTab: notation, soundfont playback, per-track mute/solo/volume).
- **`.mid`** → `src/song/MidiSongSource.ts` (custom SMF parser + WebAudio synth).
- Two views: tab **Player** and **Practice** highway (`src/practice/PracticeEngine.ts`).
- Input: Roland TD-1DMK via WebMIDI. No keyboard fallback.

## Golden rule: verify BEHAVIOR, not just structure

**REQUIRED SUB-SKILL:** Before declaring any non-trivial feature/fix done, load
`dont-ship-broken-work` and prove behavior (red → green), not just structure.

Loading, parsing, track counts, DOM elements, and screenshots do **not** prove the
musical timing is correct. A page can look perfect and still be desynced. For any
change touching **time, audio, transport, speed, seek, loop, count-in, or scoring**,
you must prove the invariant with an executable check — not by eyeballing.

Structural checks (parse/counts/render) and behavioral checks (clock scaling,
audio↔visual alignment) are BOTH required.

## Never trust a third-party clock's units — measure it

alphaTab specifics (measured 2026-12, alphaTab 1.9):
- `PositionChangedEventArgs.currentTime` / `api.timePosition` is **wall-clock**: it is
  **NOT** scaled by `playbackSpeed`. Do not use it to position falling notes.
- `currentTick` / `api.tickPosition` **IS** scaled by playback speed and is the true
  song clock.
- The visual position is derived from `tickPosition` through the tempo map
  (`src/song/tempo.ts`) — the **same** map that builds drum-event times. Audio and
  highway therefore share one timeline.
- If you swap/replace the engine or library, first measure its clock at 1× / 0.5× /
  0.25× and encode the result as a test before trusting it.

## Definition of Done (timing / audio / visual work)

Before you claim a timing-related change is done, ALL must hold:

1. `npm run verify` passes (typecheck + unit tests + Electron smoke + sync check).
2. **Speed scaling**: `positionMs()` advances at the selected ratio (1.00 / 0.50 /
   0.25 ± tolerance), in the same song-time space as the drum events.
3. **Audio↔visual**: a note reaches the hit line at the same song-time its sound is
   played (shared tempo map).
4. **Seek / loop / pause-resume** re-anchor correctly at any speed (seek by
   `tickPosition`, not wall-clock).
5. **Scoring** compares in one song-time space; latency calibration offset applied.
6. New behavior has a regression test or a check in `scripts/verify-sync.cjs`.

Do not report success from a screenshot or a "it loaded" observation alone.

## Commands

- Dev: `npm run dev`
- Full gate: `npm run verify`
- Sync invariant only: `npm run verify:sync`
- Package DMG: `npm run dist`
- Electron smoke: `npx electron scripts/smoke.cjs`

## Gotchas

- `.practice-stage { display: flex }` overrides the `hidden` attribute; a global
  `[hidden] { display: none !important; }` rule is required. Keep it.
- Production loads via a custom `app://` protocol (workers + soundfont fetch need a
  real origin; `file://` breaks them).
- DMG is unsigned: first launch needs right-click → Open.
- Copyrighted `.gp*` files must stay local; never commit them.
