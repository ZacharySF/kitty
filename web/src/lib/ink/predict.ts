/**
 * Where the pen will be when the picture shows: for engines that do not say (WebKitGTK). Drawn ahead of the last sample and
 * never saved. A guess that overshoots is worse than one that falls short, so it slows down as the pen does and stops short
 * where the line bends.
 */
import { STRIDE, TIME, countOf, type Samples } from "./samples.ts";

/** How far ahead, in ms: a picture at 60 Hz. Further, small writing is guessed wrong more often than right. */
export const AHEAD = 16;
/** What the speed is read from, in ms. */
const LOOK = 32;

/** The point `ahead` ms after the last sample, or null where there is nothing to go by. `fine` is a screen pixel. */
export function predicted(samples: Samples, fine: number, ahead = AHEAD): [number, number] | null {
  const count = countOf(samples), end = (count - 1) * STRIDE;
  if (count < 4) return null;
  let i = count - 1;
  while (i > 0 && samples[end + TIME] - samples[(i - 1) * STRIDE + TIME] <= LOOK) i--;
  const middle = Math.max(i + 1, (i + count - 1) >> 1), span = (a: number, b: number) => {
    const time = samples[b * STRIDE + TIME] - samples[a * STRIDE + TIME];
    return time > 0 ? [(samples[b * STRIDE] - samples[a * STRIDE]) / time, (samples[b * STRIDE + 1] - samples[a * STRIDE + 1]) / time] : null;
  };
  if (middle >= count - 1) return null;
  const before = span(i, middle), now = span(middle, count - 1);
  if (!before || !now) return null;
  const speed = Math.hypot(now[0], now[1]), was = Math.hypot(before[0], before[1]);
  if (speed < 0.02 * fine) return null;
  // How straight it goes and whether it slows: 1 for a steady straight line, 0 where it turns back or comes to rest.
  const straight = was ? Math.max(0, (now[0] * before[0] + now[1] * before[1]) / (speed * was)) : 0;
  const reach = ahead * straight * straight * Math.min(1, was ? speed / was : 1);
  // The bend goes on: half the turn from one half of the look-back to the other.
  const turn = Math.atan2(before[0] * now[1] - before[1] * now[0], before[0] * now[0] + before[1] * now[1]) * Math.min(1, reach / LOOK) * 1.2;
  const c = Math.cos(turn), s = Math.sin(turn);
  return [samples[end] + (now[0] * c - now[1] * s) * reach, samples[end + 1] + (now[0] * s + now[1] * c) * reach];
}
