import type { SongSource, SongTrack } from '../song/types';

interface MixState {
  mute: boolean;
  solo: boolean;
  volume: number;
}

let container: HTMLElement | null = null;
let source: SongSource | null = null;
const state = new Map<number, MixState>();

export function mountMixer(el: HTMLElement): void {
  container = el;
}

export function setSource(next: SongSource): void {
  source = next;
  state.clear();
  for (const t of source.tracks) state.set(t.id, { mute: false, solo: false, volume: 1 });
  render();
}

/** Mute (or unmute) every drum track, keeping mixer buttons in sync. */
export function setDrumsMuted(muted: boolean): void {
  if (!source) return;
  const ids = new Set(source.tracks.filter((t) => t.isDrum).map((t) => t.id));
  for (const [id, s] of state) {
    if (ids.has(id) && s.mute !== muted) {
      s.mute = muted;
      source.setMute(id, muted);
    }
  }
  render();
}

export function isDrumsMuted(): boolean {
  if (!source) return false;
  const drums = source.tracks.filter((t) => t.isDrum);
  if (drums.length === 0) return false;
  return drums.every((t) => state.get(t.id)?.mute);
}

function apply(track: SongTrack, s: MixState): void {
  if (!source) return;
  source.setMute(track.id, s.mute);
  source.setSolo(track.id, s.solo);
  source.setVolume(track.id, s.volume);
}

function render(): void {
  if (!container) return;
  container.innerHTML = '';

  const tracks = source?.tracks ?? [];
  if (tracks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'mixer-empty';
    empty.textContent = 'No file loaded';
    container.appendChild(empty);
    return;
  }

  for (const track of tracks) {
    const s = state.get(track.id)!;

    const row = document.createElement('div');
    row.className = `track${track.isDrum ? ' is-drums' : ''}`;

    const top = document.createElement('div');
    top.className = 'track-top';

    const nameWrap = document.createElement('div');
    nameWrap.style.minWidth = '0';
    const name = document.createElement('div');
    name.className = 'track-name';
    name.textContent = track.name || 'Untitled';
    const meta = document.createElement('div');
    meta.className = 'track-meta';
    meta.textContent = track.isDrum ? 'Drums • Highway' : `Ch ${track.channel + 1} • Backing`;
    nameWrap.append(name, meta);

    const btns = document.createElement('div');
    btns.className = 'track-btns';

    const muteBtn = document.createElement('button');
    muteBtn.className = `mini-btn${s.mute ? ' on-mute' : ''}`;
    muteBtn.textContent = 'M';
    muteBtn.title = 'Mute';
    muteBtn.onclick = () => { s.mute = !s.mute; apply(track, s); render(); };

    const soloBtn = document.createElement('button');
    soloBtn.className = `mini-btn${s.solo ? ' on-solo' : ''}`;
    soloBtn.textContent = 'S';
    soloBtn.title = 'Solo';
    soloBtn.onclick = () => { s.solo = !s.solo; apply(track, s); render(); };

    btns.append(muteBtn, soloBtn);
    top.append(nameWrap, btns);

    const volWrap = document.createElement('div');
    volWrap.className = 'track-vol';
    const volLabel = document.createElement('span');
    volLabel.textContent = 'Vol';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = String(Math.round(s.volume * 100));
    slider.oninput = () => { s.volume = Number(slider.value) / 100; source?.setVolume(track.id, s.volume); };
    volWrap.append(volLabel, slider);

    row.append(top, volWrap);
    container.appendChild(row);
  }
}
