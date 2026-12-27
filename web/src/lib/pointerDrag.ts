import { perFrame } from "./pace.ts";

/** Pointer drags onto drop zones marked with `data-drop="<zone>"`. */

export type DragHandlers = {
  /** The pointer moved past the threshold; the drag is live. */
  start?: (x: number, y: number) => void;
  /** Client coordinates plus the `data-drop` zone under the pointer, once a picture. */
  move?: (x: number, y: number, zone: string | null) => void;
  drop: (zone: string | null, x: number, y: number) => void;
  /** Released without dragging. */
  click?: () => void;
  /** Escape during a live drag. */
  cancel?: () => void;
};

function zoneAt(x: number, y: number): string | null {
  return document.elementFromPoint(x, y)?.closest("[data-drop]")?.getAttribute("data-drop") ?? null;
}

/**
 * The desktop app's engine (WebKitGTK) sends no `pointerdown` for the first press after something was dragged inside the
 * page (a link, whatever is `draggable`). It is made from that press's `mousedown`, so the press is not lost.
 */
export function mendPress(): void {
  let missing = false;
  window.addEventListener("dragstart", () => (missing = true), true);
  window.addEventListener("pointerdown", () => (missing = false), true);
  window.addEventListener("mousedown", (event) => {
    if (!missing) return;
    const { clientX, clientY, screenX, screenY, button, buttons, ctrlKey, shiftKey, altKey, metaKey } = event;
    event.target!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: "mouse", isPrimary: true,
      clientX, clientY, screenX, screenY, button, buttons, ctrlKey, shiftKey, altKey, metaKey }));
  }, true);
}

/** Follows one pointer press. Drag ghosts must be `pointer-events: none` so zones stay hit-testable. */
export function beginDrag(event: PointerEvent, handlers: DragHandlers): void {
  if (event.button !== 0) return;
  const sx = event.clientX;
  const sy = event.clientY;
  let active = false;
  const follow = perFrame((x: number, y: number) => handlers.move?.(x, y, zoneAt(x, y)));
  const move = (ev: PointerEvent) => {
    if (!active) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      active = true;
      handlers.start?.(ev.clientX, ev.clientY);
    }
    ev.preventDefault();
    follow(ev.clientX, ev.clientY);
  };
  const up = (ev: PointerEvent) => {
    follow.flush();
    cleanup();
    if (active) handlers.drop(zoneAt(ev.clientX, ev.clientY), ev.clientX, ev.clientY);
    else handlers.click?.();
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    cleanup();
    if (active) handlers.cancel?.();
  };
  const cleanup = () => {
    follow.stop();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    window.removeEventListener("keydown", key, true);
  };
  window.addEventListener("pointermove", move, { passive: false });
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  window.addEventListener("keydown", key, true);
}
