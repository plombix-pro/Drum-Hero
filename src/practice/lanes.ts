/** GM drum note -> 8-lane highway mapping (ported from the prototype). */

import type { HHType } from '../song/types';

export type { HHType };

export interface Lane {
  id: number;
  name: string;
  short: string;
  color: string;
  glow: string;
  /** General MIDI percussion note numbers that belong to this lane. */
  gmNotes: number[];
}

export interface LaneMapping {
  lane: number;
  hhType: HHType | null;
}

export const LANES: Lane[] = [
  { id: 0, name: 'CRASH', short: 'CR', color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.55)', gmNotes: [49, 55, 57, 52] },
  { id: 1, name: 'HI-HAT', short: 'HH', color: '#22d3ee', glow: 'rgba(34, 211, 238, 0.55)', gmNotes: [42, 44, 46] },
  { id: 2, name: 'SNARE', short: 'SN', color: '#fb7185', glow: 'rgba(251, 113, 133, 0.55)', gmNotes: [38, 40, 37] },
  { id: 3, name: 'TOM 1', short: 'T1', color: '#34d399', glow: 'rgba(52, 211, 153, 0.55)', gmNotes: [48, 50] },
  { id: 4, name: 'KICK', short: 'KK', color: '#f97316', glow: 'rgba(249, 115, 22, 0.65)', gmNotes: [35, 36] },
  { id: 5, name: 'TOM 2', short: 'T2', color: '#2dd4bf', glow: 'rgba(45, 212, 191, 0.55)', gmNotes: [45, 47] },
  { id: 6, name: 'TOM 3', short: 'T3', color: '#818cf8', glow: 'rgba(129, 140, 248, 0.55)', gmNotes: [41, 43] },
  { id: 7, name: 'RIDE', short: 'RD', color: '#c084fc', glow: 'rgba(192, 132, 252, 0.55)', gmNotes: [51, 53, 59] },
];

export const LANE_COUNT = LANES.length;

/**
 * Map a General MIDI percussion key to a highway lane.
 * Hi-hat gets a sub-type so the renderer can draw closed / open / foot-chick.
 */
export function mapMidiNoteToLane(note: number): LaneMapping | null {
  if (note === 42) return { lane: 1, hhType: 'closed' };
  if (note === 46) return { lane: 1, hhType: 'open' };
  if (note === 44) return { lane: 1, hhType: 'pedal' };
  for (const l of LANES) {
    if (l.gmNotes.includes(note)) return { lane: l.id, hhType: null };
  }
  return null;
}
