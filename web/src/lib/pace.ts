/** What follows the pointer, at the pace of the screen. */

/**
 * `run` once a picture, with the newest values it was called with: a mouse moves several times a picture (WebKit hands a
 * page every move, and lays the page out to say what is under each), and only the last can be seen. Letting go, `flush`
 * runs a move still waiting at once; `stop` forgets it.
 */
export function perFrame<A extends unknown[]>(run: (...given: A) => void) {
  let waiting = 0;
  let newest: A;
  const step = () => {
    waiting = 0;
    run(...newest);
  };
  const follow = (...given: A) => {
    newest = given;
    waiting ||= requestAnimationFrame(step);
  };
  const stop = () => {
    cancelAnimationFrame(waiting);
    waiting = 0;
  };
  const flush = () => {
    if (!waiting) return;
    cancelAnimationFrame(waiting);
    step();
  };
  return Object.assign(follow, { flush, stop });
}

/** Pictures come 16 ms apart; one that took this long, in ms, was late. */
const LATE = 25;
/** The hand rests once the pointer has stood still this long, in ms. */
const REST = 120;

/**
 * For what stands beside a dragged divider, once a picture. The divider is always where the pointer is, but a long page can
 * take longer to lay out than a picture lasts. So `lay` runs at every step while pictures come in time; once one was late,
 * `hold` runs instead, and `lay` where the hand rests or lets go (`settle`).
 */
export function keepUp(lay: () => void, hold = () => {}) {
  let quick = true;
  let rest: ReturnType<typeof setTimeout> | undefined;
  const timed = () => {
    const began = performance.now();
    lay();
    requestAnimationFrame(() => (quick = performance.now() - began < LATE));
  };
  const rested = perFrame(timed);
  const stop = () => {
    clearTimeout(rest);
    rested.stop();
  };
  const step = () => {
    stop();
    if (quick) return timed();
    hold();
    rest = setTimeout(rested, REST);
  };
  const settle = () => {
    stop();
    lay();
  };
  return Object.assign(step, { settle, stop });
}
