# VDrum — macOS Drum Trainer Design

Date: 2026-12-03
Status: approved for M0

## Purpose

Turn the single-file Gemini prototype (`td_1dmk_drum_hero_macos_prototype.html`) into a
real macOS app that:

1. Ships as a `.dmg` (GitHub Releases distribution, not the App Store).
2. Opens **Guitar Pro** files (GP3/4/5, GPX, GP) and **MIDI** files.
3. Lets the player **mute/solo/volume** individual song parts.
4. Charts the drum part as a falling-note highway and scores hits from a Roland
   **TD-1DMK** e-drum kit. Goal: immersive practice against great-sounding backing
   instruments.

Drums only. Other tracks are backing audio the player mixes.

## Stack

- **Electron + Vite + TypeScript** (vanilla, no UI framework).
- **`@coderline/alphatab@1.9.0`** for parsing and rendering **Guitar Pro (GP3/4/5,
  GPX, GP7/8)**, **MusicXML**, Capella and alphaTex; tablature/score rendering,
  SoundFont playback, and live per-track mixing.
- **Plain `.mid` is *not* importable by alphaTab** (its importers are GP, MusicXML,
  Capella, alphaTex; MIDI is export/playback only). MIDI therefore gets a dedicated
  lightweight path — our own SMF parser + WebAudio synth — behind a `SongSource`
  abstraction (see below).
- **`electron-builder`** → arm64 `.dmg`.
- **Vitest** for pure-logic + parser tests.

Rationale: alphaTab is the only cross-format music engine that reads every Guitar Pro
generation, renders notation, synthesizes audio, and mutes tracks live. Keyboard input is
NOT used — the TD-1DMK is the sole performance input (WebMIDI).

## Architecture

```
electron/
  main.cjs        lifecycle, BrowserWindow, menu, IPC, open-file, WebMIDI permission
  preload.cjs     contextBridge: openFileDialog, onFileOpened, version
src/
  main.ts         bootstraps AppController
  app.ts          wraps AlphaTabApi: load(bytes), transport, mute/solo/volume, events
  ui/
    transport.ts  play/pause/stop, speed, position
    mixer.ts      per-track mute/solo/volume rows from score.tracks
    stage.ts      alphaTab render target (tab/score) + Practice highway toggle
  practice/
    highway.ts    canvas falling-note renderer (ported from prototype)
    scoring.ts    hit windows, PERFECT/GOOD/MISS, combo, score
    lanes.ts      GM drum note -> 8-lane map (reuse prototype LANES)
  model/
    score.ts      percussion-track detection; MidiFileGenerator -> channel-10 events;
                  tick->ms via tempo map
  song/
    SongSource.ts        common interface: tracks, drum notes, transport, mute/solo/volume
    AlphaTabSongSource.ts  GP/MusicXML via AlphaTabApi (notation + synth + mixer)
    MidiSongSource.ts      .mid via own SMF parser + WebAudio synth (highway, no notation)
  midi/
    webmidi.ts    TD-1DMK input via navigator.requestMIDIAccess
assets/
  fonts/          alphaTab music/text fonts (bundled offline)
  soundfont/      compact free GM .sf2 (swappable)
  icons/
tests/            fixtures (*.gp5, *.mid) + unit tests
```

### Load flow

File picked (menu ⌘O / drag-drop / Finder Open With) → main reads bytes → IPC
`file-opened` → `AppController.load(bytes)` → `AlphaTabApi.load` auto-detects format →
`scoreLoaded` → detect percussion track(s) → build expected-note list → render mixer +
tab.

### Expected-note list (drums)

Use alphaTab's `MidiFileGenerator` to emit exact MIDI events, filter percussion/channel 10
to get `noteKey` per tick, convert ticks→ms via the tempo map. This avoids fragile
articulation mapping. Each note: `{ tick, timeMs, midiKey, lane, velocity }`.

### Playback + highway

`requestAnimationFrame` reads `api.tickPosition`; notes positioned by `lookAheadSec`;
`api.playbackSpeed` drives speed. Practice mode auto-mutes the drum track by default so
the player hears their real kit + backing band.

### Scoring

