/**
 * The Animations module's payload (a pack: web/vite.config.ts), loaded by ../motion.ts when Motion is Lively. A page
 * rises into place, what opens eases in (animations.css), and the marker of where you are slides from the old item to
 * the new one, which is all this script does. Only `transform` and `opacity` move, nothing blocks input, and
 * everything stops with Motion off (the setting or the system's).
 */
import "./animations.css";

const GLIDE = "cubic-bezier(0.16, 1, 0.3, 1)";
const root = document.documentElement;
const still = () => root.dataset.motion === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Calls `apply` with values from 0 to 1 over `ms`, easing out; returns a function that stops it where it is. */
export function tween(ms: number, apply: (progress: number) => void): () => void {
  const started = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const progress = Math.min(1, (now - started) / ms);
    apply(1 - (1 - progress) ** 3);
    if (progress < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

const RAILS = 'nav, [role="group"], [role="tablist"]';
const ACTIVE = '.choice:is([aria-current="page"], [aria-current="true"], [aria-pressed="true"], [aria-selected="true"])';
/** The strip an active item belongs to, as something that stays the same when a page is drawn again. */
const railOf = (item: Element) => item.closest("nav, [role='tablist']")?.getAttribute("aria-label") ?? "";

let stop: (() => void) | null = null;

export function start(): void {
  if (stop) return;
  let marks = new Map<string, DOMRect>();
  /** Where the markers are just before a press or a key moves them. */
  const remember = () => {
    marks = new Map();
    for (const item of document.querySelectorAll(ACTIVE)) {
      const rect = item.getBoundingClientRect();
      if (rect.width && railOf(item)) marks.set(railOf(item), rect);
    }
  };
  const slide = (from: DOMRect, to: HTMLElement) => {
    const rail = to.closest<HTMLElement>(RAILS);
    const rect = to.getBoundingClientRect();
    if (!rail || !rect.width || (Math.abs(from.left - rect.left) < 2 && Math.abs(from.top - rect.top) < 2)) return;
    const base = rail.getBoundingClientRect();
    const pill = Object.assign(document.createElement("i"), { className: "anim-pill" });
    Object.assign(pill.style, {
      left: `${rect.left - base.left - rail.clientLeft + rail.scrollLeft}px`, top: `${rect.top - base.top - rail.clientTop + rail.scrollTop}px`,
      width: `${rect.width}px`, height: `${rect.height}px`, background: getComputedStyle(to).background, borderRadius: getComputedStyle(to).borderRadius,
    });
    rail.classList.add("anim-rail");
    to.classList.add("anim-bare");
    rail.append(pill);
    pill.animate([
      { transform: `translate(${from.left - rect.left}px, ${from.top - rect.top}px) scale(${from.width / rect.width}, ${from.height / rect.height})` },
      { transform: "none" },
    ], { duration: 320, easing: GLIDE }).finished.finally(() => {
      pill.remove();
      to.classList.remove("anim-bare");
      rail.classList.remove("anim-rail");
    });
  };
  const observer = new MutationObserver((records) => {
    if (still()) return;
    for (const { target } of records) {
      if (!(target instanceof HTMLElement) || !target.matches(ACTIVE)) continue;
      const from = marks.get(railOf(target));
      marks.delete(railOf(target));
      if (from) slide(from, target);
    }
  });
  observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-current", "aria-pressed", "aria-selected"] });
  const events = ["pointerdown", "keydown"] as const;
  for (const name of events) document.addEventListener(name, remember, { capture: true, passive: true });
  stop = () => {
    observer.disconnect();
    for (const name of events) document.removeEventListener(name, remember, { capture: true });
    for (const pill of document.querySelectorAll(".anim-pill")) pill.remove();
    stop = null;
  };
}

export function end(): void {
  stop?.();
}
