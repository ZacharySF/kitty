/**
 * When a class begins its page comes by itself, the first time rika! is in front of him: he opens it, comes back to its window,
 * the laptop wakes up, or it stood open and he did nothing in it for a minute. What may keep it away is meeting.ts's to say.
 */
import { api } from "../api";
import { hearing } from "../ink/hearing.svelte";
import { focusContext } from "../panelFullscreen";
import { rika } from "../rika/session.svelte";
import { upNext } from "../upNext.svelte";
import { mayCome, meetingAt, type Meeting } from "./meeting";

/** How often it is looked, and how long nothing ran when the laptop slept, in ms. */
const LOOKS = 5000, SLEPT = 30_000;
/** What is open over a page, or picked on it, wherever it is. */
const OPEN = 'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], :popover-open, [data-kitty-escape], .selection-actions, .slip, .side.out';
function occupied(): boolean {
  if (hearing.page !== null || rika.listening || (rika.dock.open && !rika.dock.side) || document.getSelection()?.isCollapsed === false) return true;
  return [...document.querySelectorAll(OPEN)].some((one) => one.getClientRects().length > 0);
}
const current = (): Meeting | null => (upNext.sources.calendar ? meetingAt(upNext.sources.calendar, Date.now()) : null);
/** Whether this is the first time for this meeting, on this computer. */
export const firstTime = async (meeting: Meeting) => (await api<{ first: boolean }>("/notes/begun", { meeting: meeting.key })).first;

/** `busy`: what the page on screen says of itself; `show` brings the meeting's page. Answers with what stops it. */
export function watchClasses({ show, busy }: { show: (meeting: Meeting) => Promise<unknown>; busy: () => boolean }): () => void {
  const release = upNext.use();
  let touched = Date.now(), wrote = 0, typed = 0, ran = Date.now(), x = -1, y = -1, working = false, done = "";
  const free = (just: boolean) => mayCome({ now: Date.now(), just, touched, wrote, typed, busy: occupied() || busy(), here: !document.hidden && document.hasFocus() });
  async function consider(just: boolean) {
    if (working || (upNext.loaded && (!current() || current()!.key === done)) || !free(just)) return;
    working = true;
    try {
      // As the calendar is now: a meeting may have been called off meanwhile.
      await upNext.load();
      const meeting = current();
      if (!meeting || meeting.key === done || !free(just)) return;
      const first = await firstTime(meeting);
      done = meeting.key;
      if (first) await show(meeting);
    } catch { /* It is looked again. */ } finally { working = false; }
  }
  const pen = (event: Event) => (event instanceof PointerEvent && event.pointerType === "pen") || (event.target instanceof Element && !!event.target.closest("[data-ink]"));
  const down = (event: Event) => { touched = Date.now(); if (pen(event)) wrote = touched; };
  const move = (event: PointerEvent) => {
    // What moves under a pointer that lies still tells of it, too.
    if (event.clientX === x && event.clientY === y) return;
    [x, y] = [event.clientX, event.clientY];
    touched = Date.now();
    if (event.buttons && pen(event)) wrote = touched;
  };
  const key = (event: KeyboardEvent) => { touched = Date.now(); if (focusContext(event.target) !== "other") typed = touched; };
  const turn = () => { touched = Date.now(); };
  const came = () => { if (!document.hidden) void consider(true); };
  const timer = setInterval(() => {
    const slept = Date.now() - ran > SLEPT;
    ran = Date.now();
    void consider(slept);
  }, LOOKS);
  const heard = { capture: true, passive: true };
  window.addEventListener("pointerdown", down, heard);
  window.addEventListener("pointerup", down, heard);
  window.addEventListener("pointermove", move, heard);
  window.addEventListener("keydown", key, heard);
  window.addEventListener("wheel", turn, heard);
  window.addEventListener("focus", came);
  document.addEventListener("visibilitychange", came);
  void consider(true);
  return () => {
    release();
    clearInterval(timer);
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointerup", down, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("wheel", turn, true);
    window.removeEventListener("focus", came);
    document.removeEventListener("visibilitychange", came);
  };
}
