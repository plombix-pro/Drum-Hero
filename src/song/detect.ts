/** Decide whether a file should be handled by the MIDI source. */
export function isMidiFile(name: string, bytes: Uint8Array): boolean {
  if (bytes.length >= 4 && bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64) {
    return true;
  }
  return /\.(mid|midi)$/i.test(name);
}
