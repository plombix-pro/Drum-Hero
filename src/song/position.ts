/**
 * Smooth playback position between coarse audio-clock reports.
 *
 * alphaTab reports the song position in ~30–50 ms steps. Rendering the highway
 * from those raw values makes notes stutter (very visible when slowed down).
 * We anchor to the last reported audio position and extrapolate with the current
 * playback speed, so the visual clock stays locked to audio but advances every
 * animation frame.
 */
export function interpolatePosition(
  reportedMs: number,
  reportedAt: number,
  now: number,
  speed: number,
  playing: boolean,
  endMs: number,
): number {
  if (!playing) return reportedMs;
  const estimate = reportedMs + (now - reportedAt) * speed;
  if (endMs > 0) return Math.min(estimate, endMs);
  return Math.max(0, estimate);
}
