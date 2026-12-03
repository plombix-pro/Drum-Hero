import { AppController, type VdrumFile } from './app';
import { MidiSongSource } from './song/MidiSongSource';
import { isMidiFile } from './song/detect';
import type { SongSource } from './song/types';
import { initWebMidi } from './midi/webmidi';
import { PracticeEngine } from './practice/PracticeEngine';
import { clearLaneOverrides, getLaneOverrides, LANES, setLaneOverride, setLaneOverrides } from './practice/lanes';
import { mountMixer, setDrumsMuted, setSource } from './ui/mixer';
import type { VdrumSettings } from './env';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const alphaHost = $('alphaHost');
const practiceStage = $('practiceStage');
const highway = $<HTMLCanvasElement>('highway');
const emptyState = $('emptyState');
const btnOpen = $<HTMLButtonElement>('btnOpen');
const btnPlay = $<HTMLButtonElement>('btnPlay');
const btnStop = $<HTMLButtonElement>('btnStop');
const btnPractice = $<HTMLButtonElement>('btnPractice');
const btnLearn = $<HTMLButtonElement>('btnLearn');
const btnExitLearn = $<HTMLButtonElement>('btnExitLearn');
const btnResetPads = $<HTMLButtonElement>('btnResetPads');
const learnBar = $('learnBar');
const learnMsg = $('learnMsg');
const playLabel = $('playLabel');
const speedButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.spd-btn'));
const SPEED_VALUES = [100, 75, 50, 25];
const timeDisplay = $('timeDisplay');
const trackList = $('trackList');
const drumChip = $('drumChip');
const autoMuteDrums = $<HTMLInputElement>('autoMuteDrums');
const loopChk = $<HTMLInputElement>('loopChk');
const countInChk = $<HTMLInputElement>('countInChk');
const calib = $<HTMLInputElement>('calib');
const calibVal = $('calibVal');
const scoreDisplay = $('scoreDisplay');
const comboDisplay = $('comboDisplay');
const btnTheme = $<HTMLButtonElement>('btnTheme');
const midiDot = $('midiDot');
const midiLabel = $('midiLabel');
const practiceHint = $('practiceHint');
const judgementToast = $('judgementToast');
const judgementText = $('judgementText');
const toastEl = $('toast');

const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches ?? false;
const settings: Required<VdrumSettings> = {
  speed: 100,
  autoMuteDrums: true,
  loop: false,
  countIn: false,
  calibrationMs: 0,
  theme: prefersLight ? 'light' : 'dark',
  padMap: {},
};
document.documentElement.dataset.theme = settings.theme;

let source: SongSource | null = null;
let alpha: AppController | null = null;
let mode: 'player' | 'practice' = 'player';
let learnMode = false;
let learnLane: number | null = null;

// ---------- toast / judgement ----------
let toastTimer: number | undefined;
function toast(message: string, isError = false): void {
  toastEl.textContent = message;
  toastEl.classList.toggle('error', isError);
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 3200);
}

let judgeTimer: number | undefined;
function showJudgement(text: string, color: string): void {
  judgementText.textContent = text;
  judgementText.style.color = color;
  judgementToast.classList.add('show');
  window.clearTimeout(judgeTimer);
  judgeTimer = window.setTimeout(() => judgementToast.classList.remove('show'), 420);
}

function fmtTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function applyTheme(theme: 'light' | 'dark'): void {
  settings.theme = theme;
  document.documentElement.dataset.theme = theme;
  alpha?.setTheme(theme === 'dark');
  if (mode === 'player') refreshPlayerCursor();
  btnTheme.title = theme === 'dark' ? 'Switch to light' : 'Switch to dark';
}

function updateSpeedButtons(): void {
  for (const btn of speedButtons) {
    btn.classList.toggle('active', Number(btn.dataset.speed) === settings.speed);
  }
}

function setSpeedPct(pct: number): void {
  settings.speed = pct;
  source?.setSpeed(pct / 100);
  updateSpeedButtons();
  saveSettings();
}

