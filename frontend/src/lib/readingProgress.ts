/**
 * How far the reader is through the story body, from 0 to 1: 0 while its top is still below
 * the top bar, 1 once its last line is on screen. Null when the whole body fits on screen
 * (nothing to track).
 */
export function readingProgress(
  bodyTop: number,
  bodyHeight: number,
  topOffset: number,
  viewportHeight: number,
): number | null {
  const distance = bodyHeight - (viewportHeight - topOffset);
  if (distance <= 0) return null;
  return Math.min(1, Math.max(0, (topOffset - bodyTop) / distance));
}
