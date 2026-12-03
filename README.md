# Drum Hero

A desktop drum trainer. Load Guitar Pro or MIDI songs, play along on a Roland
**TD-1DMK**(not exclusively) electronic drum kit against a falling-note highway, and mix the
backing band. The app has two views: a tablature/score **Player** and a
**Practice** highway with live scoring.
There is a learn feature where you can remap correct pads on each lanes  
Built with Electron + Vite + TypeScript, using [alphaTab](https://www.alphatab.net/)
for Guitar Pro / MusicXML rendering and playback.

![Drum Hero in Practice mode](docs/screenshots/practice-mode.png)

*Practice mode with the built-in demo groove (a synthetic, copyright-free song).*

---

## Features

- **Formats:** Guitar Pro (GP3/4/5), GPX, GP7/8 and MusicXML via alphaTab; plain
  MIDI via a built-in SMF parser and WebAudio synth.
- **Player view:** rendered tablature/score, transport, a playback cursor, and
  per-track **mute / solo / volume** that applies live during playback.
- **Practice view:** 8-lane falling-note highway aligned to a rendered TD-1DMK kit,
  with PERFECT / GOOD / MISS judging, combo and score.
- **Accurate slow practice:** playback at 100 / 75 / 50 / 25 percent stays in
  sync. Visuals follow the song's tick clock through the same tempo map that
  schedules the audio, so notes reach the hit line when their sound plays.
- **Input:** Roland TD-1DMK over USB MIDI (WebMIDI). Keyboard input is not used.
- **Pad remap / MIDI learn:** if your kit sends non-standard note numbers, press
  **Edit pads**, click a lane on the kit, then hit the pad to assign it. Remaps are
  saved in settings and can be reset.
- **Light / dark theme** for the whole app. It follows the OS on first run, then
  remembers your choice.
- **Offline:** fonts and a compact General MIDI soundfont are bundled; no network
  needed at runtime.

---

## Platforms

| Platform | Supported | Artifact |
|----------|-----------|----------|
| macOS (Apple Silicon) | Yes | `.dmg` (unsigned; right-click, then Open) |
| Windows (x64) | Yes | `.exe` (NSIS installer) |
| Linux (x64) | Yes | `.AppImage` and `.deb` |
| iOS / Android | No | See *Mobile* below |

Builds are **unsigned**. Windows shows a SmartScreen warning and macOS needs
"Open Anyway" until code signing and notarization are added.

### Mobile

Drum Hero is an Electron app; Electron does not target iOS or Android. The core
input, a TD-1DMK over USB MIDI via WebMIDI, is unavailable on iOS and limited on
Android. A mobile build would need a different shell (for example Capacitor), a
native MIDI bridge, and dedicated low-latency audio work. It is not a build
target of this project today.

---

## Requirements

- An electronic drum kit connected over USB MIDI. The TD-1DMK is the reference
  device; other General MIDI drum kits should work.
- macOS, Windows or Linux (x64 or Apple Silicon, as listed above).

## Install

Download the artifact for your platform from the Releases page, then:

- **macOS:** open the `.dmg`, drag Drum Hero to Applications. First launch:
  right-click the app and choose Open.
- **Windows:** run the `Setup` `.exe`. If SmartScreen appears, choose More info,
  then Run anyway.
- **Linux:** make the AppImage executable and run it, or install the `.deb`:
  ```bash
  chmod +x "Drum Hero-0.1.0.AppImage" && ./"Drum Hero-0.1.0.AppImage"
  sudo dpkg -i vdrum_0.1.0_amd64.deb
  ```

## Usage

1. Open a file with the **Open** button, `Cmd/Ctrl+O`, or by dragging it onto the
   window.
2. Use the transport to play, pause and stop. Pick a practice speed with the
   100 / 75 / 50 / 25 percent buttons.
3. Use the **Tracks** panel to mute, solo or change the volume of each part. When
   practising, "Mute drums in Practice" silences the drum track so you play it on
   the kit while the backing band plays.
4. Press **Practice** to switch to the falling-note highway. Hit the pads on your
   kit as notes reach the line.
5. If a pad lands on the wrong lane, press **Edit pads**, click the lane on the
   kit, then hit the pad once to bind it. Use **Reset mapping** to restore the
   defaults.
6. Toggle light/dark with the sun/moon button.

Optional practice settings: loop the song, count-in before starting, and a
latency slider to compensate for audio output delay.

## Supported formats

| Format | Extensions | View |
|--------|------------|------|
| Guitar Pro 3-5 | `.gp3` `.gp4` `.gp5` | Score + Practice |
| Guitar Pro (compressed / newer) | `.gpx` `.gp7` `.gp8` `.gp` | Score + Practice |
| MusicXML | `.musicxml` `.xml` `.mxl` | Score + Practice |
| Standard MIDI File | `.mid` `.midi` | Practice |

MIDI files have no notation, so they open directly in the Practice highway with a
per-track mixer provided by the built-in synth.

---

## Development

```bash
npm install
npm run dev
```

Useful scripts:

```bash
npm run typecheck     # TypeScript, no emit
npm test              # unit tests (Vitest)
npm run smoke         # build + headless Electron smoke test
npm run verify        # typecheck + tests + smoke + speed-sync check (full gate)
npm run verify:sync   # only the playback-speed/sync invariant
npm run verify:ci     # typecheck + tests + build (fast, no display/audio needed)
```

The GUI/audio smoke and speed-sync checks need a real display and audio device, so
run the full `npm run verify` locally before shipping.

### Why verify matters

The sync check plays at 100 / 50 / 25 percent and asserts that the visual
position advances at the matching ratio, in the same time space as the drum
events. It guards the class of bug where audio slows down but the notes no longer
line up. Run `npm run verify` before shipping any timing, audio or transport
change.

## Build installers

```bash
npm run dist:mac     # arm64 .dmg            -> release/
npm run dist:win     # x64 NSIS .exe         -> release/
npm run dist:linux   # x64 .AppImage + .deb  -> release/
```

All three can be cross-built from macOS with electron-builder. The release
workflow builds each platform on its native runner.

## Releasing

There is no CI pipeline; releases are built locally and published manually.

```bash
npm run verify          # full gate (typecheck, tests, smoke, speed-sync)
npm run dist:mac        # -> release/Drum Hero-<version>-arm64.dmg
npm run dist:win        # -> release/Drum Hero Setup <version>.exe
npm run dist:linux      # -> release/Drum Hero-<version>.AppImage + .deb
```

Installers are large (about 100-130 MB each), which exceeds GitHub's 100 MB
per-file git limit. Do not commit them. Instead, create a GitHub Release and
upload the files from `release/` as release assets.

---

## Project layout

```
electron/      Main process: window, menu, file open, app:// protocol
src/
  app.ts       alphaTab controller (Guitar Pro / MusicXML)
  main.ts      UI orchestration, theme, transport, settings
  song/        SongSource abstraction, MIDI parser + synth, tempo map
  practice/    Highway canvas, lanes, scoring
  model/       Percussion detection, drum-event timeline
  ui/          Track mixer
scripts/       Electron smoke test and speed-sync verification
```

## Troubleshooting

- **No MIDI input:** make sure the kit is connected over USB and powered on. The
  MIDI badge in the top bar should show the device name. Close other apps that
  may have captured the MIDI port.
- **macOS "cannot be opened":** the build is unsigned. Right-click the app and
  choose Open, or use System Settings, Privacy & Security, Open Anyway.
- **Notes feel early or late:** adjust the Latency slider to compensate for your
  audio interface's output delay.
- **No drum chart:** some songs have no percussion track. The app shows a message
  instead of a highway.

## Third-party software

- [alphaTab](https://www.alphatab.net/) - Guitar Pro / MusicXML rendering and
  playback (MPL-2.0). The alphaTab attribution shown in rendered scores is kept
  intact.
- SONiVOX General MIDI soundfont, bundled with alphaTab (Apache-2.0).
- Bravura music font (SIL Open Font License).

## License

Not set yet. Add a `LICENSE` file before publishing.