// ---------- practice engine ----------
const practice = new PracticeEngine(highway, () => source, {
  onHud: (score, combo) => {
    scoreDisplay.textContent = String(Math.round(score)).padStart(5, '0');
    comboDisplay.textContent = `${combo}x`;
  },
  onJudgement: (text, color) => showJudgement(text, color),
  isEditing: () => learnMode,
  editingLane: () => learnLane,
  onEditPick: (lane) => {
    learnLane = lane;
    learnMsg.textContent = `Lane ${LANES[lane].name}: hit a pad on your TD-1DMK to assign it.`;
  },
});

// ---------- pad remap / MIDI learn ----------
function persistPadMap(): void {
  const map = Object.fromEntries(Object.entries(getLaneOverrides()).map(([k, v]) => [k, v]));
  settings.padMap = map;
  saveSettings();
}

function assignPad(note: number, lane: number): void {
  setLaneOverride(note, lane);
  practice.flash(lane);
  persistPadMap();
  learnMsg.textContent = `Lane ${LANES[lane].name} ← MIDI note ${note}. Hit another pad, or pick a lane.`;
  toast(`Lane ${LANES[lane].name}: MIDI ${note}`);
}

function enterLearn(): void {
  if (!source) return;
  source.pause();
  learnMode = true;
  learnLane = null;
  learnBar.hidden = false;
  btnLearn.textContent = 'Done';
  learnMsg.textContent = 'Learn mode: click a pad on the kit, then hit it on your TD-1DMK.';
}

function exitLearn(): void {
  learnMode = false;
  learnLane = null;
  learnBar.hidden = true;
  btnLearn.textContent = 'Edit pads';
}

// ---------- source wiring ----------
function attachSource(next: SongSource): void {
  source = next;
  setSource(next);

  next.onPosition = (cur, end) => {
    timeDisplay.textContent = `${fmtTime(cur)} / ${fmtTime(end)}`;
  };
  next.onState = (playing) => {
    playLabel.textContent = playing ? 'Pause' : 'Play';
  };
  next.onEnded = () => {
    if (loopChk.checked && mode === 'practice') {
      next.seekMs(0);
      next.play();
    }
  };

  next.setSpeed(settings.speed / 100);

  emptyState.hidden = true;
  btnPlay.disabled = false;
  btnStop.disabled = false;
  btnPractice.hidden = !next.hasNotation;
  btnPractice.disabled = !next.hasNotation;
  drumChip.hidden = !next.tracks.some((t) => t.isDrum);

  practice.reset();
  practice.calibrationMs = settings.calibrationMs;
  applyAutoMute();
}

function setMode(next: 'player' | 'practice'): void {
  if (!source) return;
  if (next === 'practice' && !source.hasNotation) next = 'practice';
  mode = next;
  const practiceOn = next === 'practice';

  alphaHost.hidden = practiceOn;
  practiceStage.hidden = !practiceOn;
  btnPractice.textContent = practiceOn ? 'Player' : 'Practice';
  btnLearn.hidden = !practiceOn;

  if (practiceOn) {
    practice.reset();
    practice.start();
  } else {
    exitLearn();
    practice.stop();
    refreshPlayerCursor();
  }
  applyAutoMute();
}

/**
 * Re-show the score playback cursor after returning from Practice (the score
 * surface was display:none, so its cursor needs a re-place + scroll).
 */
function refreshPlayerCursor(): void {
  if (!alpha || mode !== 'player') return;
  const bring = (): void => {
    if (!alpha || mode !== 'player') return;
    if (!source?.isPlaying()) {
      const t = alpha.api.tickPosition;
      alpha.api.tickPosition = t;
    }
    alpha.api.scrollToCursor();
  };
  requestAnimationFrame(bring);
  window.setTimeout(bring, 90);
}

function applyAutoMute(): void {
  setDrumsMuted(mode === 'practice' && autoMuteDrums.checked);
}

