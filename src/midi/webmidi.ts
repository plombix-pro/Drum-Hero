import { resolveLaneForNote } from '../practice/lanes';
import type { HHType } from '../song/types';

export interface MidiHit {
  /** Raw MIDI note number (needed for learn mode). */
  note: number;
  /** Resolved lane, or null if the note is currently unmapped. */
  lane: number | null;
  hhType: HHType | null;
  velocity: number;
}

export interface MidiStatus {
  supported: boolean;
  connected: boolean;
  label: string;
}

/** Subscribe to a TD-1DMK (or any MIDI input). Returns nothing; reruns are safe. */
export function initWebMidi(onHit: (hit: MidiHit) => void, onStatus: (s: MidiStatus) => void): void {
  const nav = navigator as unknown as { requestMIDIAccess?: () => Promise<MIDIAccessLike> };
  if (!nav.requestMIDIAccess) {
    onStatus({ supported: false, connected: false, label: 'MIDI: N/A' });
    return;
  }

  nav
    .requestMIDIAccess()
    .then((access) => {
      const update = (): void => {
        const inputs = Array.from(access.inputs.values());
        if (inputs.length === 0) {
          onStatus({ supported: true, connected: false, label: 'MIDI: Ready' });
          return;
        }
        onStatus({ supported: true, connected: true, label: `MIDI: ${inputs[0].name.slice(0, 18)}` });
        for (const input of inputs) {
          input.onmidimessage = (msg) => {
            const data = msg.data;
            if (!data || data.length < 3) return;
            const [status, d1, d2] = data;
            if ((status & 0xf0) === 0x90 && d2 > 0) {
              const mapped = resolveLaneForNote(d1);
              onHit({
                note: d1,
                lane: mapped ? mapped.lane : null,
                hhType: mapped ? mapped.hhType : null,
                velocity: d2,
              });
            }
          };
        }
      };
      update();
      access.onstatechange = update;
    })
    .catch(() => onStatus({ supported: true, connected: false, label: 'MIDI: Blocked' }));
}

interface MidiInputLike {
  name: string;
  onmidimessage: ((msg: { data: Uint8Array }) => void) | null;
}
interface MIDIAccessLike {
  inputs: Map<string, MidiInputLike>;
  onstatechange: (() => void) | null;
}
