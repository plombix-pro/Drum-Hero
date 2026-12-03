import type { VdrumFile } from './app';

export {};

export interface VdrumSettings {
  speed?: number;
  autoMuteDrums?: boolean;
  loop?: boolean;
  countIn?: boolean;
  calibrationMs?: number;
  theme?: 'light' | 'dark';
  /** MIDI note (as string key) -> lane index, learned from the kit. */
  padMap?: Record<string, number>;
}

declare global {
  interface Window {
    vdrum?: {
      openFile(): Promise<VdrumFile | null>;
      version(): Promise<string>;
      onFileOpened(cb: (file: VdrumFile) => void): () => void;
      settings?: {
        get(): Promise<VdrumSettings>;
        set(data: VdrumSettings): Promise<boolean>;
      };
    };
  }
}
