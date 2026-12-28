/**
 * The pen of the desktop app on Linux. WebKitGTK calls it a mouse and leaves out how hard, how slanted, which end and which
 * button; the app hands those over itself (desktop/src/pen.rs), every sample of them. On a surface marked `data-ink` they
 * (`data-ink="text"` where the surface is written text) they
 * become the pointer events a pen gives in any other browser, and the mouse's double is kept from the page. Everywhere else
 * the pen goes on as a mouse, so it still presses buttons and picks up what can be dragged.
 */
export type PenSample = [time: number, x: number, y: number, pressure: number, tiltX: number, tiltY: number, buttons: number];
/** A sample of only a time: the pen has left. */
type Given = { width: number; samples: (PenSample | [number])[] };
export const SURFACE = "[data-ink]";
const TIP = 1, BARREL = 2, UPPER = 4, ERASER = 32, CONTACT = TIP | ERASER;
/** Not a number the engine gives a pointer of its own. */
export const PEN_ID = 4399;
/** Inside a surface, still the engine's: pressed, or typed in. Where the pen writes on the words themselves, only what is pressed (`data-blank`: a button that is empty page). */
export const PRESSED = "input, select, button:not([data-blank]), audio, video";
const TYPED = "textarea, a, [contenteditable='true']";

function surfaceAt(element: Element | null) {
  const surface = element?.closest(SURFACE);
  return !surface || element!.closest(PRESSED) || (surface.getAttribute("data-ink") !== "text" && element!.closest(TYPED)) ? null : surface;
}
/** What is pressed, as Pointer Events count it: with a button held on the barrel that one alone, not the tip. */
const pressed = (buttons: number) => (buttons & ERASER ? ERASER : buttons & BARREL ? BARREL : buttons & UPPER ? UPPER : buttons & TIP);
const numberOf = (buttons: number) => ({ [TIP]: 0, [BARREL]: 2, [UPPER]: 1, [ERASER]: 5 })[pressed(buttons)] ?? -1;

/** The time the pen was there, not the time the page heard of it; and its tilt, which WebKit's constructor turns into 90° (2.54). */
const told = (event: PointerEvent, timeStamp: number, tiltX: number, tiltY: number) =>
  Object.defineProperties(event, { timeStamp: { value: timeStamp }, tiltX: { value: Math.round(tiltX) }, tiltY: { value: Math.round(tiltY) } });

export function takePen(root: Window & typeof globalThis = window): () => void {
  let near = false, over: Element | null = null, held = 0, clock = Infinity;
  /** What was pressed, and the surface it is on; `null` for one that is the engine's. */
  let target: Element | null = null, surface: Element | null = null;
  let keys = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };

  const send = (on: Element, type: string, [time, x, y, pressure, tiltX, tiltY, buttons]: PenSample, button: number, more: PointerEventInit = {}) => {
    const event = told(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: PEN_ID, pointerType: "pen", isPrimary: true, view: root,
      clientX: x, clientY: y, pressure: buttons & CONTACT ? pressure : 0, button,
      buttons: buttons & CONTACT ? pressed(buttons) : buttons & (BARREL | UPPER), ...keys, ...more }), time + clock, tiltX, tiltY);
    if (on.isConnected || !surface) on.dispatchEvent(event); else surface.dispatchEvent(event);
    return event;
  };
  const leave = (sample: PenSample) => {
    if (!over) return;
    send(over, "pointerout", sample, -1);
    send(over, "pointerleave", sample, -1, { bubbles: false });
    over = null;
  };
  /** Moves of one press, or of none, go as one event with all of them in it. */
  const move = (samples: PenSample[]) => {
    if (!samples.length) return;
    const last = samples[samples.length - 1], here = target ?? root.document.elementFromPoint(last[1], last[2]);
    if (!target && held & CONTACT) return;
    const on = target ? surface : surfaceAt(here);
    if (on !== over) { leave(last); if (on) send(on, "pointerover", last, -1); over = on; }
    if (!here || !on) return;
    const coalescedEvents = samples.map(([time, x, y, pressure, tiltX, tiltY, buttons]) => told(new PointerEvent("pointermove", { pointerId: PEN_ID, pointerType: "pen",
      clientX: x, clientY: y, pressure: buttons & CONTACT ? pressure : 0, button: -1, buttons: pressed(buttons) }), time + clock, tiltX, tiltY));
    send(here, "pointermove", last, -1, { coalescedEvents });
  };
  const given = (event: Event) => {
    const { width, samples } = (event as CustomEvent<Given>).detail, scale = width ? root.innerWidth / width : 1;
    // The pen's clock and the page's run alike; the quickest delivery so far says how far they are apart.
    clock = Math.min(clock, performance.now() - samples[samples.length - 1][0]);
    let moves: PenSample[] = [];
    for (const raw of samples) {
      if (raw.length === 1) {
        move(moves);
        moves = [];
        const gone: PenSample = [raw[0], 0, 0, 0, 0, 0, 0];
        if (target) send(target, "pointercancel", gone, -1);
        leave(gone);
        near = false;
        target = surface = null;
        held = 0;
        continue;
      }
      const sample: PenSample = [raw[0], raw[1] * scale, raw[2] * scale, raw[3], raw[4], raw[5], raw[6]];
      near = true;
      const was = held & CONTACT, is = sample[6] & CONTACT;
      if (!was === !is) {
        // A button that is pressed or let go is an event of its own.
        if (held !== sample[6]) { move(moves); moves = []; }
        held = sample[6];
        moves.push(sample);
        continue;
      }
      move(moves);
      moves = [];
      if (is) {
        held = sample[6];
        const at = root.document.elementFromPoint(sample[1], sample[2]);
        surface = surfaceAt(at);
        target = surface && at;
        if (target) { over = surface; send(target, "pointerdown", sample, numberOf(sample[6])); }
      } else {
        const on = target;
        if (on) send(on, "pointerup", sample, numberOf(held));
        held = sample[6];
        target = surface = null;
      }
    }
    move(moves);
  };
  /** The mouse's double of what the pen does on a surface. */
  const double = (event: Event) => {
    const mouse = event as PointerEvent;
    if (!near || !event.isTrusted || (event instanceof PointerEvent && event.pointerType !== "mouse" && event.type.startsWith("pointer"))) return;
    keys = { ctrlKey: mouse.ctrlKey, shiftKey: mouse.shiftKey, altKey: mouse.altKey, metaKey: mouse.metaKey };
    if (held & CONTACT ? !surface : !(event.target instanceof Element && surfaceAt(event.target))) return;
    event.stopImmediatePropagation();
    if (event.cancelable) event.preventDefault();
  };
  const doubled = ["pointerdown", "pointermove", "pointerup", "pointerover", "pointerout", "pointercancel", "mousedown", "mouseup", "contextmenu", "auxclick"];
  root.addEventListener("kitty:pen", given);
  for (const type of doubled) root.addEventListener(type, double, true);
  return () => {
    root.removeEventListener("kitty:pen", given);
    for (const type of doubled) root.removeEventListener(type, double, true);
  };
}
