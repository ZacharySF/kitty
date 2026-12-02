import { api } from "../../../api";
import { isSlot } from "../../../calendar/palette";
import type { CalendarEvent } from "./time";

/**
 * The calendar's events over a span of days, read as This week reads them (`/api/calendar`
 * in the browser's time zone), for the clock and week looks. `span` gives the span's first
 * local midnight and its length in days; a new span or a new `revision` reads again, and an
 * answer to an older read is dropped. Call while a component initialises.
 */
export function calendarSpan(span: () => { from: number; days: number }, revision: () => unknown) {
  const state = $state({ events: null as CalendarEvent[] | null, colors: new Map<string, string>(), from: 0, error: "" });
  let serial = 0;
  $effect(() => {
    void revision();
    const { from, days } = span();
    const to = new Date(from);
    to.setDate(to.getDate() + days);
    const mine = ++serial;
    api<{ events: CalendarEvent[]; calendars: { id: string; color: string }[] }>(`/calendar?${new URLSearchParams({
      start: new Date(from).toISOString(),
      end: to.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    })}`)
      .then((result) => {
        if (mine !== serial) return;
        state.events = result.events;
        // A calendar on one of the theme's six colours takes the matching tile colour; a picked colour stays as it is.
        state.colors = new Map(result.calendars.map((calendar) => [calendar.id, isSlot(calendar.color) ? `var(--tile-${calendar.color.slice(1)})` : calendar.color]));
        state.from = from;
        state.error = "";
      })
      .catch((cause) => {
        if (mine === serial) state.error = (cause as Error).message;
      });
  });
  return state;
}

/** An event's calendar colour, the tile's own colour when its calendar has none. */
export const colorOf = (colors: Map<string, string>, event: CalendarEvent) => colors.get(event.calendar_id) ?? "var(--tile-accent)";

/**
 * The time now, as `$state`, moving on each minute (a few milliseconds after it turns), so a
 * clock costs nothing between. Call while a component initialises.
 */
export function minuteClock() {
  const clock = $state({ now: Date.now() });
  $effect(() => {
    let timer = 0;
    const tick = () => {
      clock.now = Date.now();
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    tick();
    return () => window.clearTimeout(timer);
  });
  return clock;
}
