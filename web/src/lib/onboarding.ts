import type { ModuleId } from "./api";
import type { View } from "./workspace";

export interface AccountState {
  configured: boolean;
  identity: { sub: string; email: string; name: string } | null;
  onboarding: { welcome_completed: boolean; tutorial_completed: boolean };
}
export interface TutorialStep {
  id: string;
  title: string;
  text: string;
  /** A key worth knowing; "" on a phone, which has none. */
  tip: string;
  view: View;
  /** What the step points at; the first match on screen counts. */
  selector: string;
  /** It is in the sidebar, which comes out for it. */
  sidebar?: boolean;
}

/** The first-run tour: one step for each thing the window is made of. A phone has a bar at its foot for a sidebar, and no next step beside it. */
export function tutorialSteps(enabled: ModuleId[], phone = false): TutorialStep[] {
  const steps: (TutorialStep | false)[] = [
    phone
      ? { id: "places", title: "Get around from here", text: "More opens every place, search and Settings.", tip: "", view: "today", selector: ".phone-bar" }
      : { id: "places", title: "Everything is on the left", text: "Go to the left edge and it comes; leave it and it goes.", tip: "[ keeps it beside the page. Ctrl + K finds anything.", view: "today", selector: ".places", sidebar: true },
    { id: "line", title: "One line", text: "Just type. It finds things, keeps a note, puts “gym tue 9am” into the calendar or asks Rika.",
      tip: phone ? "" : "The grey word says which. Tab takes another.", view: "today", selector: ".home .line" },
    { id: "rika", title: "Rika", text: "Press her and ask. She adds tasks and events and opens pages; anything that leaves this computer waits for your yes.",
      tip: phone ? "" : "Ctrl + R brings her up on any page.", view: "today", selector: ".home .cat" },
    enabled.includes("workspace") && !phone && { id: "next", title: "What's next", text: "The one thing to do now. Press its words for what follows, or to start a focus.",
      tip: "It becomes the timer while you focus.", view: "today", selector: ".next", sidebar: true },
    { id: "modes", title: "Modes", text: "One for class, one for work: each tells you other things here. + adds one.",
      tip: phone ? "" : "Ctrl + Shift + M shows every mode.", view: "today", selector: ".home nav" },
    { id: "modules", title: "Modules", text: "Turn off what you don't use. Its data stays.",
      tip: phone ? "" : "Settings is at the foot of the sidebar.", view: "settings", selector: '[data-tutorial="modules"]' },
  ];
  return steps.filter((step) => step !== false);
}

export type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };
const EDGE = 16;
const GAP = 14;

/** The part of a target that is on screen (inside `clip`, what it scrolls in), with a little air around it; null when hardly any of it is. */
export function spotlight(target: Box, view: Size, clip: Box = { left: 0, top: 0, ...view }): Box | null {
  const left = Math.max(target.left, clip.left, 0), top = Math.max(target.top, clip.top, 0);
  const right = Math.min(target.left + target.width, clip.left + clip.width, view.width), bottom = Math.min(target.top + target.height, clip.top + clip.height, view.height);
  if (right - left < 20 || bottom - top < 20) return null;
  const x = Math.max(4, left - 6), y = Math.max(4, top - 6);
  return { left: x, top: y, width: Math.min(view.width - 4, right + 6) - x, height: Math.min(view.height - 4, bottom + 6) - y };
}

/** Where the tour's card stands: right of what it points at, else below, above or left of it, else over its foot. Always whole on screen. */
export function cardSpot(target: Box | null, card: Size, view: Size): { left: number; top: number } {
  const within = (value: number, size: number, room: number) => Math.max(EDGE, Math.min(value, room - size - EDGE));
  if (!target) return { left: (view.width - card.width) / 2, top: (view.height - card.height) / 2 };
  const right = target.left + target.width + GAP, below = target.top + target.height + GAP;
  const besideTop = within(target.top, card.height, view.height), alongLeft = within(target.left + (target.width - card.width) / 2, card.width, view.width);
  if (right + card.width + EDGE <= view.width) return { left: right, top: besideTop };
  if (below + card.height + EDGE <= view.height) return { left: alongLeft, top: below };
  if (target.top - GAP - card.height >= EDGE) return { left: alongLeft, top: target.top - GAP - card.height };
  if (target.left - GAP - card.width >= EDGE) return { left: target.left - GAP - card.width, top: besideTop };
  return { left: alongLeft, top: view.height - card.height - EDGE };
}
