/** Day plan timeline bounds, minutes since midnight. */
export const PLAN_START = 8 * 60;
export const PLAN_END = 21 * 60;
/** Minutes a planned task blocks out; tasks carry no duration of their own. */
export const PLAN_LENGTH = 30;

/**
 * Start minute of the first gap of `length` minutes at or after `from`
 * (rounded up to a quarter hour) that avoids every busy [start, end) range
 * and ends by `dayEnd`; null when the day is full.
 */
export function nextFreeGap(busy: [number, number][], from: number, length: number, dayEnd = PLAN_END): number | null {
  let cursor = Math.ceil(from / 15) * 15;
  for (const [start, end] of [...busy].sort((a, b) => a[0] - b[0])) {
    if (end <= cursor) continue;
    if (start - cursor >= length) break;
    cursor = Math.max(cursor, Math.ceil(end / 15) * 15);
  }
  return cursor + length <= dayEnd ? cursor : null;
}

/** "2h 30m" style duration. */
export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return hours && rest ? `${hours}h ${rest}m` : hours ? `${hours}h` : `${rest}m`;
}
