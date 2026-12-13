const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/** Parses durations like "15m", "7d", "3600s" or a plain number of seconds into milliseconds. */
export function parseDurationMs(value: string): number {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const match = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid duration "${value}". Use e.g. 15m, 7d, 3600s.`);
  }
  return Number(match[1]) * UNIT_MS[match[2].toLowerCase()];
}

export const DURATION_PATTERN = /^(\d+)(\s*(ms|s|m|h|d))?$/i;