// ---------- loading ----------
function loadFile(file: VdrumFile): void {
  if (source) {
    source.stop();
    // Free a previous MIDI synth; keep the reusable alphaTab controller alive.
    if (source !== alpha) source.dispose();
  }

  if (isMidiFile(file.name, file.data)) {
    try {
      const midi = new MidiSongSource(file.data);
      if (midi.tracks.length === 0) throw new Error('no tracks');
      attachSource(midi);
      setMode('practice');
      document.title = `${file.name} — Drum Hero`;
      toast(`Loaded MIDI · ${midi.tracks.length} track(s) · ${midi.drumEvents.length} drum hits`);
    } catch (err) {
      console.error(err);
      toast('Could not read that MIDI file.', true);
    }
    return;
  }

  // Guitar Pro / MusicXML via alphaTab — the notation surface must be visible
  // (alphaTab skips rendering a 0-width/hidden element).
  mode = 'player';
  practice.stop();
  alphaHost.hidden = false;
  practiceStage.hidden = true;
  if (!alpha) {
    alpha = new AppController(alphaHost, {
      onScoreLoaded: () => {
        if (!alpha) return;
        attachSource(alpha);
        document.title = `${(alpha.score?.title || file.name)} — Drum Hero`;
        refreshPlayerCursor();
        const drumHits = alpha.drumEvents.length;
        toast(`Loaded ${alpha.tracks.length} track(s) · ${drumHits} drum hits`);
      },
      onError: (message) => toast(message, true),
    });
  }
  alpha.load(file);
}

async function openViaDialog(): Promise<void> {
  if (window.vdrum) {
    const file = await window.vdrum.openFile();
    if (file) loadFile(file);
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.gp,.gp3,.gp4,.gp5,.gpx,.gp7,.gp8,.mid,.midi,.xml,.musicxml,.mxl';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    loadFile({ name: f.name, path: f.name, data: new Uint8Array(await f.arrayBuffer()) });
  };
  input.click();
}

// ---------- count-in ----------
let countCtx: AudioContext | null = null;
let counting = false;
function runCountIn(done: () => void): void {
  if (counting) return;
  counting = true;
  if (!countCtx) countCtx = new AudioContext();
  const ctx = countCtx;
  if (ctx.state === 'suspended') void ctx.resume();
  const beatMs = 500;
  const click = (freq: number): void => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  };
  for (let i = 0; i < 4; i++) {
    window.setTimeout(() => {
      click(i === 0 ? 1200 : 900);
      showJudgement(String(4 - i), '#38bdf8');
    }, i * beatMs);
  }
  window.setTimeout(() => {
    counting = false;
    done();
  }, 4 * beatMs);
}

// ---------- transport controls ----------
btnOpen.onclick = () => void openViaDialog();
btnPlay.onclick = () => {
  if (!source) return;
  if (source.isPlaying()) { source.pause(); return; }
  const atStart = source.positionMs() < 50;
  if (countInChk.checked && atStart) runCountIn(() => source?.play());
  else source.play();
};
btnStop.onclick = () => {
  if (!source) return;
  source.stop();
  practice.reset();
  timeDisplay.textContent = '0:00 / ' + fmtTime(source.durationMs);
};
btnPractice.onclick = () => setMode(mode === 'practice' ? 'player' : 'practice');

btnLearn.onclick = () => (learnMode ? exitLearn() : enterLearn());
btnExitLearn.onclick = () => exitLearn();
btnResetPads.onclick = () => {
  clearLaneOverrides();
  persistPadMap();
  learnLane = null;
  learnMsg.textContent = 'Pad mapping reset to defaults. Click a pad to re-learn it.';
  toast('Pad mapping reset to defaults');
};

for (const btn of speedButtons) {
  btn.onclick = () => setSpeedPct(Number(btn.dataset.speed));
}

calib.oninput = () => {
  settings.calibrationMs = Number(calib.value);
  calibVal.textContent = `${settings.calibrationMs} ms`;
  practice.calibrationMs = settings.calibrationMs;
  saveSettings();
};

