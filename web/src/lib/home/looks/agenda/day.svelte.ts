import { api } from "../../../api";
import { itemPaint, type Subject } from "../../../calendar/palette";
import { midnight, type DayEvent, type DaySplit } from "./time";

/** What `/calendar` answers for a day, as far as the Today looks read it. */
type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  calendar_id: string;
  location: string;
  url?: string;
  color?: string | null;
  subject_id?: number | null;
};
type Answer = { events: CalendarEvent[]; calendars: { id: string; color: string; subject_id?: number | null }[]; subjects?: Subject[] };

/** Today's calendar, live, as the Today looks read it. */
export interface TodayAgenda extends DaySplit {
  /** Null until the first answer. */
  readonly events: DayEvent[] | null;
  readonly error: string;
  readonly now: number;
  /** Today's midnight. */
  readonly today: number;
  /** Timed events, earliest first. */
  readonly timed: DayEvent[];
  /** Where a now-line goes in `timed`: before the first event that has not started. */
  readonly lineAt: number;
  /** The event under way, if any. */
  readonly live: DayEvent | null;
  /** The first event that has not started. */
  readonly next: DayEvent | null;
  /** Tomorrow's first timed event, read once nothing is left today. */
  readonly tomorrow: DayEvent | null;
}

/** The events of the day from `day` (a midnight), as the shipping agenda asks for them. */
async function fetchDay(day: number): Promise<DayEvent[]> {
  const end = new Date(day);
  end.setDate(end.getDate() + 1);
  const query = new URLSearchParams({
    start: new Date(day).toISOString(),
    end: end.toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });
  const data = await api<Answer>(`/calendar?${query}`);
  return data.events.map((event) => ({
    id: event.id,
    title: event.title,
    location: event.location ?? "",
    url: event.url ?? "",
    allDay: event.all_day,
    from: Date.parse(event.start),
    to: Date.parse(event.end),
    color: itemPaint(event, data.calendars, data.subjects ?? []).color,
  }));
}

/**
 * Today's calendar for a Today look, read as the shipping agenda (TodayAgenda.svelte) reads it:
 * the day's events again whenever `revision` moves or the day turns, and the time every 15s.
 * Once nothing is left today it also reads tomorrow, for its first event.
 * Call during a component's setup: it owns effects.
 */
export function todayAgenda(revision: () => number | undefined): TodayAgenda {
  let events = $state<DayEvent[] | null>(null);
  let error = $state("");
  let now = $state(Date.now());
  let tomorrow = $state<DayEvent | null>(null);

  const today = $derived(midnight(now));
  const allDay = $derived((events ?? []).filter((event) => event.allDay));
  const timed = $derived((events ?? []).filter((event) => !event.allDay).sort((a, b) => a.from - b.from));
  const lineAt = $derived.by(() => {
    const index = timed.findIndex((event) => event.from > now);
    return index < 0 ? timed.length : index;
  });
  const upcoming = $derived(timed.filter((event) => event.to > now));
  const past = $derived(timed.filter((event) => event.to <= now));
  const live = $derived(timed.find((event) => event.from <= now && now < event.to) ?? null);
  const done = $derived(events !== null && !upcoming.length);

  let request = 0;
  async function load(day: number) {
    const serial = ++request;
    try {
      const read = await fetchDay(day);
      if (serial !== request) return;
      events = read;
      error = "";
    } catch (cause) {
      if (serial === request) error = (cause as Error).message;
    }
  }
  let ahead = 0;
  async function loadTomorrow(day: number) {
    const serial = ++ahead;
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    try {
      const read = await fetchDay(next.getTime());
      if (serial !== ahead) return;
      tomorrow = read.filter((event) => !event.allDay && event.from >= next.getTime()).sort((a, b) => a.from - b.from)[0] ?? null;
    } catch {
      if (serial === ahead) tomorrow = null;
    }
  }

  $effect(() => {
    void revision();
    void load(today);
  });
  $effect(() => {
    void revision();
    if (done) void loadTomorrow(today);
    else {
      ahead++;
      tomorrow = null;
    }
  });
  $effect(() => {
    const timer = window.setInterval(() => (now = Date.now()), 15_000);
    return () => window.clearInterval(timer);
  });

  return {
    get events() { return events; },
    get error() { return error; },
    get now() { return now; },
    get today() { return today; },
    get allDay() { return allDay; },
    get timed() { return timed; },
    get lineAt() { return lineAt; },
    get upcoming() { return upcoming; },
    get past() { return past; },
    get live() { return live; },
    get next() { return timed[lineAt] ?? null; },
    get tomorrow() { return tomorrow; },
  };
}