TD-1DMK note-on (WebMIDI) → GM→lane → match nearest expected note within ±window;
latency-calibration offset. PERFECT/GOOD/MISS + combo/score (logic from prototype).

### Mute parts

Mixer row per `score.tracks` → `api.changeTrackMute/Solo/Volume(...)`, live during
playback. Independent from the Practice auto-mute toggle.

### Audio

alphaTab SoundFont synth. Bundle a compact, free, permissively-licensed GM bank (~5–15 MB)
as `assets/soundfont`. Provide a Settings hook to load an external `.sf2` so quality can be
upgraded later without code changes. The bank shipped with alphaTab (`sonivox.sf2`, 1.3 MB,
Apache-2.0) is the starting default.

### Song sources (format abstraction)

Two implementations of a common `SongSource` interface keep the mixer, transport, highway
and scoring format-agnostic:

- `AlphaTabSongSource` — Guitar Pro + MusicXML. Uses `AlphaTabApi` for notation rendering,
  SoundFont synth, and live `changeTrackMute/Solo/Volume`.
- `MidiSongSource` — plain `.mid`. Own SMF parser (tempo map + per-track note events) and a
  WebAudio synth with a per-track gain node, so mute/solo/volume work without notation.
  MIDI has no tablature, so `.mid` opens directly in the highway view.

Interface (shared):
`tracks`, `drumNotes`, `play/pause/stop/seek`, `setSpeed`, `positionMs`, `endMs`,
`setMute(track)`, `setSolo(track)`, `setVolume(track, v)`, `onPosition`, `onEnded`.

## Packaging

- electron-builder `dmg` target, arm64, custom `.icns`, category Music.
- **Unsigned DMG first.** Optional Developer ID signing + notarization added later as a
  gated config step (requires Apple Developer Program). Architecture unchanged.
- App sandbox: `contextIsolation: true`, `nodeIntegration: false`, IPC-only file access.
- WebMIDI: allow via `session.setPermissionRequestHandler`; fallback is native RtMidi in
  main bridged over IPC if packaged Chromium MIDI proves unreliable.

## Error handling

- Invalid/unreadable file → toast, no crash.
- No percussion track → clear "No drum track in this file" message.
- Missing soundfont → validated at build; runtime guard.
- WebMIDI denied/absent → status badge; app still plays backing audio.

## Testing

- Unit: GM→lane map ✅, percussion detection ✅, hit windows/score, tick→ms.
- Parser: headless `ScoreLoader.loadScoreFromBytes` on a percussion MusicXML fixture ✅
  (plus a Guitar Pro fixture once one is available).
- Manual: build DMG, launch, open file → play → mute a part → drum hit scores.

## Milestones

- **M0** ✅ Scaffold + open GP/MusicXML + render tab + play + mute/solo/volume per track;
  bundled font + soundfont; Vitest for lane map + percussion detection.
- **M1** ✅ macOS menu/Open-With/drag-drop; WebMIDI TD-1DMK input + status badge.
- **M2** ✅ `MidiSongSource` (.mid SMF parser + WebAudio synth behind `SongSource`).
- **M3** ✅ Practice highway (canvas) driven by source position + generated drum events;
  WebMIDI scoring (PERFECT/GOOD/MISS, combo, score).
- **M4** ✅ Practice auto-mute, speed, count-in, loop, latency calibration, settings persistence.
- **M5** ✅ Unsigned `.dmg` (arm64) builds. Remaining: app icon + optional notarization.

### Verified (automated)

- `tsc --noEmit` clean; `vitest` 7/7 (lanes, percussion detection, GP drum timeline,
  SMF parser, MIDI source).
- Electron smoke (`scripts/smoke.cjs`): MusicXML loads (notation, 9 drum events, mixer),
  MIDI loads (practice view, 12 drum events), scoring hit registers, practice auto-mute
  applies, settings IPC round-trips, 0 console errors.
- `electron-builder --mac --arm64` produces `release/VDrum-0.1.0-arm64.dmg`.
- Not automated (needs hardware): live TD-1DMK WebMIDI input end-to-end.

## Out of scope (for now)

- App Store distribution.
- Guitar/bass/keys charting (drums only).
- Keyboard fallback input.
- Cloud sync / accounts.
