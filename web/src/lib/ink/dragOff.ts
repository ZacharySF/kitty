/** Something that lies over the page and can be pulled onto it: it follows the pen, and stays where it is let go, or goes back. */
export type Pulled = { move: (dx: number, dy: number) => void; /** Far enough from where it was. */ drop: (dx: number, dy: number) => void };
/** Nearer than this it was only touched, in px. */
const FAR = 24;
export function pullable(node: HTMLElement, options: Pulled) {
  let from: [number, number] | null = null;
  const at = (event: PointerEvent): [number, number] => [event.clientX - from![0], event.clientY - from![1]];
  const down = (event: PointerEvent) => {
    if (event.button) return;
    event.preventDefault();
    event.stopPropagation();
    from = [event.clientX, event.clientY];
    try { node.setPointerCapture(event.pointerId); } catch { /* Moves outside of it are missed. */ }
  };
  const move = (event: PointerEvent) => { if (from) options.move(...at(event)); };
  const up = (event: PointerEvent) => {
    if (!from) return;
    const [dx, dy] = event.type === "pointerup" ? at(event) : [0, 0];
    from = null;
    if (Math.hypot(dx, dy) < FAR) options.move(0, 0); else options.drop(dx, dy);
  };
  const on: [keyof HTMLElementEventMap, (event: PointerEvent) => void][] = [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up]];
  for (const [type, run] of on) node.addEventListener(type, run as EventListener);
  return { update(next: Pulled) { options = next; }, destroy() { for (const [type, run] of on) node.removeEventListener(type, run as EventListener); } };
}