autoMuteDrums.onchange = () => { settings.autoMuteDrums = autoMuteDrums.checked; applyAutoMute(); saveSettings(); };
loopChk.onchange = () => { settings.loop = loopChk.checked; saveSettings(); };
countInChk.onchange = () => { settings.countIn = countInChk.checked; saveSettings(); };
btnTheme.onclick = () => {
  applyTheme(settings.theme === 'dark' ? 'light' : 'dark');
  saveSettings();
};

// ---------- MIDI input ----------
initWebMidi(
  (hit) => {
    if (learnMode && learnLane !== null) {
      assignPad(hit.note, learnLane);
      return;
    }
    if (hit.lane !== null) practice.registerHit(hit.lane, hit.hhType, hit.velocity);
  },
  (status) => {
    midiLabel.textContent = status.label;
    midiDot.classList.toggle('on', status.connected);
    midiDot.classList.toggle('warn', status.supported && !status.connected);
    practiceHint.classList.toggle('on', status.connected);
    practiceHint.textContent = status.connected
      ? 'TD-1DMK connected — play the pads'
      : 'Connect your Roland TD-1DMK via USB MIDI to play along';
  },
);

// ---------- settings persistence ----------
let saveTimer: number | undefined;
function saveSettings(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void window.vdrum?.settings?.set({
      speed: settings.speed,
      autoMuteDrums: settings.autoMuteDrums,
      loop: settings.loop,
      countIn: settings.countIn,
      calibrationMs: settings.calibrationMs,
      theme: settings.theme,
      padMap: settings.padMap,
    });
  }, 250);
}

async function loadSettings(): Promise<void> {
  const stored = (await window.vdrum?.settings?.get().catch(() => ({}))) as VdrumSettings | undefined;
  if (stored) {
    if (typeof stored.speed === 'number') settings.speed = stored.speed;
    if (typeof stored.autoMuteDrums === 'boolean') settings.autoMuteDrums = stored.autoMuteDrums;
    if (typeof stored.loop === 'boolean') settings.loop = stored.loop;
    if (typeof stored.countIn === 'boolean') settings.countIn = stored.countIn;
    if (typeof stored.calibrationMs === 'number') settings.calibrationMs = stored.calibrationMs;
    if (stored.theme === 'light' || stored.theme === 'dark') settings.theme = stored.theme;
    if (stored.padMap && typeof stored.padMap === 'object') {
      settings.padMap = stored.padMap;
      setLaneOverrides(stored.padMap as unknown as Record<number, number>);
    }
  }
  applyTheme(settings.theme);
  const storedSpeed = typeof settings.speed === 'number' ? settings.speed : 100;
  settings.speed = SPEED_VALUES.reduce((best, v) => (Math.abs(v - storedSpeed) < Math.abs(best - storedSpeed) ? v : best), 100);
  updateSpeedButtons();
  autoMuteDrums.checked = settings.autoMuteDrums;
  loopChk.checked = settings.loop;
  countInChk.checked = settings.countIn;
  calib.value = String(settings.calibrationMs);
  calibVal.textContent = `${settings.calibrationMs} ms`;
  practice.calibrationMs = settings.calibrationMs;
  if (source) source.setSpeed(settings.speed / 100);
}

mountMixer(trackList);
void loadSettings();

// Debug hook used by the smoke test (harmless in production).
(window as unknown as { __vdrum?: unknown }).__vdrum = {
  load: (f: VdrumFile) => loadFile(f),
  get source() { return source; },
  get hasSource() { return source !== null; },
  practice,
  enterLearn,
  exitLearn,
  assignPad,
  getOverrides: getLaneOverrides,
};

window.vdrum?.onFileOpened((file) => loadFile(file));

practiceStage.addEventListener('dragover', (e) => e.preventDefault());
practiceStage.addEventListener('drop', (e) => void handleDrop(e));
alphaHost.addEventListener('dragover', (e) => e.preventDefault());
alphaHost.addEventListener('drop', (e) => void handleDrop(e));
async function handleDrop(e: DragEvent): Promise<void> {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  const data = new Uint8Array(await f.arrayBuffer());
  loadFile({ name: f.name, path: (f as unknown as { path?: string }).path ?? f.name, data });
}
