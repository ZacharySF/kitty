/**
 * Calls `draw` `fps` times a second on the beat of the clock on the wall, which the page and its workers share: what the
 * sky changes in one beat then lands in one frame, and the window is put together once for all of it. Returns the end.
 */
export function onBeat(fps: number, draw: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    timer = setTimeout(() => {
      draw();
      wait();
    }, 1000 / fps - (Date.now() % (1000 / fps)));
  };
  wait();
  return () => clearTimeout(timer);
}
