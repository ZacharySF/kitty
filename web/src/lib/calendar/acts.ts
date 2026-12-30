import type { CalendarEvent, CalendarTask } from "./types";

/** What can be done with a thing on any view, by the name it goes by (`eventKey`, `taskKey`). */
export type Acts = {
  /** The selected one. */
  picked: string | null;
  event: (of: string) => CalendarEvent | undefined;
  task: (of: string) => CalendarTask | undefined;
  /** Its times in full, for what a screen reader says. */
  times: (event: CalendarEvent) => string;
  /** A read-only calendar's event: it is neither moved nor deleted. */
  locked: (event: CalendarEvent) => boolean;
  /** A press: it is selected and its editor opens. */
  open: (of: string, click: MouseEvent) => void;
  tick: (task: CalendarTask) => void;
  remove: (of: string) => void;
};
