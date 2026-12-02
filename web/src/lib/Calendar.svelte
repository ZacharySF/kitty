<script lang="ts">
  import { onMount, untrack, tick } from "svelte";
  import { Button } from "@nunera/bracket";
  import Icon from "./Icon.svelte";
  import { api, safeUrl, type TaskRecord } from "./api";
  import TaskMapAction from "./TaskMapAction.svelte";
  import CalendarDateTime from "./CalendarDateTime.svelte";
  import { useWorkspaceContext } from "./workspaceContext.svelte";
  import { currentTheme, THEME_EVENT } from "./themes";
  import { getTheme } from "./themes/catalog";
  import { calendarPaint, itemPaint, nextSlot, subjectOf, type Subject } from "./calendar/palette";
  import ColorField from "./calendar/ColorField.svelte";
  import RangeBar, { VIEWS, type CalendarView } from "./calendar/RangeBar.svelte";
  import YearHeatmap from "./calendar/YearHeatmap.svelte";
  import MiniMonth from "./calendar/MiniMonth.svelte";
  import DayPlan from "./calendar/DayPlan.svelte";
  import { nextFreeGap, PLAN_END, PLAN_LENGTH, PLAN_START } from "./calendar/plan";
  import { addDays, clock12, dateAt, dayLoad, localInput, placeTimed, shiftWall, slot, span12, wallParts, weekStart,
    type TimedPlacement } from "./calendar/dates";
  import EditDrawer from "./ui/EditDrawer.svelte";
  import Select from "./ui/Select.svelte";
  import Popover from "./ui/Popover.svelte";
  import OverflowMenu, { type OverflowItem } from "./ui/OverflowMenu.svelte";
  import FullscreenButton from "./ui/FullscreenButton.svelte";
  import ToastStack from "./ui/ToastStack.svelte";
  import CalendarQuickAdd from "./calendar/CalendarQuickAdd.svelte";
  import { wallAt, type QuickKind, type QuickPlan, type QuickSlot } from "./calendar/quickAdd";
  import QuickUnderstood from "./calendar/QuickUnderstood.svelte";
  import { parseQuickEvent, type QuickEvent } from "./calendar/quickParse";
  import { notifier } from "./notifications.svelte";
  import AskRika from "./rika/AskRika.svelte";
  import { useFocus } from "./rika/focus.svelte";
  import CalendarIntegrations from "./calendar/CalendarIntegrations.svelte";
  import EventDelete from "./calendar/EventDelete.svelte";
  import { deleteBody, deleteTarget, eventKey, lockedCalendars } from "./calendar/eventDelete";
  import type { Cal, CalendarEvent as Event } from "./calendar/types";
  let { revision = 0, demo = false, active = true }: {
    revision?: number; demo?: boolean; active?: boolean;
  } = $props();
  const pane = useWorkspaceContext();
  const isActive = $derived(active && pane.active);
  type Task = {
    id?: string;
    revision?: number;
    title: string;
    description: string;
    due: string;
    timezone: string;
    priority: string;
    status: string;
    tags: string[];
    project: string;
    subject_id?: number | null;
    calendar_id: string;
    repeat_frequency: string;
    repeat_interval: number;
    repeat_until: string;
    next_task?: Task | null;
    undo_id?: number;
  };
  type Snapshot = {
    calendars: Cal[];
    events: Event[];
    tasks: Task[];
    subjects: Subject[];
    activity: Record<string, number | string>[];
    conflicts: {
      event_id: string;
      with: string[];
      start: string;
      end: string;
    }[];
    free: { start: string; end: string }[];
  };
  let data = $state<Snapshot>({
    calendars: [],
    events: [],
    tasks: [],
    subjects: [],
    activity: [],
    conflicts: [],
    free: [],
  });
  let view = $state<CalendarView>("week");
  /** The calendar's pages, opened from the title; each has an address, `#calendar/<slug>`. */
  const SECTIONS = [
    { id: "calendar", label: "Calendar", slug: "" },
    { id: "tasks", label: "Tasks", slug: "tasks" },
    { id: "activity", label: "Activity", slug: "activity" },
    { id: "availability", label: "Availability", slug: "availability" },
    { id: "integrations", label: "Imports & Google", slug: "imports" },
  ] as const;
  type Section = (typeof SECTIONS)[number]["id"];
  const isSection = (value: unknown): value is Section => SECTIONS.some((s) => s.id === value);
  /** The page a hash names: `undefined` when it is another view, `null` for bare `#calendar`. */
  function sectionIn(hash: string): Section | null | undefined {
    const [name, slug] = hash.slice(1).split("/");
    if (name !== "calendar") return undefined;
    return SECTIONS.find((s) => s.slug && s.slug === slug)?.id ?? null;
  }
  let section = $state<Section>(untrack(() => (pane.active && sectionIn(location.hash)) || "calendar"));
  const sectionLabel = $derived(SECTIONS.find((s) => s.id === section)?.label ?? "Calendar");
  let pagesOpen = $state(false);
  /** Opens a page and records it, so Back returns to the previous one. */
  function showSection(next: Section) {
    const slug = SECTIONS.find((s) => s.id === next)?.slug;
    const hash = slug ? `#calendar/${slug}` : "#calendar";
    if (pane.active && location.hash !== hash) history.pushState({ ...history.state, calendarSection: next }, "", hash);
    section = next;
  }
  /** Back, Forward or a typed address; a bare `#calendar` keeps the page unless its history entry names one. */
  function followSection() {
    if (!pane.active) return;
    const named = sectionIn(location.hash);
    if (named === undefined) return;
    const remembered = history.state?.calendarSection;
    section = named ?? (isSection(remembered) ? remembered : section);
  }
  /** Arrow keys, Home and End move through the pages menu. */
  function pagesKey(event: KeyboardEvent) {
    const items = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  }
  const initialDate = new Date();
  const initialDay = `${initialDate.getFullYear()}-${String(initialDate.getMonth() + 1).padStart(2, "0")}-${String(initialDate.getDate()).padStart(2, "0")}`;
  let anchor = $state(initialDay);
  let selectedDate = $state(initialDay);
  let tz = $state(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  let search = $state("");
  let error = $state("");
  let notice = $state("");
  let loading = $state(false);
  let pending = $state(0);
  let undoId = $state<number | null>(null);
  let editor = $state<Event | null>(null);
  let originalEditor: Event | null = null;
  let editBase: Event | null = null;
  /** The event a click selected (`eventKey`): Delete or Backspace removes it; Escape or a click elsewhere lets go. */
  let pickedEvent = $state<string | null>(null);
  /** Whether the event drawer takes focus when it opens: not after a pointer click, which leaves it on the event. */
  let drawerFocus = $state(true);
  const locked = $derived(lockedCalendars(data.calendars));
  /** How long a deleted event's Undo toast stays. */
  const UNDO_MS = 8000;
  let removed = $state<{ id: number; left: number; title: string }[]>([]);
  let taskEditor = $state<Task | null>(null);
  let editScope = $state("this");
  let startInput = $state("");
  let endInput = $state("");
  let fold = $state(0);
  let foldChanged = false;
  let googleOptionsText = $state("{}");
  let attendeesText = $state("");
  let attachmentsText = $state("");
  let remindersText = $state("10");
  const reminderChips: [number, string][] = [
    [5, "5 minutes before"], [10, "10 minutes before"], [60, "1 hour before"], [1440, "1 day before"],
  ];
  const reminderList = $derived(remindersText.split(",").filter((v) => v.trim()).map(Number));
  function toggleReminder(minutes: number) {
    remindersText = (reminderList.includes(minutes)
      ? reminderList.filter((m) => m !== minutes)
      : [...reminderList, minutes].sort((a, b) => a - b)).join(",");
  }
  /** Raw title text as typed; `editor.title` holds what remains after natural-language parsing. */
  let titleDraft = $state("");
  let quick = $state<QuickEvent | null>(null);
  let exdatesText = $state("");
  let calendarEditor = $state<Partial<Cal> | null>(null);
  let rangeStart = $state<string | null>(null);
  let rangeEnd = $state<string | null>(null);
  let rangeAllDay = $state(false);
  let dragEvent: Event | null = null;
  let dragMode = "move";
  let dragTarget = $state("");
  let invalidDropTarget = $state("");
  let dragMessage = $state("");
  let suppressClickUntil = 0;
  let taskTrayOpen = $state(true);
  let calendarsOpen = $state(false);
  /** Escape in the Calendars popover hands focus back to ⋯, the control that opened it. */
  let calendarsEscaped = false;
  let moreMenu = $state<HTMLElement>();
  /**
   * The side panel (mini month, the picked day, tasks to schedule): ] folds or opens it. It starts
   * folded so the week has the room; beside a wide grid it is part of the surface and the choice is
   * remembered; on a narrow one it opens over the grid for the moment.
   */
  const SIDE_KEY = "kitty.calendar.side";
  const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
  const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* The state still applies in this session. */ } };
  let sideOpen = $state(stored(SIDE_KEY) === "1");
  let sideOver = $state(false);
  let surfaceWidth = $state(0);
  const narrow = $derived(surfaceWidth > 0 && surfaceWidth < 900);
  const sideShown = $derived(narrow ? sideOver : sideOpen);
  function toggleSide() {
    if (narrow) sideOver = !sideOver;
    else {
      sideOpen = !sideOpen;
      remember(SIDE_KEY, sideOpen ? "1" : "0");
    }
  }
  /** Month's "+N more": the picked day's whole list is in the side panel, so it opens there for now. */
  function showDay(day: string) {
    selectedDate = day;
    if (narrow) sideOver = true;
    else sideOpen = true;
  }
  const moreItems = $derived<OverflowItem[]>([
    { label: "Calendars and time zone", onselect: () => (calendarsOpen = true) },
    { label: sideShown ? "Hide side panel" : "Show side panel", kbd: "]", onselect: toggleSide },
  ]);
  /** Q20: the header's quick add; a clicked slot or range prefills its time, else the selected day. */
  let quickOpen = $state(false);
  let quickKind = $state<QuickKind>("event");
  let quickPick = $state<QuickSlot | null>(null);
  const quickSlot = $derived(quickPick ?? { start: selectedDate });
  $effect(() => {
    if (!quickOpen) quickPick = null;
  });
  // One drawer at a time: opening an event closes the task drawer and vice versa.
  $effect.pre(() => {
    if (editor) untrack(() => (taskEditor = null));
  });
  $effect.pre(() => {
    if (taskEditor) untrack(() => (editor = null));
  });
  /** Q3/Q9: saving reports to the tab's status dot instead of "saved locally" notices. */
  $effect(() => {
    if (!active) return;
    pane.setStatus(error ? { state: "failed", detail: error } : pending > 0 ? { state: "unsaved", detail: "Saving…" } : { state: "saved" });
    return () => pane.setStatus(null);
  });
  /** Open tasks without a time yet (undated or dated only); a task with a time is on the grid, so scheduled. */
  const trayTasks = $derived(data.tasks.filter((task) =>
    task.status !== "done" && task.status !== "cancelled" && (!task.due || task.due.length <= 10),
  ));
  let taskDueInput = $state("");
  let taskDueTimed = $state(false);
  function modal(node: HTMLDialogElement) {
    const previous = document.activeElement as HTMLElement | null;
    if (isActive) {
      node.showModal();
      node.querySelector<HTMLInputElement>("input:not([type=checkbox])")?.focus();
    }
    return { destroy: () => { if (isActive) previous?.focus(); } };
  }
  const statusOptions = [
    { value: "todo", label: "To do" }, { value: "doing", label: "In progress" },
    { value: "done", label: "Done" }, { value: "cancelled", label: "Cancelled" },
  ];
  const hours = Array.from({ length: 48 }, (_, i) => i);
  let focusedSlot = $state(18);
  let clock = $state(new Date().toISOString());
  /** Height of a half-hour row in px: an hour is 72px. */
  const SLOT = 36;
  /** The working day: the time grid opens with 8 AM near its top. */
  const WORK_START = 8 * 60;
  /**
   * The time grid opens on the working day (half an hour above 8 AM), not midnight. Once today is
   * under way past what that shows, it opens on now instead, with an hour and a half above it.
   */
  function scrollToNow(node: HTMLDivElement) {
    const frame = requestAnimationFrame(() => {
      const header = node.querySelector<HTMLElement>(".time-header")?.offsetHeight ?? 0;
      const shown = ((node.clientHeight - header) / SLOT) * 30;
      const start = WORK_START - 30;
      const minute = days.includes(today) && currentMinute > start + shown - 60 ? currentMinute - 90 : start;
      node.scrollTop = Math.round((Math.max(0, minute) / 30) * SLOT);
    });
    return { destroy: () => cancelAnimationFrame(frame) };
  }
  let loadCounter = 0;
  let firstDay = $derived(
    view === "month"
      ? weekStart(anchor.slice(0, 8) + "01")
      : view === "week"
        ? weekStart(anchor)
        : view === "year"
          ? anchor.slice(0, 4) + "-01-01"
          : anchor,
  );
  const dayCount = $derived(
    view === "month" ? 42
      : view === "week" ? 7
      : view === "agenda" ? 31
      : view === "year" ? (Number(anchor.slice(0, 4)) % 4 === 0 && (Number(anchor.slice(0, 4)) % 100 !== 0 || Number(anchor.slice(0, 4)) % 400 === 0) ? 366 : 365)
      : 1,
  );
  let days = $derived(Array.from({ length: dayCount }, (_, i) => addDays(firstDay, i)));
  const dateTitle = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(dateAt(day));
  const rangeHeading = $derived(
    view === "month"
      ? dateTitle(anchor, { month: "long", year: "numeric" })
      : view === "year"
        ? anchor.slice(0, 4)
        : view === "day" || view === "plan"
          ? dateTitle(anchor, { weekday: "short", month: "long", day: "numeric", year: "numeric" })
          : spanTitle(firstDay, days[days.length - 1]),
  );
  /**
   * The header's large title: the period in semibold, its year lighter after it ("Dec 2026",
   * "Nov – Dec 2026", "Dec – Jan 2026–27", "Tue, Dec 1 2026"). `rangeHeading` names the whole period.
   */
  const rangeTitle = $derived.by(() => {
    const last = days[days.length - 1] ?? firstDay;
    const [startYear, endYear] = [firstDay.slice(0, 4), last.slice(0, 4)];
    if (view === "year") return { main: endYear, year: "" };
    if (view === "month") return { main: dateTitle(anchor, { month: "long" }), year: anchor.slice(0, 4) };
    if (view === "day" || view === "plan") return { main: dateTitle(anchor, { weekday: "short", month: "short", day: "numeric" }), year: anchor.slice(0, 4) };
    const options: Intl.DateTimeFormatOptions = view === "agenda" ? { month: "short", day: "numeric" } : { month: "short" };
    const [from, to] = [dateTitle(firstDay, options), dateTitle(last, options)];
    return { main: from === to ? from : `${from} – ${to}`, year: startYear === endYear ? endYear : `${startYear}–${endYear.slice(2)}` };
  });
  useFocus(() => editor?.id
    ? { kind: "calendar_event", id: editor.id, title: editor.title || "Untitled event",
        detail: [editor.all_day ? `${editor.start.slice(0, 10)} all day` : `${editor.start} to ${editor.end}`, editor.location].filter(Boolean).join(" · ") }
    : section === "calendar" ? { kind: "calendar_range", title: rangeHeading, detail: `${view} view, ${firstDay} to ${days[days.length - 1] ?? firstDay}` } : null);
  /** "Nov 9 – 15, 2026", naming the month and the year again only where they change. */
  function spanTitle(from: string, to: string) {
    const start = dateTitle(from, { month: "short", day: "numeric", ...(from.slice(0, 4) === to.slice(0, 4) ? {} : { year: "numeric" }) });
    const end = from.slice(0, 7) === to.slice(0, 7)
      ? `${dateTitle(to, { day: "numeric" })}, ${to.slice(0, 4)}`
      : dateTitle(to, { month: "short", day: "numeric", year: "numeric" });
    return `${start} – ${end}`;
  }
  /** The display zone on one line: its UTC offset ("GMT-6"). */
  const zoneShort = $derived(new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" })
    .formatToParts(new Date(clock)).find((part) => part.type === "timeZoneName")?.value ?? tz);
  const shortDay = (value: string) => dateTitle(value.slice(0, 10), { month: "short", day: "numeric" });
  function chooseDate(day: string) {
    if (!day) return;
    anchor = day;
    selectedDate = day;
  }
  const today = $derived(parts(clock).date);
  const currentMinute = $derived(parts(clock).hour * 60 + parts(clock).minute);
  /** Wall parts in the display timezone unless another zone is given. */
  function parts(value: string, zoneName = tz) {
    return wallParts(value, zoneName);
  }
  async function resolveTime(value: string, zoneName = tz) {
    return (
      await api<{ value: string }>("/calendar/time", {
        value,
        timezone: zoneName,
        fold,
      })
    ).value;
  }
  function label(value: string, allDay = false) {
    return allDay
      ? value
      : new Intl.DateTimeFormat(undefined, {
          timeZone: tz,
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }).format(new Date(value));
  }
  function eventsOn(day: string) {
    return shownEvents.filter((e) =>
      e.all_day
        ? e.start <= day && e.end > day
        : parts(e.start).date <= day &&
          parts(e.end).date >= day &&
          !(parts(e.end).date === day && parts(e.end).time === "00:00"),
    );
  }
  /** Events as drawn: the one open in the drawer shows its unsaved title, calendar, place and times. */
  const shownEvents = $derived.by(() => {
    const open = editor;
    const base = originalEditor;
    if (!open?.id || !base || open.all_day || base.all_day || !startInput || !endInput) return data.events;
    // Same zone as the saved event, so its UTC offset carries over to the edited wall times.
    const offset = Date.parse(base.start) - Date.parse(`${localInput(base.start, false, base.timezone)}:00Z`);
    const start = new Date(Date.parse(`${startInput}:00Z`) + offset).toISOString();
    const end = new Date(Date.parse(`${endInput}:00Z`) + offset).toISOString();
    return data.events.map((e) => e.id === open.id && e.occurrence === open.occurrence
      ? { ...e, title: open.title, calendar_id: open.calendar_id, subject_id: open.subject_id, color: open.color,
        location: open.location, start, end } : e);
  });
  function shiftTime(minutes: number, which: "start" | "end") {
    if (which === "start") {
      startInput = shiftWall(startInput, minutes);
      endInput = shiftWall(endInput, minutes);
    } else if (Date.parse(`${shiftWall(endInput, minutes)}:00Z`) - Date.parse(`${startInput}:00Z`) >= 15 * 60000)
      endInput = shiftWall(endInput, minutes);
  }
  /** Title typing: recognised day, time, length, place and repeat fill the fields; the rest is the title. */
  function typeTitle(raw: string) {
    titleDraft = raw;
    if (!editor) return;
    const parsed = parseQuickEvent(raw, today);
    quick = parsed.spans.length ? parsed : null;
    editor.title = quick ? parsed.title : raw;
    if (!quick) return;
    if (parsed.date !== null || parsed.start !== null) {
      const length = editor.all_day ? 60 : (Date.parse(`${endInput}:00Z`) - Date.parse(`${startInput}:00Z`)) / 60000 || 60;
      const start = parsed.start ?? (editor.all_day ? 9 * 60 : Number(startInput.slice(11, 13)) * 60 + Number(startInput.slice(14, 16)));
      const day = parsed.date ?? startInput.slice(0, 10);
      editor.all_day = false;
      startInput = shiftWall(`${day}T00:00`, start);
      endInput = shiftWall(startInput, parsed.end !== null ? parsed.end - start : parsed.minutes ?? length);
    } else if (parsed.minutes !== null && !editor.all_day) endInput = shiftWall(startInput, parsed.minutes);
    if (parsed.where) editor.location = parsed.where;
    if (parsed.rrule) editor.rrule = parsed.rrule;
  }
  function tasksOn(day: string) {
    return data.tasks.filter(
      (t) =>
        t.due &&
        t.status !== "cancelled" &&
        (t.due.length === 10 ? t.due : parts(t.due).date) === day,
    );
  }
  function timedEvents(day: string): TimedPlacement<Event>[] {
    return placeTimed(eventsOn(day).filter((event) => !event.all_day), day, tz);
  }
  /** What the time grid lays out: timed events, and timed tasks as blocks of PLAN_LENGTH minutes in the same lanes. */
  type GridItem = { kind: "event"; item: Event; start: string; end: string } | { kind: "task"; item: Task; start: string; end: string };
  const weekItems = $derived.by(() =>
    Object.fromEntries(
      view === "week" || view === "day"
        ? days.map((day) => [day, placeTimed<GridItem>([
            ...eventsOn(day).filter((e) => !e.all_day).map((e) => ({ kind: "event" as const, item: e, start: e.start, end: e.end })),
            ...data.tasks.filter((t) => t.due.length > 10 && t.status !== "cancelled" && parts(t.due).date === day)
              .map((t) => ({ kind: "task" as const, item: t, start: t.due, end: new Date(Date.parse(t.due) + PLAN_LENGTH * 60000).toISOString() })),
          ], day, tz)])
        : [],
    ) as Record<string, TimedPlacement<GridItem>[]>,
  );
  /** An instant's wall time in the display zone on the 12-hour clock ("9:30 AM"). */
  const at12 = (value: string) => clock12(parts(value).hour * 60 + parts(value).minute);
  /** The minute of the day of a wall time "YYYY-MM-DDTHH:MM". */
  const wallMinute = (wall: string) => Number(wall.slice(11, 13)) * 60 + Number(wall.slice(14, 16));
  /** An event's times on the 12-hour clock ("11 AM – 12 PM"); all-day ones read "All day". */
  const when12 = (e: Event) => e.all_day ? "All day"
    : span12(parts(e.start).hour * 60 + parts(e.start).minute, parts(e.end).hour * 60 + parts(e.end).minute);
  /** A block's place in its day column: its lane, a hair inside the column's edges, a 2px gap under it. */
  const lane = (p: TimedPlacement<GridItem>) => {
    const minutes = Math.min(1440 - p.start, Math.max(30, p.end - p.start));
    return `top:${p.start / 1440 * 100}%;height:calc(${minutes / 1440 * 100}% - 2px);` +
      `left:calc(${p.column / p.columns * 100}% + 3px);width:calc(${100 / p.columns}% - 7px)`;
  };
  let theme = $state(getTheme(currentTheme()));
  /** An event's colour: its (or its calendar's) study subject's, else its palette slot, else its calendar's. */
  const paint = (e: Pick<Event, "calendar_id" | "subject_id" | "color">) => itemPaint(e, data.calendars, data.subjects).color;
  const calendarColor = (c: Cal) => calendarPaint(c, data.subjects).color;
  /** A task's colour when it is linked to a study subject; unlinked tasks stay muted. */
  const taskColor = (t: Task) => subjectOf(t, data.subjects)?.color;
  /** An event block's colour: its bar, and the tint of its fill. */
  const blockStyle = (e: Event) => `--block:${paint(e)}`;
  const editorCalendar = $derived(editor ? data.calendars.find((c) => c.id === editor?.calendar_id) : undefined);
  /** The drawer's "Calendar colour" default: the event's calendar paint. */
  const calendarDefault = $derived(editorCalendar ? { ...calendarPaint(editorCalendar, data.subjects), name: editorCalendar.name } : null);
  async function load() {
    const serial = ++loadCounter;
    loading = true;
    try {
      const start = await resolveTime(firstDay + "T00:00");
      const end = await resolveTime(
        addDays(days[days.length - 1], 1) + "T00:00",
      );
      const result = await api<Snapshot>(
        `/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&timezone=${encodeURIComponent(tz)}&search=${encodeURIComponent(search)}`,
      );
      if (serial === loadCounter) {
        data = result;
        loadVersion += 1;
      }
    } catch (e) {
      if (serial === loadCounter) error = String(e);
    } finally {
      if (serial === loadCounter) loading = false;
    }
  }
  let loadVersion = $state(0);
  const yearMinutes = $derived(view === "year"
    ? Object.fromEntries(Object.entries(dayLoad(data.events, tz)).map(([day, load]) => [day, load.minutes]))
    : {});
  async function loadBusy(from: string, to: string) {
    const start = await resolveTime(from + "T00:00");
    const end = await resolveTime(to + "T00:00");
    const result = await api<Snapshot>(
      `/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&timezone=${encodeURIComponent(tz)}`,
    );
    return dayLoad(result.events, tz);
  }
  /** Open tasks on the plan day (undated, dated that day, or timed that day), with planned start minute. */
  const planTasks = $derived(view === "plan"
    ? data.tasks
        .filter((t) => t.id && t.status !== "cancelled" &&
          (!t.due || (t.due.length === 10 ? t.due : parts(t.due).date) === anchor) &&
          (t.status !== "done" || !!t.due))
        .map((t) => ({ task: t, at: t.due.length > 10 ? parts(t.due).hour * 60 + parts(t.due).minute : null }))
    : []);
  async function planTask(id: string) {
    const entry = planTasks.find((item) => item.task.id === id);
    if (!entry) return;
    const busy: [number, number][] = [
      ...timedEvents(anchor).map((p): [number, number] => [p.start, p.end]),
      ...planTasks.filter((item) => item.at !== null).map((item): [number, number] => [item.at!, item.at! + PLAN_LENGTH]),
    ];
    const from = Math.max(PLAN_START, anchor === today ? currentMinute : 0);
    const start = nextFreeGap(busy, from, PLAN_LENGTH);
    if (start === null) {
      notice = `No free ${PLAN_LENGTH}-minute gap left before ${String(PLAN_END / 60)}:00.`;
      return;
    }
    const wall = `${anchor}T${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
    await changed(async () =>
      api<Task>("/calendar/tasks", { id, revision: entry.task.revision, due: await resolveTime(wall, tz) }));
  }
  async function unplanTask(id: string) {
    const entry = planTasks.find((item) => item.task.id === id);
    if (entry) await changed(() => api<Task>("/calendar/tasks", { id, revision: entry.task.revision, due: anchor }));
  }
  async function run(work: () => Promise<unknown>) {
    error = "";
    notice = "";
    pending += 1;
    try {
      return await work();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      pending -= 1;
    }
  }
  async function changed(
    work: () => Promise<{ undo_id?: number; next_task?: Task | null }>,
  ) {
    return run(async () => {
      const result = await work();
      undoId = result.undo_id || null;
      await load();
      if (result.next_task)
        notice = `Completed instance kept in history. Next due: ${label(result.next_task.due, result.next_task.due.length === 10)}.`;
      return result;
    });
  }
  function navigate(step: number) {
    if (view === "month" || view === "year") {
      const d = dateAt(anchor);
      if (view === "year") d.setUTCFullYear(d.getUTCFullYear() + step, d.getUTCMonth(), 1);
      else d.setUTCMonth(d.getUTCMonth() + step, 1);
      anchor = d.toISOString().slice(0, 10);
    } else
      anchor = addDays(
        anchor,
        step * (view === "week" ? 7 : view === "agenda" ? 31 : 1),
      );
    selectedDate = anchor;
  }
  function setView(next: CalendarView) {
    view = next;
    anchor = selectedDate;
  }
  let calendarLayout = $state<HTMLDivElement>();
  let eventDrawer = $state<EditDrawer>();
  /**
   * A clicked event keeps focus while its drawer is open, so Delete reaches it. Typing (or Enter) there
   * still goes to the drawer's title, as it did when the click focused that field.
   */
  function typeInDrawer(event: KeyboardEvent, target: HTMLElement) {
    if (!editor || event.ctrlKey || event.metaKey || event.altKey || (event.key.length !== 1 && event.key !== "Enter") ||
        !target.matches("[data-event] > :first-child") || target.parentElement?.dataset.event !== eventKey(editor)) return false;
    // Enter would press the event again and reopen the drawer over what was typed.
    if (event.key === "Enter") event.preventDefault();
    eventDrawer?.focusField();
    return true;
  }
  /** Single-key shortcuts while focus is inside the calendar: D/W/M/A/Y/P views, J/K step, T today, N add, ] side panel. */
  function calendarKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (typeInDrawer(event, target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented ||
        target.isContentEditable || target.closest("input, textarea, select")) return;
    const key = event.key.toLowerCase();
    const hit = VIEWS.find((v) => v.key.toLowerCase() === key);
    if (hit) setView(hit.id);
    else if (key === "j") navigate(-1);
    else if (key === "k") navigate(1);
    else if (key === "t") chooseDate(today);
    else if (key === "]") toggleSide();
    else if (key === "n") {
      event.preventDefault();
      void openQuick(selectedDate);
      return;
    }
    else return;
    event.preventDefault();
    // The focused cell may vanish with the old view; keep focus in the calendar so keys keep working.
    void tick().then(() => {
      if (calendarLayout && !calendarLayout.contains(document.activeElement)) calendarLayout.focus({ preventScroll: true });
    });
  }
  /** Opens the header's quick add at `start` (a day or a wall time), ending at `end` when a range was picked. */
  async function openQuick(start: string, end?: string) {
    if (!isActive) return;
    error = "";
    if (section !== "calendar") {
      showSection("calendar");
      await tick();
    }
    selectedDate = start.slice(0, 10);
    quickPick = { start, end };
    quickOpen = true;
  }
  /** A new timed event's length: a quick add without an end, or an all-day event dropped on a time. */
  const EVENT_MINUTES = 60;
  /** Creates the typed event or task; `more` then opens it in the drawer. */
  async function quickSave(plan: QuickPlan, kind: QuickKind, more: boolean) {
    const calendar_id = (data.calendars.find((c) => c.visible) || data.calendars[0])?.id || "personal";
    const at = (minutes: number) => resolveTime(wallAt(plan.day, minutes), tz);
    const result = await changed(async () => kind === "task"
      ? api<Task>("/calendar/tasks", {
          title: plan.title, description: "", due: plan.start === null ? plan.day : await at(plan.start), timezone: tz,
          priority: "normal", status: "todo", tags: [], project: "", subject_id: null, calendar_id,
          repeat_frequency: /^FREQ=(\w+)/.exec(plan.rrule)?.[1] ?? "", repeat_interval: 1, repeat_until: "",
        })
      : api<Event>("/calendar/events", {
          title: plan.title, calendar_id, timezone: tz, all_day: plan.start === null,
          start: plan.start === null ? plan.day : await at(plan.start),
          end: plan.start === null ? plan.endDay : await at(plan.end ?? plan.start + EVENT_MINUTES),
          description: "", location: plan.where, url: "", rrule: plan.rrule, exdates: [], privacy: "default", busy: true,
          reminders: [10], attendees: [], attachments: [], event_type: "default", google_options: {}, subject_id: null, color: null,
        }));
    if (!result) return false;
    if (more && kind === "task") taskEditor = { ...(result as Task) };
    else if (more) openEvent(result as Event);
    return true;
  }
  function editorFields(e: Event) {
    startInput = localInput(e.start, e.all_day, e.timezone);
    endInput = localInput(e.end, e.all_day, e.timezone);
    attendeesText = e.attendees
      .map((a) => `${a.email},${a.name},${a.response},${a.optional}`)
      .join("\n");
    attachmentsText = e.attachments
      .map((a) => `${a.title} | ${a.url}`)
      .join("\n");
    exdatesText = e.exdates.join("\n");
    remindersText = e.reminders.join(",");
    titleDraft = e.title;
    quick = null;
    foldChanged = false;
    googleOptionsText = JSON.stringify(e.google_options, null, 2);
  }
  function openEvent(e: Event, focus = true) {
    if (!isActive || Date.now() < suppressClickUntil) return;
    drawerFocus = focus;
    originalEditor = $state.snapshot(e);
    editBase = structuredClone(originalEditor);
    editor = structuredClone(originalEditor);
    editScope = e.rrule ? "this" : "all";
    fold = 0;
    editorFields(e);
  }
  /** A click selects the event for Delete and Backspace and opens its drawer; only a keyboard press moves focus there. */
  function pickEvent(e: Event, click: MouseEvent) {
    if (!isActive || Date.now() < suppressClickUntil) return;
    pickedEvent = eventKey(e);
    openEvent(e, click.detail === 0);
    if (click.detail) (click.currentTarget as HTMLElement).focus({ preventScroll: true });
  }
  async function changeScope() {
    if (!editor || !originalEditor) return;
    const occurrence = originalEditor.occurrence;
    await run(async () => {
      let source: Event;
      if (editScope === "this") source = structuredClone(originalEditor!);
      else {
        source = await api<Event>(`/calendar/events/${editor!.id}`);
        if (editScope === "future") {
          const span =
            new Date(
              source.end + (source.all_day ? "T00:00:00Z" : ""),
            ).getTime() -
            new Date(
              source.start + (source.all_day ? "T00:00:00Z" : ""),
            ).getTime();
          const end = new Date(
            new Date(
              occurrence + (source.all_day ? "T00:00:00Z" : ""),
            ).getTime() + span,
          ).toISOString();
          source = {
            ...source,
            start: occurrence,
            end: source.all_day ? end.slice(0, 10) : end,
          };
        }
      }
      editBase = structuredClone(source);
      editor = { ...source, occurrence };
      editorFields(editor);
    });
  }
  async function saveEvent(remove = false) {
    if (!editor) return;
    const e = editor;
    await changed(async () => {
      const savedTime = async (input: string, original: string) =>
        e.all_day
          ? input
          : original &&
              !foldChanged &&
              input === localInput(original, false, e.timezone)
            ? original
            : await resolveTime(input, e.timezone);
      const start = await savedTime(startInput, e.start);
      const end = await savedTime(endInput, e.end);
      const attendees = attendeesText
        .split("\n")
        .filter((v) => v.trim())
        .map((line) => {
          const [
            email,
            name = "",
            response = "needsAction",
            optional = "false",
          ] = line.split(",");
          return {
            email: email.trim(),
            name: name.trim(),
            response: response.trim(),
            optional: optional.trim() === "true",
          };
        });
      const attachments = attachmentsText
        .split("\n")
        .filter((v) => v.trim())
        .map((line) => {
          const [title, ...url] = line.split("|");
          return { title: title.trim(), url: url.join("|").trim() };
        });
      const changes = {
        title: e.title,
        calendar_id: e.calendar_id,
        start,
        end,
        timezone: e.timezone,
        all_day: e.all_day,
        description: e.description,
        location: e.location,
        url: e.url,
        rrule: e.rrule,
        exdates: exdatesText.split("\n").filter((v) => v.trim()),
        privacy: e.privacy,
        busy: e.busy,
        reminders: remindersText
          .split(",")
          .filter((v) => v.trim())
          .map(Number),
        attendees,
        attachments,
        event_type: e.event_type,
        google_options: JSON.parse(googleOptionsText),
        subject_id: e.subject_id ?? null,
        color: e.color ?? null,
      };
      const base = editScope === "all" ? await api<Event>(`/calendar/events/${e.id}`) : editBase;
      const patch = Object.fromEntries(
        Object.entries(changes).filter(
          ([key, value]) => JSON.stringify(value) !== JSON.stringify(base?.[key as keyof Event] ?? null),
        ),
      );
      const result = await api<Event>(`/calendar/events/${e.id}`, {
        revision: e.revision,
        scope: editScope,
        occurrence: e.occurrence,
        changes: patch,
        delete: remove,
      });
      editor = null;
      return result;
    });
  }
  /**
   * Deletes an event straight from the grid (its x, Delete or Backspace, a right-click). A single event goes
   * at once and leaves an Undo toast; a repeating one asks, then loses this occurrence. Read-only calendars
   * are left alone.
   */
  async function removeEvent(item: Event, ask = !!item.rrule) {
    if (!isActive || pending || locked.has(item.calendar_id)) return;
    if (ask && !confirm(`Delete ${item.rrule ? "this occurrence of " : ""}“${item.title}”?`)) return;
    const result = (await changed(() => api<Event>(`/calendar/events/${item.id}`, deleteBody(item)))) as Event | undefined;
    if (!result) return;
    if (editor?.id === item.id) editor = null;
    if (pickedEvent === eventKey(item)) pickedEvent = null;
    if (result.undo_id) removed = [...removed, { id: result.undo_id, left: UNDO_MS, title: item.title }].slice(-3);
    // The deleted event held focus: keep it in the calendar so its keys keep working.
    await tick();
    if (document.activeElement === document.body) calendarLayout?.focus({ preventScroll: true });
  }
  async function undo(id: number) {
    removed = removed.filter((item) => item.id !== id);
    await run(async () => {
      await api("/calendar/undo", { id });
      if (undoId === id) undoId = null;
      await load();
    });
  }
  /** Delete or Backspace removes the focused event, else the selected one; never while typing or inside a dialog. */
  function deleteKey(event: KeyboardEvent) {
    if ((event.key !== "Delete" && event.key !== "Backspace") || event.defaultPrevented || event.repeat ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (!calendarLayout || !(target === document.body || calendarLayout.contains(target)) || target.isContentEditable ||
        target.closest("input, textarea, select, dialog, [role=dialog]")) return;
    const focused = target.closest<HTMLElement>("[data-event]")?.dataset.event;
    if (!focused && !pickedEvent) return;
    // Taken even when nothing is deleted (a read-only event), so Backspace never turns into Back.
    event.preventDefault();
    const item = deleteTarget(data.events, locked, focused, pickedEvent);
    if (item) void removeEvent(item);
  }
  function deleteEventAtPointer(event: MouseEvent, item: Event) {
    event.preventDefault();
    void removeEvent(item, true);
  }
  async function deleteTaskAtPointer(event: MouseEvent, item: Task) {
    event.preventDefault();
    if (pending || !confirm(`Delete task “${item.title}”?`)) return;
    taskEditor = {...item};
    await tick();
    await saveTask(true);
  }
  function beginRange(value: string, allDay: boolean, event: PointerEvent) {
    if (!isActive || dragEvent || Date.now() < suppressClickUntil) return;
    if (event.button !== 0) return;
    selectedDate = value.slice(0, 10);
    rangeStart = value;
    rangeEnd = value;
    rangeAllDay = allDay;
  }
  function extendRange(value: string) {
    if (rangeStart) rangeEnd = value;
  }
  function finishRange() {
    if (!isActive) { rangeStart = null; rangeEnd = null; return; }
    if (!rangeStart || !rangeEnd) return;
    const [a, b] = [rangeStart, rangeEnd].sort();
    if (rangeAllDay) {
      selectedDate = a;
      if (a !== b) void openQuick(a, addDays(b, 1));
    } else void openQuick(a, a === b ? undefined : shiftWall(b, 30));
    rangeStart = null;
    rangeEnd = null;
  }
  function slotKey(day: string, halfHour: number, event: KeyboardEvent) {
    const shifts: Record<string, number> = {
      ArrowUp: -1,
      ArrowDown: 1,
      ArrowLeft: -48,
      ArrowRight: 48,
      Home: -halfHour,
      End: 47 - halfHour,
    };
    if (event.key in shifts) {
      event.preventDefault();
      const index = days.indexOf(day) * 48 + halfHour + shifts[event.key];
      if (index < 0 || index >= days.length * 48) return;
      const nextDay = days[Math.floor(index / 48)];
      focusedSlot = index % 48;
      selectedDate = nextDay;
      const grid = (event.currentTarget as HTMLElement).closest(".time-grid");
      const target = grid?.querySelector<HTMLButtonElement>(
        `[data-day="${nextDay}"][data-slot="${focusedSlot}"]`,
      );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (event.shiftKey && rangeStart) extendRange(slot(nextDay, focusedSlot));
      return;
    }
    keyboardRange(slot(day, halfHour), false, event);
  }
  function keyboardRange(value: string, allDay: boolean, event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.shiftKey && rangeStart) {
        rangeEnd = value;
        finishRange();
      } else if (event.shiftKey) {
        rangeStart = value;
        rangeEnd = value;
        rangeAllDay = allDay;
      } else {
        rangeStart = value;
        rangeEnd = value;
        rangeAllDay = allDay;
        finishRange();
      }
    }
  }
  /** Whether the dragged event may land here: anywhere, except a resize leaving its own row or grid. */
  const eventFits = (selected: Event | null, mode: string, allDay: boolean) =>
    !!selected && (mode !== "resize" || selected.all_day === allDay);
  /** Calendar days a timed event touches in the display zone: an end at midnight ends the day before. */
  function daysTouched(e: Event) {
    const end = parts(e.end);
    const last = end.time === "00:00" ? addDays(end.date, -1) : end.date;
    return Math.max(1, Math.round((dateAt(last).getTime() - dateAt(parts(e.start).date).getTime()) / 86400000) + 1);
  }
  async function dropOn(value: string, allDay: boolean, event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    const selected = dragEvent;
    const mode = dragMode;
    const taskId = event.dataTransfer?.getData("application/kitty-task");
    const task = taskId && data.tasks.find((item) => item.id === taskId);
    const valid = isActive && !pending && (!!task || eventFits(selected, mode, allDay));
    finishDrag();
    if (!valid) return;
    selectedDate = value.slice(0, 10);
    if (task) {
      await changed(async () => {
        const due = allDay ? value : await resolveTime(value, tz);
        const result = await api<Task>("/calendar/tasks", {
          id: task.id, revision: task.revision, due,
        });
        return result;
      });
      return;
    }
    if (!selected) return;
    await changed(async () => {
      let start = selected.start;
      let end: string;
      if (allDay && !selected.all_day) {
        // A timed event dropped on the all-day row becomes all-day over the days it touched.
        start = value;
        end = addDays(value, daysTouched(selected));
      } else if (allDay) {
        const duration = Math.round((dateAt(selected.end).getTime() - dateAt(selected.start).getTime()) / 86400000);
        if (mode === "resize") end = addDays(value, 1);
        else { start = value; end = addDays(value, duration); }
      } else if (selected.all_day) {
        // An all-day event dropped on a time becomes a timed event of the default length there.
        start = await resolveTime(value, tz);
        end = await resolveTime(shiftWall(value, EVENT_MINUTES), tz);
      } else {
        // Slots are wall-clock times in the displayed timezone, not the event's timezone.
        const target = await resolveTime(value, tz);
        if (mode === "resize") end = target;
        else {
          start = target;
          end = new Date(new Date(start).getTime() +
            new Date(selected.end).getTime() - new Date(selected.start).getTime()).toISOString();
        }
      }
      if (end <= start) throw new Error("Drop the end after the event's start.");
      const result = await api<Event>(`/calendar/events/${selected.id}`, {
        revision: selected.revision,
        scope: selected.rrule ? "this" : "all",
        occurrence: selected.occurrence,
        changes: allDay === selected.all_day ? { start, end } : { all_day: allDay, start, end },
      });
      return result;
    });
  }
  function drag(e: Event, event: DragEvent, mode = "move") {
    if (!isActive || pending) { event.preventDefault(); return; }
    rangeStart = null;
    rangeEnd = null;
    suppressClickUntil = Number.POSITIVE_INFINITY;
    dragEvent = e;
    dragMode = mode;
    event.dataTransfer?.setData("application/kitty-event", e.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  }
  function allowDrop(value: string, allDay: boolean, event: DragEvent) {
    event.stopPropagation();
    const task = event.dataTransfer?.types.includes("application/kitty-task");
    if (!dragEvent && !task) return;
    const valid = isActive && !pending && (task || eventFits(dragEvent, dragMode, allDay));
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = valid ? "move" : "none";
    const target = `${allDay ? "day" : "time"}:${value}`;
    dragTarget = valid ? target : "";
    invalidDropTarget = valid ? "" : target;
    dragMessage = !valid
      ? pending ? "Wait for the current save to finish." : "Resize within the same row."
      : !task && dragMode === "resize" ? `Drop to resize at ${value.replace("T", " ")} (${tz})`
      : !task && dragEvent && dragEvent.all_day !== allDay
        ? allDay ? `Drop to make it all-day on ${value}` : `Drop to schedule at ${value.replace("T", " ")} for ${EVENT_MINUTES} minutes (${tz})`
      : `Drop to schedule at ${value.replace("T", " ")} (${tz})`;
  }
  /** A month cell is a date: a timed event dropped there keeps its time of day; anything else lands all-day. */
  const monthDrop = (day: string): [string, boolean] =>
    dragEvent && !dragEvent.all_day ? [`${day}T${parts(dragEvent.start).time}`, false] : [day, true];
  const onDay = (target: string, day: string) => target === `day:${day}` || target.startsWith(`time:${day}T`);
  function leaveDrop(event: DragEvent) {
    if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return;
    dragTarget = "";
    invalidDropTarget = "";
    dragMessage = "";
  }
  function finishDrag() {
    dragTarget = "";
    invalidDropTarget = "";
    dragMessage = "";
    dragEvent = null;
    suppressClickUntil = Date.now() + 350;
  }
  function dragTask(task: Task, event: DragEvent) {
    if (!isActive || pending || !task.id) { event.preventDefault(); return; }
    rangeStart = null;
    rangeEnd = null;
    suppressClickUntil = Number.POSITIVE_INFINITY;
    dragEvent = null;
    dragMode = "move";
    event.dataTransfer?.setData("application/kitty-task", task.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  }
  function dayDropSlot(day: string, event: DragEvent) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return slot(day, Math.max(0, Math.min(47, Math.floor((event.clientY - bounds.top) / bounds.height * 48))));
  }
  function blockDragClick(event: MouseEvent) {
    if (isActive && Date.now() < suppressClickUntil && event.target instanceof Element &&
        event.target.closest('[draggable="true"]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  async function saveTask(remove = false) {
    if (!taskEditor) return;
    const {
      id,
      revision,
      title,
      description,
      due,
      timezone,
      priority,
      status,
      tags,
      project,
      subject_id,
      calendar_id,
      repeat_frequency,
      repeat_interval,
      repeat_until,
    } = taskEditor;
    await changed(async () => {
      const result = await api<Task>("/calendar/tasks", {
        id,
        revision,
        title,
        description,
        due:
          taskDueTimed && taskDueInput
            ? due &&
              due.length > 10 &&
              taskDueInput === localInput(due, false, timezone)
              ? due
              : await resolveTime(taskDueInput, timezone)
            : taskDueInput,
        timezone,
        priority,
        status,
        tags,
        project,
        subject_id: subject_id ?? null,
        calendar_id,
        repeat_frequency: repeat_frequency || "",
        repeat_interval: repeat_frequency ? repeat_interval : 1,
        repeat_until: repeat_frequency ? repeat_until || "" : "",
        delete: remove,
      });
      taskEditor = null;
      return result;
    });
  }
  const repeatUnits: Record<string, string> = {
    DAILY: "day",
    WEEKLY: "week",
    MONTHLY: "month",
    YEARLY: "year",
  };
  const editingCompletedTask = $derived(
    !!taskEditor?.id &&
      data.tasks.some((t) => t.id === taskEditor?.id && t.status === "done"),
  );
  function repeatLabel(task: Task) {
    const unit = repeatUnits[task.repeat_frequency] || "period";
    const every =
      task.repeat_interval === 1
        ? `repeats every ${unit}`
        : `repeats every ${task.repeat_interval} ${unit}s`;
    return task.repeat_until ? `${every} until ${task.repeat_until}` : every;
  }
  async function taskStatus(task: Task, status: string) {
    await changed(async () => {
      const result = await api<Task>("/calendar/tasks", {
        id: task.id,
        revision: task.revision,
        status,
      });
      return result;
    });
  }
  async function toggleCalendar(c: Cal) {
    await run(async () => {
      await api("/calendar/calendars", {
        id: c.id,
        revision: c.revision,
        visible: !c.visible,
      });
      await load();
    });
  }
  async function saveCalendar(remove = false) {
    if (!calendarEditor) return;
    const body = { ...calendarEditor, visible: !!calendarEditor.visible };
    await run(async () => {
      await api(
        remove ? "/calendar/calendars/delete" : "/calendar/calendars",
        body,
      );
      calendarEditor = null;
      await load();
    });
  }
  $effect(() => {
    revision;
    anchor;
    view;
    tz;
    search;
    void load();
  });
  $effect(() => {
    const task = taskEditor;
    untrack(() => {
      if (!task) return;
      taskDueTimed = !!task.due && task.due.length > 10;
      taskDueInput = task.due
        ? localInput(task.due, !taskDueTimed, task.timezone)
        : "";
    });
  });
  /** Mind maps holding each calendar task, keyed by task ID. */
  let taskMaps = $state<Record<string, { id: number; title: string }[]>>({});
  async function loadTaskMaps() {
    try {
      const net = await api<{
        maps: { id: number; title: string }[];
        nodes: { id: string; maps: number[] }[];
      }>("/schema/network");
      const titles = new Map(net.maps.map((m) => [m.id, m]));
      const index: Record<string, { id: number; title: string }[]> = {};
      for (const node of net.nodes)
        if (node.id.startsWith("calendar_task:"))
          index[node.id.slice("calendar_task:".length)] = node.maps
            .map((id) => titles.get(id))
            .filter((m): m is { id: number; title: string } => !!m);
      taskMaps = index;
    } catch (e) {
      error = `Mind-map links unavailable: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  function mappedTask(taskId: string, map: { id: number; title: string }) {
    taskMaps[taskId] = [...(taskMaps[taskId] || []), map];
    notice = `Added to ${map.title}.`;
  }
  $effect(() => {
    if (!isActive) {
      rangeStart = null;
      rangeEnd = null;
      finishDrag();
    }
  });
  onMount(() => {
    window.addEventListener("click", blockDragClick, true);
    if (pane.active && sectionIn(location.hash) === null) history.replaceState({ ...history.state, calendarSection: section }, "");
    window.addEventListener("popstate", followSection);
    window.addEventListener("hashchange", followSection);
    const syncTheme = () => (theme = getTheme(currentTheme()));
    window.addEventListener(THEME_EVENT, syncTheme);
    void loadTaskMaps();
    const clockTimer = setInterval(() => (clock = new Date().toISOString()), 60000);
    return () => {
      window.removeEventListener("click", blockDragClick, true);
      window.removeEventListener("popstate", followSection);
      window.removeEventListener("hashchange", followSection);
      window.removeEventListener(THEME_EVENT, syncTheme);
      clearInterval(clockTimer);
    };
  });
</script>

<svelte:window
  onpointerup={finishRange}
  onpointercancel={() => { rangeStart = null; rangeEnd = null; }}
  onpointerdown={(e) => {
    // A press anywhere but an event or an open drawer or popover lets the selected event go.
    if (pickedEvent && !(e.target as Element).closest?.("[data-event], [role=dialog]")) pickedEvent = null;
  }}
  onkeydown={(e) => {
    if (!isActive) return;
    if (e.key === "Escape") {
      editor = null;
      taskEditor = null;
      calendarEditor = null;
      rangeStart = null;
      pickedEvent = null;
      sideOver = false;
    }
    deleteKey(e);
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key === "z" &&
      undoId &&
      !(
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
    ) {
      e.preventDefault();
      void undo(undoId);
    }
  }}
/>

<!-- An event's x; a read-only calendar's events have none. -->
{#snippet eventX(e: Event)}
  {#if !locked.has(e.calendar_id)}<EventDelete title={e.title} ondelete={() => void removeEvent(e)} />{/if}
{/snippet}

<!-- The title opens the calendar's pages. -->
{#snippet title()}
  <h1>
    <Popover label="Calendar pages" role="menu" focus="none" bind:open={pagesOpen}
      onopen={(node) => node.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()}>
      {#snippet trigger(props)}
        <button type="button" class="title-button" title={`Times in ${tz}`} {...props}>{sectionLabel}</button>
      {/snippet}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="pages" onkeydown={pagesKey}>
        {#each SECTIONS as page (page.id)}
          <button type="button" role="menuitemradio" tabindex="-1" class="page-item" aria-checked={section === page.id}
            onclick={() => { pagesOpen = false; showSection(page.id); }}>{page.label}</button>
        {/each}
      </div>
    </Popover>
  </h1>
{/snippet}

<!-- Undo, search and Ask Rika: the end of every calendar page's header row. -->
{#snippet find(compact: boolean)}
  {#if undoId}{@const id = undoId}<Button size="sm" disabled={pending > 0} onclick={() => undo(id)}>Undo last change</Button>{/if}
  <label class="calendar-search"><span class="sr-only">Search</span><Icon name="search" size={14} /><input type="search" bind:value={search}
    aria-label="Search" placeholder={compact ? "Search" : "Search events, tasks or tags"} /></label>
  <AskRika {compact} />
{/snippet}

{#snippet messages()}
  {#if error}<div role="alert" class="error">
      {error}<button aria-label="Dismiss error" onclick={() => (error = "")}
        >×</button
      >
    </div>{/if}
  {#if notice}<p role="status" class="notice">{notice}</p>{/if}
{/snippet}

<section class="calendar-workspace" class:drawer-open={!!editor} aria-label="Calendar workspace"
  data-fills-window={section === "calendar" ? "" : undefined}>
  {#if dragMessage}<p class="drop-status" role="status">{dragMessage}</p>{/if}
  {#if section === "calendar"}
    <!-- One surface to the window's right and bottom edges under one header row: the title, the range,
         ‹ Today ›, the views, search, full screen, New event and ⋯. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="calendar-layout" bind:this={calendarLayout} tabindex="-1" onkeydown={calendarKey}>
    <header class="toolbar">
      {@render title()}
      <RangeBar heading={rangeHeading} title={rangeTitle} {view} date={anchor}
        onview={setView} onstep={navigate} ontoday={() => chooseDate(today)} ondate={chooseDate}>
        {#snippet tools()}
          {@render find(true)}
          <FullscreenButton />
        {/snippet}
        {#snippet add()}
          <CalendarQuickAdd label="New event" shortcut="N" quiet {today} at={quickSlot} bind:kind={quickKind} bind:open={quickOpen} onsave={quickSave} />
        {/snippet}
        {#snippet more()}
          <span class="more" bind:this={moreMenu}>
            <OverflowMenu label="More calendar actions" items={moreItems} />
            <!-- Calendars and the time zone open from ⋯ and stand under it. -->
            <Popover label="Calendars" placement="bottom-end" bind:open={calendarsOpen} onclose={() => {
              if (calendarsEscaped) moreMenu?.querySelector<HTMLElement>(".overflow-trigger")?.focus();
              calendarsEscaped = false;
            }}>
              {#snippet trigger(props)}
                <span class="calendars-anchor" aria-hidden="true" {...props}></span>
              {/snippet}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="calendars" onkeydown={(event) => { if (event.key === "Escape") calendarsEscaped = true; }}>
                {#each data.calendars as c (c.id)}
                  <div class="calendar-row" style={`--calendar-color:${calendarColor(c)}`}>
                    <label><input type="checkbox" checked={!!c.visible} onchange={() => toggleCalendar(c)} /><span class="dot"></span>{c.name}</label>
                    <button class="quiet-button" aria-label={`Edit ${c.name}`}
                      onclick={() => { calendarsOpen = false; calendarEditor = { ...c }; }}>Edit</button>
                  </div>
                {/each}
                <button class="quiet-button" onclick={() => {
                  calendarsOpen = false;
                  calendarEditor = { name: "", color: nextSlot(data.calendars.length), subject_id: null, timezone: tz, visible: 1 };
                }}>New calendar</button>
                <label class="zone">Time zone<Select kind="timezone" label="Display timezone" bind:value={tz} /></label>
              </div>
            </Popover>
          </span>
        {/snippet}
      </RangeBar>
    </header>
    {@render messages()}
    <div class="calendar-surface" class:narrow class:side-shown={sideShown} bind:clientWidth={surfaceWidth}>
    <div class="calendar-main" class:scrolls={view === "agenda" || view === "year" || view === "plan"}>
    {#if view === "month"}
      <div class="month-grid" role="grid" aria-label="Month calendar">
        {#each days.slice(0, 7) as day}
          <div class="weekday-label" role="columnheader">{dateTitle(day, { weekday: "short" })}</div>
        {/each}
        {#each days as day}{@const dayEvents = eventsOn(day)}{@const dayTasks = tasksOn(day)}{@const more = dayEvents.length + dayTasks.length - 3}<div
            class="day-cell"
            class:selected={day === selectedDate}
            class:today={day === today}
            class:outside={day.slice(0, 7) !== anchor.slice(0, 7)}
            aria-label={`${dateTitle(day, { weekday: "long", month: "long", day: "numeric" })}, ${dayEvents.length === 1 ? "1 event" : `${dayEvents.length} events`}`}
            aria-selected={day === selectedDate}
            class:selecting={!!rangeStart &&
              rangeAllDay &&
              day >= [rangeStart, rangeEnd || rangeStart].sort()[0] &&
              day <= [rangeStart, rangeEnd || rangeStart].sort()[1]}
            role="gridcell"
            tabindex="0"
            onkeydown={(e) => {
              if (e.target === e.currentTarget) keyboardRange(day, true, e);
            }}
            onpointerdown={(e) => { if (e.target === e.currentTarget) beginRange(day, true, e); }}
            onpointerenter={() => extendRange(day)}
            class:drop-target={onDay(dragTarget, day)}
            class:invalid-drop={onDay(invalidDropTarget, day)}
            ondragleave={leaveDrop}
            ondragover={(e) => allowDrop(...monthDrop(day), e)}
            ondrop={(e) => dropOn(...monthDrop(day), e)}
          >
            <div class="day-top">
              <button class="day-head" onclick={() => (selectedDate = day)}
                aria-label={`Select ${day}`} aria-pressed={day === selectedDate}>{dateTitle(day, { day: "numeric" })}</button>
              {#if more > 0}<button class="day-more" onclick={() => showDay(day)}>+{more} more</button>{/if}
            </div>
            {#each dayEvents.slice(0, 3) as e (e.id + e.occurrence)}
              <div class="event-row" class:picked={pickedEvent === eventKey(e)} data-event={eventKey(e)}>
                <button class="month-chip tinted" style={blockStyle(e)} title={e.title}
                  draggable="true" ondragstart={(event) => drag(e, event)} ondragend={finishDrag}
                  oncontextmenu={(event) => deleteEventAtPointer(event, e)}
                  aria-current={pickedEvent === eventKey(e) ? "true" : undefined}
                  onclick={(click) => { selectedDate = day; pickEvent(e, click); }}>
                  <span class="what">{e.title}</span>{#if !e.all_day}<span class="when">{at12(e.start)}</span>{/if}
                </button>
                {@render eventX(e)}
              </div>
            {/each}
            {#each dayTasks.slice(0, Math.max(0, 3 - dayEvents.length)) as t (t.id)}
              <button class="month-chip" class:completed={t.status === "done"} style:--task-color={taskColor(t)} title={t.title}
                draggable="true" ondragstart={(event) => dragTask(t, event)} ondragend={finishDrag}
                oncontextmenu={(event) => void deleteTaskAtPointer(event, t)}
                onclick={() => { selectedDate = day; taskEditor = { ...t }; }}>
                <i class="ring"></i><span class="what">{t.title}</span>{#if t.due.length > 10}<span class="when">{at12(t.due)}</span>{/if}
              </button>
            {/each}
          </div>{/each}
      </div>
    {:else if view === "week" || view === "day"}
      <div class="time-scroll" use:scrollToNow role="region" aria-label={view === "week" ? "Week calendar" : "Day calendar"}>
        <div class="time-grid" class:week={days.length > 1} style={`--days:${days.length};--slot-height:${SLOT}px`}>
          <div class="time-header">
            <div class="time-zone" title={tz}>{zoneShort}</div>
            {#each days as day}
              <div class="time-heading" class:today={day === today} class:selected={day === selectedDate}>
                <button class="time-date" aria-pressed={day === selectedDate}
                  aria-current={day === today ? "date" : undefined}
                  aria-label={`Select ${dateTitle(day, { weekday: "long", month: "long", day: "numeric" })}`}
                  onclick={() => (selectedDate = day)}>
                  <span>{dateTitle(day, { weekday: "short" })}</span>
                  <strong>{dateTitle(day, { day: "numeric" })}</strong>
                </button>
              </div>
            {/each}
            <div class="all-day-label">All day</div>
            {#each days as day}
              <div class="all-day-cell" class:selected={day === selectedDate}
                class:drop-target={dragTarget === `day:${day}`}
                class:invalid-drop={invalidDropTarget === `day:${day}`}
                ondragleave={leaveDrop}
                role="group" aria-label={`All-day events and tasks on ${day}`}
                ondragover={(event) => allowDrop(day, true, event)}
                ondrop={(event) => dropOn(day, true, event)}>
                <div class="all-day-items">
                  {#each eventsOn(day).filter((e) => e.all_day) as e}
                    <div class="event-row" class:picked={pickedEvent === eventKey(e)} data-event={eventKey(e)}>
                      <button class="event-chip all-day-event" style={blockStyle(e)}
                        draggable="true" ondragstart={(event) => drag(e, event)} ondragend={finishDrag}
                        oncontextmenu={(event) => deleteEventAtPointer(event, e)}
                        aria-current={pickedEvent === eventKey(e) ? "true" : undefined}
                        onclick={(click) => { selectedDate = day; pickEvent(e, click); }} title={e.title}>{e.title}</button>
                      {@render eventX(e)}
                    </div>
                  {/each}
                  {#each tasksOn(day).filter((task) => task.due.length === 10) as t}
                    <button class="task-chip" class:completed={t.status === "done"} style:--task-color={taskColor(t)}
                      draggable="true" ondragstart={(event) => dragTask(t, event)} ondragend={finishDrag}
                      oncontextmenu={(event) => void deleteTaskAtPointer(event, t)}
                      onclick={() => { selectedDate = day; taskEditor = { ...t }; }}
                      title={t.title}><i class="ring"></i><span class="what">{t.title}</span></button>
                  {/each}
                </div>
                <button class="all-day-add" onclick={() => void openQuick(day, addDays(day, 1))}
                  aria-label={`Create all-day event on ${day}`}>+</button>
              </div>
            {/each}
          </div>
          <div class="time-axis" aria-hidden="true">
            {#each Array(24) as _, hour}
              <div class="time-label" class:hidden={days.includes(today) && Math.abs(hour * 60 - currentMinute) < 25}>{clock12(hour * 60)}</div>
            {/each}
            {#if days.includes(today)}
              <div class="now-time" style={`top:${currentMinute / 1440 * 100}%`}>{clock12(currentMinute)}</div>
            {/if}
          </div>
          <!-- The days share one layer that draws every hour line across all of them at once. -->
          <div class="time-days">
          {#each days as day}
            <div class="time-day" class:today={day === today} class:selected={day === selectedDate}
              aria-label={dateTitle(day, { weekday: "long", month: "long", day: "numeric" })} role="group"
              ondragover={(event) => allowDrop(dayDropSlot(day, event), false, event)}
              ondragleave={leaveDrop}
              ondrop={(event) => dropOn(dayDropSlot(day, event), false, event)}>
              {#each hours as halfHour}
                <div class="time-cell"
                  role="group" aria-label={`${day} ${slot(day, halfHour).slice(-5)}`}
                  class:drop-target={dragTarget === `time:${slot(day, halfHour)}`}
                  class:invalid-drop={invalidDropTarget === `time:${slot(day, halfHour)}`}
                  ondragleave={leaveDrop}
                  ondragover={(e) => allowDrop(slot(day, halfHour), false, e)}
                  ondrop={(e) => dropOn(slot(day, halfHour), false, e)}>
                  <button class="slot-button" data-day={day} data-slot={halfHour}
                    tabindex={day === selectedDate && halfHour === focusedSlot ? 0 : -1}
                    class:selecting={!!rangeStart && !rangeAllDay &&
                      slot(day, halfHour) >= [rangeStart, rangeEnd || rangeStart].sort()[0] &&
                      slot(day, halfHour) <= [rangeStart, rangeEnd || rangeStart].sort()[1]}
                    aria-label={`Create event ${day} ${slot(day, halfHour).slice(-5)}`}
                    onfocus={() => { selectedDate = day; focusedSlot = halfHour; }}
                    onpointerdown={(e) => beginRange(slot(day, halfHour), false, e)}
                    onpointerenter={() => extendRange(slot(day, halfHour))}
                    onkeydown={(e) => slotKey(day, halfHour, e)}
                    onclick={(e) => {
                      if (e.detail === 0 && !editor) void openQuick(slot(day, halfHour));
                    }}></button>
                </div>
              {/each}
              {#if day === today}
                <div class="now-line" style={`top:${currentMinute / 1440 * 100}%`} role="img"
                  aria-label={`Now ${clock12(currentMinute)}`}></div>
              {/if}
              {#each weekItems[day] as placement (placement.event.kind === "event" ? eventKey(placement.event.item) : `task:${placement.event.item.id}`)}
                {@const minutes = placement.end - placement.start}
                {@const lines = Math.max(1, Math.min(3, Math.floor(((Math.max(30, minutes) / 30) * SLOT - 28) / 18)))}
                {#if placement.event.kind === "event"}
                  {@const e = placement.event.item}
                  <div class="event-chip timed" class:short={minutes < 45} draggable="true" role="group" aria-label={e.title}
                    class:picked={pickedEvent === eventKey(e)} data-event={eventKey(e)}
                    style={`${blockStyle(e)};--lines:${lines};${lane(placement)}`}
                    ondragstart={(event) => drag(e, event)} ondragend={finishDrag}>
                    <button class="timed-content" class:marked={!!e.rrule} title={`${e.title} · ${label(e.start)} – ${label(e.end)}`}
                      oncontextmenu={(event) => deleteEventAtPointer(event, e)}
                      aria-label={`Edit ${e.title}, ${label(e.start)} – ${label(e.end)}`}
                      aria-current={pickedEvent === eventKey(e) ? "true" : undefined}
                      onclick={(click) => { selectedDate = day; pickEvent(e, click); }}>
                      <strong>{e.title}</strong>
                      <span>{when12(e)}</span>
                    </button>
                    {#if e.rrule}<span class="mark" role="img" aria-label="Repeats" title="Repeats"><Icon name="refresh" size={13} /></span>{/if}
                    {@render eventX(e)}
                    <button class="resize" draggable="true"
                      ondragstart={(event) => { event.stopPropagation(); drag(e, event, "resize"); }}
                      aria-label={`Resize ${e.title}`}></button>
                  </div>
                {:else}
                  {@const t = placement.event.item}
                  <!-- A task: its circle completes it (or reopens it), the rest opens it; it drags like a tray task. -->
                  <div class="task-block timed" class:short={minutes < 45} class:completed={t.status === "done"} draggable="true"
                    role="group" aria-label={t.title} style:--task-color={taskColor(t)} style={`--lines:${lines};${lane(placement)}`}
                    ondragstart={(event) => dragTask(t, event)} ondragend={finishDrag}>
                    <button class="check" disabled={pending > 0} aria-label={`${t.status === "done" ? "Reopen" : "Complete"} ${t.title}`}
                      title={t.status === "done" ? "Reopen" : "Complete"}
                      onclick={() => taskStatus(t, t.status === "done" ? "todo" : "done")}><i class="ring"></i></button>
                    <button class="timed-content" class:marked={!!t.repeat_frequency} title={`${t.title} · ${at12(t.due)}`}
                      oncontextmenu={(event) => void deleteTaskAtPointer(event, t)}
                      onclick={() => { selectedDate = day; taskEditor = { ...t }; }}>
                      <strong>{t.title}</strong>
                      <span>{at12(t.due)}</span>
                    </button>
                    {#if t.repeat_frequency}<span class="mark" role="img" aria-label="Repeats" title="Repeats"><Icon name="refresh" size={13} /></span>{/if}
                  </div>
                {/if}
              {/each}
            </div>
          {/each}
          </div>
        </div>
      </div>
    {:else if view === "year"}
      <YearHeatmap year={Number(anchor.slice(0, 4))} busy={yearMinutes} {today}
        onopen={(day) => { chooseDate(day); view = "day"; }} />
    {:else if view === "plan"}
      <DayPlan
        now={anchor === today ? currentMinute : null}
        busy={pending > 0}
        events={timedEvents(anchor).map((p) => ({ key: eventKey(p.event), title: p.event.title,
          start: p.start, end: p.end, column: p.column, columns: p.columns, style: blockStyle(p.event),
          picked: pickedEvent === eventKey(p.event), open: (click: MouseEvent) => pickEvent(p.event, click),
          ondelete: locked.has(p.event.calendar_id) ? undefined : () => void removeEvent(p.event) }))}
        tasks={planTasks.map(({ task, at }) => ({ id: task.id!, title: task.title, priority: task.priority,
          done: task.status === "done", at, color: taskColor(task), open: () => (taskEditor = { ...task }) }))}
        onplan={(id) => void planTask(id)}
        onunplan={(id) => void unplanTask(id)}
        ontoggle={(id) => { const task = data.tasks.find((t) => t.id === id); if (task) void taskStatus(task, task.status === "done" ? "todo" : "done"); }} />
    {:else}
      <div class="agenda" role="region" aria-label="Agenda">
        {#each days as day}{#if eventsOn(day).length || tasksOn(day).length}
          <section class:today={day === today}>
            <h2><button class="agenda-date" onclick={() => (selectedDate = day)}
              aria-label={dateTitle(day, { weekday: "long", month: "short", day: "numeric" })}>
              <strong>{dateTitle(day, { day: "numeric" })}</strong>
              <span>{dateTitle(day, { weekday: "short" })}, {dateTitle(day, { month: "short" })}</span>
            </button></h2>
            <div class="agenda-items">
              {#each eventsOn(day) as e}
                <div class="event-row" class:picked={pickedEvent === eventKey(e)} data-event={eventKey(e)}>
                  <button class="agenda-event tinted" style={blockStyle(e)}
                    aria-current={pickedEvent === eventKey(e) ? "true" : undefined} onclick={(click) => pickEvent(e, click)}>
                    <span class="when">{when12(e)}</span>
                    <strong>{e.title}</strong>
                    {#if e.location}<span class="where">{e.location}</span>{/if}
                    {#if e.rrule}<span class="mark" role="img" aria-label="Repeats" title="Repeats"><Icon name="refresh" size={13} /></span>{/if}
                  </button>
                  {@render eventX(e)}
                </div>
              {/each}
              {#each tasksOn(day) as t}
                <div class="agenda-task" class:completed={t.status === "done"} style:--task-color={taskColor(t)}>
                  <span class="when">{t.due.length > 10 ? at12(t.due) : "Task"}</span>
                  <button class="check" disabled={pending > 0} aria-label={`${t.status === "done" ? "Reopen" : "Complete"} ${t.title}`}
                    title={t.status === "done" ? "Reopen" : "Complete"}
                    onclick={() => taskStatus(t, t.status === "done" ? "todo" : "done")}><i class="ring"></i></button>
                  <button class="agenda-open" onclick={() => (taskEditor = { ...t })}
                    oncontextmenu={(event) => void deleteTaskAtPointer(event, t)}><strong>{t.title}</strong></button>
                </div>
              {/each}
            </div>
          </section>
        {/if}{/each}
        {#if !data.events.length && !data.tasks.some((t) => t.due)}<p class="hint">Nothing scheduled.</p>{/if}
      </div>
    {/if}
    </div>
    {#if sideShown}
    <aside class="selected-plan" aria-label="Selected date plan">
      <MiniMonth selected={selectedDate} {today} refresh={loadVersion} {loadBusy} onpick={chooseDate} />
      <section class="rail-section" aria-label="Selected day">
        <h3>{dateTitle(selectedDate, { weekday: "long", month: "short", day: "numeric" })}</h3>
        {#each eventsOn(selectedDate) as e}
          <div class="event-row" class:picked={pickedEvent === eventKey(e)} data-event={eventKey(e)}>
            <button class="plan-event" style={blockStyle(e)}
              aria-current={pickedEvent === eventKey(e) ? "true" : undefined} onclick={(click) => pickEvent(e, click)}
              oncontextmenu={(event) => deleteEventAtPointer(event, e)}>
              <strong>{e.title}</strong>
              <span>{when12(e)}</span>
              {#if e.location}<span>{e.location}</span>{/if}
            </button>
            {@render eventX(e)}
          </div>
        {/each}
        {#each tasksOn(selectedDate) as t}
          <div class="plan-task" class:completed={t.status === "done"} style:--task-color={taskColor(t)}>
            <button class="check" disabled={pending > 0} aria-label={`${t.status === "done" ? "Reopen" : "Complete"} ${t.title}`}
              title={t.status === "done" ? "Reopen" : "Complete"}
              onclick={() => taskStatus(t, t.status === "done" ? "todo" : "done")}><i class="ring"></i></button>
            <button class="plan-task-open" oncontextmenu={(event) => void deleteTaskAtPointer(event, t)} onclick={() => (taskEditor = { ...t })}>
              <strong>{t.title}</strong><span>{t.due.length > 10 ? at12(t.due) : t.status === "done" ? "Completed" : t.status === "doing" ? "In progress" : "To do"}{t.repeat_frequency ? ", repeats" : ""}</span>
            </button>
            {#if t.id}{@const id = t.id}<div class="plan-task-map"><TaskMapAction task={{ id, title: t.title }} inMaps={taskMaps[id]}
              placement="left" onadded={(m) => mappedTask(id, m)} /></div>{/if}
          </div>
        {/each}
        {#if !eventsOn(selectedDate).length && !tasksOn(selectedDate).length}
          <p class="hint">Nothing planned.</p>
        {/if}
      </section>
      <section class="rail-section" aria-label="Tasks to schedule" title="Drag a task onto a time slot to schedule it">
        <header>
          <h3>Tasks to schedule</h3>
          {#if trayTasks.length}<span class="count">{trayTasks.length}</span>{/if}
          <button class="quiet-button" aria-expanded={taskTrayOpen} aria-controls={`${pane.id}-calendar-task-tray`}
            onclick={() => (taskTrayOpen = !taskTrayOpen)}>{taskTrayOpen ? "Hide" : "Show"}</button>
        </header>
        {#if taskTrayOpen}
          <div id={`${pane.id}-calendar-task-tray`} class="tray-list">
            {#each trayTasks as task}
              <button class="tray-task" draggable="true" style:--task-color={taskColor(task)}
                ondragstart={(event) => dragTask(task, event)} ondragend={finishDrag}
                onclick={() => (taskEditor = { ...task })}>
                <i class="ring"></i>
                <strong>{task.title}</strong>
                <span>{task.due ? (task.due.length === 10 ? shortDay(task.due) : label(task.due)) : "No date"}{task.priority === "normal" ? "" : ` · ${task.priority}`}</span>
              </button>
            {:else}<p class="hint">Nothing to schedule.</p>{/each}
          </div>
        {/if}
      </section>
    </aside>
    {/if}
    </div>
    </div>
  {:else}
  <header class="toolbar">
    {@render title()}
    <div class="header-actions">{@render find(false)}</div>
  </header>
  {@render messages()}
  {#if section === "tasks"}
    <div class="task-columns">
      {#each ["all"] as status}<section
          class="task-column"
          aria-label={status === "all" ? "All tasks" : `${status} tasks`}
          ondragover={(e) => e.preventDefault()}
          ondrop={(e) => {
            e.preventDefault();
            const id = e.dataTransfer?.getData("application/kitty-task");
            const t = data.tasks.find((t) => t.id === id);
            if (t && status !== "all") void taskStatus(t, status);
          }}
        >
          <h2>{status === "all" ? "All tasks" : status}</h2>
          {#each data.tasks.filter((t) => status === "all" || t.status === status) as t}<article
              class="task-card"
              draggable="true"
              ondragstart={(e) =>
                e.dataTransfer?.setData("application/kitty-task", t.id || "")}
            >
              <div>
                <input type="checkbox" checked={t.status === "done"} disabled={pending > 0}
                  aria-label={`${t.status === "done" ? "Reopen" : "Complete"} ${t.title}`}
                  onchange={() => taskStatus(t, t.status === "done" ? "todo" : "done")} />
                <button
                  class="task-title"
                  oncontextmenu={(event) => void deleteTaskAtPointer(event, t)}
                  onclick={() => (taskEditor = { ...t })}>{t.title}</button
                ><Select kind="list" label={`Status for ${t.title}`} disabled={pending > 0} value={t.status}
                  options={statusOptions} onchange={(value) => taskStatus(t, value)} />
              </div>
              <p>
                {t.due ? label(t.due, t.due.length === 10) : "No due date"} · {t.priority}
                {t.project ? "· " + t.project : ""}
                {t.repeat_frequency ? "· " + repeatLabel(t) : ""}
              </p>
              {#if t.id}{@const id = t.id}<TaskMapAction task={{ id, title: t.title }} inMaps={taskMaps[id]}
                onadded={(m) => mappedTask(id, m)} />{/if}
              <div class="tags">
                {#each t.tags as tag}<span>{tag}</span>{/each}
              </div>
            </article>{/each}
          <CalendarQuickAdd label="Add task" kind="task" {today} at={{ start: selectedDate }} onsave={quickSave} />
        </section>{/each}
    </div>
  {:else if section === "activity"}
    <h2 title="From saved records only">Activity</h2>
    <div class="activity-graph">
      {#each data.activity as a}<div class="activity-row">
          <span>{a.date}</span>
          <div>
            {#each Object.entries(a).filter(([key]) => key !== "date") as [key, value]}<span
                class="activity-bar"
                style={`width:${Math.min(Number(value) * 15, 500)}px`}
                title={`${key}: ${value}`}
                >{key.replaceAll("_", " ")} {value}</span
              >{/each}
          </div>
        </div>{/each}{#if !data.activity.length}<p>
          No recorded activity in this range.
        </p>{/if}
    </div>
  {:else if section === "availability"}
    <h2 title="Visible calendars; free events excluded">Free / busy</h2>
    <h3>Overlaps</h3>
    {#each data.conflicts as c}<p class="conflict">
        {data.events.find((e) => e.id === c.event_id)?.title} overlaps {c.with
          .map((id) => data.events.find((e) => e.id === id)?.title)
          .join(", ")} · {label(c.start)} → {label(c.end)}
      </p>{/each}{#if !data.conflicts.length}<p>No busy-event overlaps.</p>{/if}
    <h3>Free intervals</h3>
    {#each data.free as free}<div class="free-row">
        <span>{label(free.start)} → {label(free.end)}</span><button
          onclick={() => void openQuick(localInput(free.start, false, tz), localInput(free.end, false, tz))}>Schedule here</button
        >
      </div>{/each}
  {/if}
  {/if}
  <CalendarIntegrations visible={section === "integrations"} active={isActive} {demo} {tz} {anchor} {theme} {paint}
    {run} {load} onerror={(message) => (error = message)} onnotice={(message) => (notice = message)}
    onundo={(id) => (undoId = id)} />
</section>

{#if isActive}
  <ToastStack items={removed} total={UNDO_MS} label="Calendar changes" offset="var(--rika-toasts, 0px)" publish="--calendar-toasts"
    ondismiss={(item) => (removed = removed.filter((other) => other.id !== item.id))}>
    {#snippet toast(item)}
      <div class="top">
        <span>Event deleted</span>
        <button class="x" aria-label="Dismiss" onclick={() => (removed = removed.filter((other) => other.id !== item.id))}>×</button>
      </div>
      <strong>{item.title}</strong>
      <div class="acts"><button class="pill primary" onclick={() => undo(item.id)}>Undo</button></div>
    {/snippet}
  </ToastStack>
{/if}

{#if editor && isActive}
  <EditDrawer bind:this={eventDrawer} title="Event details" accent={paint(editor)} closeLabel="Close event editor" autofocus={drawerFocus}
    meta={`${data.calendars.find((c) => c.id === editor?.calendar_id)?.name ?? "Calendar"} · ${startInput ? dateTitle(startInput.slice(0, 10), { weekday: "short", month: "short", day: "numeric" }) : ""}`}
    onclose={() => (editor = null)}>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <form class="drawer-form"
        onsubmit={(e) => {
          e.preventDefault();
          void saveEvent();
        }}
      >
        <input class="drawer-title" aria-label="Title" required maxlength="500" value={titleDraft}
          placeholder="lunch with Mira fri 12:30" spellcheck="false" oninput={(e) => typeTitle(e.currentTarget.value)} />
        {#if quick}
          <QuickUnderstood text={titleDraft} spans={quick.spans} title={editor.title}
            when={`${dateTitle(startInput.slice(0, 10), { weekday: "short", month: "short", day: "numeric" })}${editor.all_day ? " · all day" : ` · ${span12(wallMinute(startInput), wallMinute(endInput))}`}`}
            where={quick.where} repeat={quick.repeat} />
        {/if}
        {#if editor.rrule}
          <label title="Choose before editing; changing it reloads saved values">Edit recurrence scope<Select label="Edit recurrence scope"
            bind:value={editScope} onchange={changeScope}
            options={[{ value: "this", label: "This one" }, { value: "future", label: "This and future" }, { value: "all", label: "Entire series" }]} /></label>
        {/if}
        {#if !editor.all_day}
          <div class="steppers" role="group" aria-label="Time">
            <span class="stepper"><button type="button" aria-label="Earlier start" onclick={() => shiftTime(-15, "start")}>−</button><b>{clock12(wallMinute(startInput))}</b><button type="button" aria-label="Later start" onclick={() => shiftTime(15, "start")}>+</button></span>
            <span class="arrow" aria-hidden="true">→</span>
            <span class="stepper"><button type="button" aria-label="Earlier end" onclick={() => shiftTime(-15, "end")}>−</button><b>{clock12(wallMinute(endInput))}</b><button type="button" aria-label="Later end" onclick={() => shiftTime(15, "end")}>+</button></span>
          </div>
        {/if}
        <div class="drawer-dates">
          <CalendarDateTime label="Start" timed={!editor.all_day} bind:value={startInput} required />
          <CalendarDateTime label={editor.all_day ? "End (following)" : "End"} timed={!editor.all_day} bind:value={endInput} required />
          <label class="inline"><input type="checkbox" bind:checked={editor.all_day}
            onchange={() => {
              if (editor) {
                startInput = editor.all_day ? startInput.slice(0, 10) : startInput + "T09:00";
                const endDay = endInput.slice(0, 10);
                endInput = editor.all_day
                  ? endInput.slice(11, 16) === "00:00" ? endDay : addDays(endDay, 1)
                  : addDays(endDay, -1) + "T10:00";
              }
            }} />All-day / multi-day</label>
        </div>
        <fieldset class="drawer-field" disabled={!!editor.rrule && editScope === "this"}>
          <legend class="eyebrow">calendar</legend>
          <div class="swatches">
            {#each data.calendars as c (c.id)}
              <button type="button" class="swatch" style:--sw={calendarColor(c)} title={c.name} aria-label={c.name}
                aria-pressed={editor.calendar_id === c.id} onclick={() => editor && (editor.calendar_id = c.id)}></button>
            {/each}
          </div>
        </fieldset>
        <ColorField subjects={data.subjects} bind:subject={editor.subject_id} bind:color={editor.color} inherited={calendarDefault} />
        <label class="drawer-field"><span class="eyebrow">place</span><input bind:value={editor.location} placeholder="Add a place" /></label>
        <div class="drawer-field" role="group" aria-label="Remind me">
          <span class="eyebrow">remind me</span>
          <div class="chips">
            {#each reminderChips as [minutes, text] (minutes)}
              <button type="button" aria-pressed={reminderList.includes(minutes)} aria-label={text}
                onclick={() => toggleReminder(minutes)}>{text.replace(" minutes", "m").replace(" hour", "h").replace(" day", "d")}</button>
            {/each}
          </div>
        </div>
        <details class="editor-options">
          <summary>Repeat & time settings{editor.rrule ? " · Repeating event" : ""}</summary>
          <div class="form-grid">
            <label>Timezone<input bind:value={editor.timezone} required /></label>
            <label title="For a fall-back time that happens twice; DST gaps are rejected">DST repeated time<Select label="DST repeated time"
              value={String(fold)} onchange={(value) => { fold = Number(value); foldChanged = true; }}
              options={[{ value: "0", label: "First" }, { value: "1", label: "Second" }]} /></label>
          </div>
          <label title="Empty for one event. UNTIL in UTC, e.g. UNTIL=20271231T235959Z">Repeat rule (RRULE)<input bind:value={editor.rrule}
            disabled={editScope === "this"} placeholder="FREQ=WEEKLY;BYDAY=MO,WE;COUNT=12" /></label>
          <label>Excluded starts, one per line (date or aware ISO timestamp)<textarea rows="2" bind:value={exdatesText}
            disabled={editScope === "this"}></textarea></label>
        </details>
        <details class="editor-options">
          <summary>Notes, privacy & custom reminders</summary>
          <label>Notes<textarea rows="3" bind:value={editor.description}></textarea></label>
          <div class="form-grid">
            <label>URL<input type="url" bind:value={editor.url} /></label>
            <label>Privacy<Select label="Privacy" kind="list" bind:value={editor.privacy}
              options={[{ value: "default", label: "Default" }, { value: "public", label: "Public" }, { value: "private", label: "Private" }, { value: "confidential", label: "Confidential" }]} /></label>
            <label><input type="checkbox" bind:checked={editor.busy} />Blocks availability (busy)</label>
          </div>
          <label>Reminder minutes before start<input bind:value={remindersText} placeholder="10,60,1440" /></label>
        </details>
        <details class="editor-options">
          <summary>Attendees, attachments & Google properties</summary>
        <label title="RSVP: needsAction, accepted, declined or tentative. Local edits never email anyone."
          >Attendees: email,name,RSVP,optional (true/false) per line<textarea
            rows="3"
            bind:value={attendeesText}
            placeholder="person@example.com,Person,needsAction"
          ></textarea></label
        >
        <label
          >Attachment links: title | https://URL per line<textarea
            rows="2"
            bind:value={attachmentsText}
          ></textarea></label
        ><label
          title="Special types need an eligible Google account">Google special event type<Select
            label="Google special event type"
            kind="list"
            bind:value={editor.event_type}
            options={[{ value: "default", label: "Normal" }, { value: "focusTime", label: "Focus time" }, { value: "outOfOffice", label: "Out of office" }, { value: "workingLocation", label: "Working location" }]}
            onchange={() => {
              const defaults: Record<string, unknown> = {
                default: {},
                focusTime: {
                  focusTimeProperties: {
                    autoDeclineMode: "declineNone",
                    chatStatus: "doNotDisturb",
                  },
                },
                outOfOffice: {
                  outOfOfficeProperties: { autoDeclineMode: "declineNone" },
                },
                workingLocation: {
                  workingLocationProperties: {
                    type: "homeOffice",
                    homeOffice: {},
                  },
                },
              };
              googleOptionsText = JSON.stringify(
                defaults[editor?.event_type || "default"],
                null,
                2,
              );
            }}
          /></label
        >
        <label
          >Google properties (exact JSON; account eligibility applies)<textarea
            rows="4"
            bind:value={googleOptionsText}
            spellcheck="false"
          ></textarea></label
        >
        </details>
        {#if editor.source_key}<p>
            Linked source: <code>{editor.source_key}</code>. Manual changes
            protect this copy from source refresh; they never rewrite original
            dates.{#if editor.source_url && safeUrl(editor.source_url)}
              <a
                href={safeUrl(editor.source_url)}
                target="_blank"
                rel="noreferrer">Open source</a
              >{/if}
          </p>{/if}
        <footer>
          <Button type="submit" intent="primary" disabled={pending > 0}>{pending > 0 ? "Saving…" : "Save changes"}</Button>
          <Button type="button" disabled={pending > 0} onclick={() => (editor = null)}>Cancel</Button>
          <Button type="button" disabled={pending > 0} onclick={() => {
            if (window.confirm("Delete the selected occurrence/scope? You can undo if it has not changed.")) void saveEvent(true);
          }}>Delete selected scope</Button>
        </footer>
      </form>
  </EditDrawer>{/if}
{#if taskEditor?.id && isActive}{@const id = taskEditor.id}
  <EditDrawer title="Task details" accent={taskColor(taskEditor) ?? ""} closeLabel="Close task editor"
    meta={`${data.calendars.find((c) => c.id === taskEditor?.calendar_id)?.name ?? "Calendar"}${taskDueInput ? ` · ${dateTitle(taskDueInput.slice(0, 10), { weekday: "short", month: "short", day: "numeric" })}` : ""}`}
    onclose={() => (taskEditor = null)}>
      <div class="task-map-row">
        <TaskMapAction task={{ id, title: taskEditor.title }} inMaps={taskMaps[id]} onadded={(m) => mappedTask(id, m)} />
      </div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <form class="drawer-form"
        onsubmit={(e) => {
          e.preventDefault();
          void saveTask();
        }}
      >
        <input class="drawer-title" aria-label="Task title" required bind:value={taskEditor.title} />
        <label class="inline"><input type="checkbox" bind:checked={taskDueTimed} onchange={() => {
          taskDueInput = taskDueInput ? taskDueTimed ? taskDueInput + "T09:00" : taskDueInput.slice(0, 10) : "";
        }} />Include due time</label>
        <div class="drawer-dates">
          <CalendarDateTime label="Due" timed={taskDueTimed} bind:value={taskDueInput} />
        </div>
        <div class="form-grid">
          <label>Calendar<Select label="Calendar" kind="list" bind:value={taskEditor.calendar_id}
            options={data.calendars.map((c) => ({ value: c.id, label: c.name, color: calendarColor(c) }))} /></label>
          {#if data.subjects.length}<label>Study subject<Select label="Study subject" kind="list" value={String(taskEditor.subject_id ?? "")}
            onchange={(value) => taskEditor && (taskEditor.subject_id = value ? Number(value) : null)}
            options={[{ value: "", label: "No subject" }, ...data.subjects.map((s) => ({ value: String(s.id), label: s.name, color: s.color }))]} /></label>{/if}
        </div>
        <details class="editor-options">
          <summary>Notes, priority & repeat</summary>
          <label>Notes<textarea rows="3" bind:value={taskEditor.description}></textarea></label>
          <div class="form-grid">
            <label>Timezone<Select kind="timezone" label="Timezone" bind:value={taskEditor.timezone} /></label>
            <label>Priority<Select label="Priority" bind:value={taskEditor.priority}
              options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }]} /></label>
            <label>Status<Select label="Status" kind="list" bind:value={taskEditor.status} options={statusOptions} /></label>
            <label>Project<input bind:value={taskEditor.project} /></label>
          </div>
          <div class="form-grid">
            <label title={editingCompletedTask ? "Completed history: change repetition on the next pending task"
              : "Needs a due date. Completing creates the next one; repetition stays local"}
              >Repeat<Select label="Repeat" kind="list" bind:value={taskEditor.repeat_frequency} disabled={editingCompletedTask}
                options={[{ value: "", label: "One-off task" }, { value: "DAILY", label: "Daily" }, { value: "WEEKLY", label: "Weekly" }, { value: "MONTHLY", label: "Monthly" }, { value: "YEARLY", label: "Yearly" }]} /></label>
            {#if taskEditor.repeat_frequency}<label
                >Every ({repeatUnits[taskEditor.repeat_frequency]}s)<input
                  type="number"
                  min="1"
                  step="1"
                  bind:value={taskEditor.repeat_interval}
                  required
                  disabled={editingCompletedTask}
                /></label
              >
              <label
                >Repeat until (inclusive; optional)<input
                  type="date"
                  bind:value={taskEditor.repeat_until}
                  disabled={editingCompletedTask}
                /></label
              >{/if}
          </div>
          <label
            >Tags (comma-separated)<input
              value={taskEditor.tags.join(", ")}
              onchange={(e) => {
                if (taskEditor)
                  taskEditor.tags = e.currentTarget.value
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean);
              }}
            /></label
          >
        </details>
        <footer>
          <Button type="submit" intent="primary" disabled={pending > 0}>{pending > 0 ? "Saving…" : "Save changes"}</Button>
          <Button type="button" disabled={pending > 0} onclick={() => (taskEditor = null)}>Cancel</Button>
          <Button type="button" disabled={pending > 0} onclick={() => {
            if (taskEditor) { taskEditor.status = taskEditor.status === "done" ? "todo" : "done"; void saveTask(); }
          }}>{taskEditor.status === "done" ? "Reopen task" : "Complete task"}</Button>
          <Button type="button" disabled={pending > 0} onclick={() => saveTask(true)}>Delete task</Button>
        </footer>
      </form>
  </EditDrawer>{/if}
{#if calendarEditor && isActive}<div class="modal-backdrop" role="presentation">
    <dialog
      use:modal
      oncancel={() => (calendarEditor = null)}
      class="dialog small"
      aria-modal="true"
      aria-labelledby={`${pane.id}-calendar-editor-title`}
      tabindex="-1"
    >
      <header>
        <h2 id={`${pane.id}-calendar-editor-title`}>Calendar settings</h2>
        <button
          aria-label="Close calendar settings"
          onclick={() => (calendarEditor = null)}>×</button
        >
      </header>
      <form
        onsubmit={(e) => {
          e.preventDefault();
          if (calendarEditor) void saveCalendar();
        }}
      >
        <label>Name<input bind:value={calendarEditor.name} required /></label
        ><ColorField plain subjects={data.subjects} bind:subject={calendarEditor.subject_id}
          bind:color={() => calendarEditor?.color, (value) => calendarEditor && (calendarEditor.color = value ?? undefined)} />
        <label
          >Timezone<input
            bind:value={calendarEditor.timezone}
            required
          /></label
        ><label
          ><input
            type="checkbox"
            checked={!!calendarEditor.visible}
            onchange={(e) => {
              if (calendarEditor)
                calendarEditor.visible = e.currentTarget.checked ? 1 : 0;
            }}
          />Visible</label
        >
        <footer>
          <button
            type="submit"
            onclick={() => {
              if (calendarEditor)
                calendarEditor = {
                  ...calendarEditor,
                  visible: !!calendarEditor.visible as unknown as number,
                };
            }}>Save calendar</button
          >{#if calendarEditor.id && calendarEditor.id !== "personal"}<button
              type="button"
              class="danger"
              onclick={() => saveCalendar(true)}
              >Delete empty calendar locally</button
            >{/if}<button type="button" onclick={() => (calendarEditor = null)}
            >Cancel</button
          >
        </footer>
      </form>
    </dialog>
  </div>{/if}

<style>
  .calendar-workspace {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    color: var(--ink);
  }
  /* The calendar page fills the pane (styles.css passes the window's height down to it). */
  .calendar-workspace[data-fills-window] {
    flex: 1 1 auto;
    gap: 0;
    min-height: 0;
  }
  h1,
  h2,
  h3,
  p {
    margin: 0 0 0.65rem;
  }
  h1 {
    font-size: 1.6rem;
  }
  h2 {
    font-size: 1.1rem;
  }
  h3 {
    margin-top: 1.2rem;
  }
  button,
  input,
  textarea {
    font: inherit;
    color: var(--ink);
  }
  button {
    background: var(--surface-raised);
    border: 1px solid var(--border);
    border-radius: 0.45rem;
    padding: 0.45rem 0.65rem;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  button:hover:not(:disabled) {
    border-color: var(--accent);
  }
  button:focus-visible,
  input:focus-visible,
  textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  input,
  textarea {
    border: 1px solid var(--border);
    background: var(--surface);
    border-radius: 0.4rem;
    padding: 0.5rem;
    max-width: 100%;
    box-sizing: border-box;
  }
  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  form > label {
    display: flex;
    align-items: stretch;
    flex-direction: column;
    margin: 0.75rem 0;
  }
  textarea {
    resize: vertical;
  }
  .toolbar,
  footer {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    flex-wrap: wrap;
  }
  .toolbar {
    flex-wrap: nowrap;
    gap: 24px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--hairline, var(--border));
  }
  .toolbar h1 {
    margin: 0;
  }
  .hint {
    color: var(--muted);
    font-size: 0.85rem;
  }
  /* The title opens the calendar's pages: the heading's own words with a small chevron, no box until hovered. */
  .title-button {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    margin-left: -10px;
    padding: 2px 10px;
    border: 0;
    border-radius: var(--r-control);
    background: transparent;
    font: inherit;
    white-space: nowrap;
  }
  .title-button::after {
    content: "";
    width: 7px;
    height: 7px;
    margin-top: -5px;
    border-right: 2px solid var(--muted);
    border-bottom: 2px solid var(--muted);
    transform: rotate(45deg);
  }
  .title-button:hover:not(:disabled),
  .title-button[aria-expanded="true"] {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .pages {
    display: grid;
    gap: 1px;
    min-width: 190px;
  }
  .page-item {
    height: var(--control-h);
    padding: 0 9px;
    border: 0;
    border-radius: var(--r-item);
    background: transparent;
    font: 400 var(--fs-control) / 1 var(--font-ui);
    text-align: left;
    white-space: nowrap;
  }
  .page-item:hover,
  .page-item:focus {
    background: var(--wash);
    outline: none;
  }
  .header-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.55rem;
  }
  .header-actions {
    margin-left: auto;
  }
  .calendar-search {
    position: relative;
    flex: 1;
    min-width: min(220px, 100%);
    max-width: 430px;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .calendar-search input {
    width: 100%;
    min-width: 0;
    padding-left: 30px;
  }
  /* Quiet words for secondary actions: no box until hovered. */
  .quiet-button {
    padding: 4px 10px;
    border: 0;
    border-radius: var(--r-control);
    background: transparent;
    color: var(--muted);
    font-size: 14px;
    white-space: nowrap;
  }
  .quiet-button:hover:not(:disabled),
  .quiet-button[aria-haspopup][aria-expanded="true"] {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
  }
  .calendars {
    display: grid;
    gap: 2px;
    min-width: 250px;
    padding: 6px;
    font-size: 14px;
  }
  .calendar-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .calendar-row label {
    flex: 1;
    min-width: 0;
    padding: 5px 0;
  }
  .calendar-row .quiet-button {
    font-size: 13px;
  }
  .calendars > .quiet-button {
    justify-self: start;
    margin-left: -6px;
  }
  .calendars .zone {
    display: grid;
    gap: 6px;
    margin-top: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: 13px;
  }
  /* The calendar page is one plain sheet in the theme's panel colour (near-white on light themes):
     its header row, then the grid, running to the window's right and bottom edges (the workbench
     drops its margins there for [data-fills-window]). Events are soft tints of their colour on it. */
  .calendar-layout {
    --bleed-inset: 26px;
    --side-width: 288px;
    --cal-paper: var(--solid-panel, var(--surface));
    /* Event fills: this much of the event's colour over the sheet; hovered, a little more. */
    --tint: 20%;
    --tint-hot: 28%;
    /* The grid's own lines sit back further than the page's hairlines. */
    --grid-line: color-mix(in srgb, var(--hairline) 62%, transparent);
    --gutter: 68px;
    /* Today's number: the accent deepened toward ink on a soft pill of the accent (4.5:1 in every theme). */
    --today-ink: color-mix(in srgb, var(--accent) 65%, var(--ink));
    --today-pill: color-mix(in srgb, var(--accent) 14%, transparent);
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    background: var(--cal-paper);
  }
  .calendar-layout:focus {
    outline: none;
  }
  .calendar-layout > .toolbar {
    flex-wrap: wrap;
    gap: 8px 20px;
    padding: 16px var(--bleed-inset) 16px 20px;
    border-bottom: 0;
  }
  .calendar-layout > .toolbar > :global(.range-bar) {
    flex: 1 1 560px;
  }
  /* The pages menu stays in the row's corner, quiet beside the period's large title. */
  .calendar-layout > .toolbar h1 {
    font-size: 15px;
    line-height: 1.2;
  }
  .calendar-layout .title-button {
    color: var(--muted);
    font-weight: 600;
  }
  .calendar-layout .title-button:hover,
  .calendar-layout .title-button[aria-expanded="true"] {
    color: var(--ink);
  }
  /* The row's tools are quiet outlined controls; New event is one of them, with its +. */
  .calendar-layout > .toolbar :global(:is(.ask-rika, .icon-button)) {
    border: 1px solid var(--hairline);
    background: transparent;
    color: var(--ink);
  }
  .calendar-layout > .toolbar :global(:is(.ask-rika, .icon-button):hover) {
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .calendar-layout > .toolbar :global(.page-action) {
    height: var(--control-h);
    min-height: var(--control-h);
    padding-inline: 10px 12px;
    font-size: max(13px, var(--fs-control));
  }
  .calendar-layout .calendar-search {
    position: relative;
    /* It gives way before the period's title does. */
    flex: 0 6 150px;
    min-width: 100px;
    color: var(--muted);
  }
  .calendar-search :global(svg) {
    position: absolute;
    left: 10px;
    pointer-events: none;
  }
  .calendar-layout .calendar-search input {
    height: var(--control-h);
    padding: 0 10px 0 30px;
    border-color: var(--hairline);
    border-radius: var(--r-field);
    background: transparent;
    font-size: max(13px, var(--fs-control));
  }
  .more {
    position: relative;
    display: inline-flex;
  }
  .calendars-anchor {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 0;
    height: 0;
  }
  .calendar-layout > .error,
  .calendar-layout > .notice {
    margin: 0 var(--bleed-inset) 12px 20px;
  }
  .calendar-surface {
    position: relative;
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: minmax(0, 1fr);
    min-height: 320px;
    overflow: hidden;
  }
  .calendar-surface.side-shown:not(.narrow) {
    grid-template-columns: minmax(0, 1fr) var(--side-width);
  }
  .calendar-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: auto;
  }
  .calendar-main.scrolls {
    padding: 4px var(--bleed-inset) 24px 20px;
  }
  /* The side panel is part of the sheet: a hairline apart, its parts spaced, not boxed. */
  .selected-plan {
    display: grid;
    align-content: start;
    gap: 24px;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 22px 24px;
    border-left: 1px solid var(--hairline);
    scrollbar-width: thin;
  }
  /* Beside a narrow grid it opens over the grid's right side instead. */
  .narrow .selected-plan {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 8;
    box-sizing: border-box;
    width: min(var(--side-width), 100%);
    padding-top: 12px;
    background: var(--cal-paper);
    box-shadow: var(--overlay-shadow, 0 18px 44px color-mix(in srgb, #000 30%, transparent));
  }
  /* The rail's parts: the mini month, the picked day, the tasks to place. */
  .rail-section h3 {
    margin: 0 0 10px;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.3;
  }
  .rail-section header {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 8px;
  }
  .rail-section header h3 {
    margin: 0;
  }
  .rail-section .count {
    color: var(--muted);
    font-size: 13px;
  }
  .rail-section header .quiet-button {
    margin-left: auto;
    padding: 2px 8px;
    font-size: 13px;
  }
  .rail-section .hint {
    margin: 0;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--calendar-color);
  }
  /* A task's mark: a hollow circle in its subject colour; done, it fills and carries a tick. */
  .ring {
    position: relative;
    flex: none;
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    border: 1.5px solid var(--task-color, var(--muted));
    border-radius: 50%;
  }
  .completed .ring {
    border-color: var(--task-color, var(--muted));
    background: var(--task-color, var(--muted));
  }
  .completed .ring::after {
    content: "";
    position: absolute;
    left: 3.5px;
    top: 1px;
    width: 3px;
    height: 6px;
    border: solid var(--cal-paper);
    border-width: 0 1.5px 1.5px 0;
    transform: rotate(45deg);
  }
  /* The circle as a control: a 24px target that completes the task, or reopens it. */
  .check {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
  }
  .check:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .check:hover:not(:disabled) .ring {
    border-color: var(--ink);
  }
  .check:disabled {
    opacity: 1;
  }
  /* The picked day's events in the side panel: the grid's chips, one under another. */
  .plan-event {
    display: grid;
    gap: 1px;
    width: 100%;
    margin-bottom: 4px;
    padding: 6px 10px 7px 9px;
    border: 0;
    border-left: 3px solid var(--block);
    border-radius: 8px;
    background: color-mix(in srgb, var(--block) var(--tint), var(--cal-paper));
    text-align: left;
  }
  .plan-event:hover {
    background: color-mix(in srgb, var(--block) var(--tint-hot), var(--cal-paper));
  }
  .tray-task {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr);
    align-items: center;
    gap: 1px 10px;
    width: 100%;
    padding: 6px 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    text-align: left;
  }
  .plan-event strong,
  .tray-task strong,
  .plan-task strong {
    overflow: hidden;
    font-size: 13px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .plan-event span,
  .tray-task span,
  .plan-task span {
    color: var(--muted);
    font-size: 13px;
  }
  .tray-task span {
    grid-column: 2;
  }
  .tray-task:hover strong,
  .plan-task-open:hover strong {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .plan-task {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    align-items: start;
    gap: 0 6px;
    padding: 2px 0 4px;
  }
  .plan-task-map { grid-column: 2; justify-self: start; }
  .plan-task-open {
    display: grid;
    gap: 1px;
    min-width: 0;
    padding: 3px 0 0;
    border: 0;
    background: transparent;
    text-align: left;
  }
  .completed strong,
  .completed .what {
    text-decoration: line-through;
    color: var(--muted);
  }
  .tray-list {
    display: grid;
    max-height: 320px;
    overflow-y: auto;
  }
  .error,
  .notice {
    padding: 1rem;
    border-radius: 0.65rem;
    border: 1px solid var(--border);
    background: var(--surface);
  }
  .error {
    color: var(--warning);
    display: flex;
    justify-content: space-between;
  }
  /* Month: seven columns across the whole sheet and six weeks down its height, split by the grid's lines. */
  .month-grid {
    display: grid;
    flex: 1 0 auto;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    grid-template-rows: auto repeat(6, minmax(64px, 1fr));
  }
  .weekday-label {
    padding: 4px 10px 8px;
    color: var(--muted);
    font-size: 13px;
  }
  .day-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    min-height: 0;
    padding: 6px 6px 4px;
    overflow: hidden;
    border-top: 1px solid var(--grid-line);
    border-left: 1px solid var(--grid-line);
  }
  .day-cell:nth-child(7n + 1) {
    border-left: 0;
  }
  /* The empty part of a cell belongs to the cell (drag to pick days); only its buttons take the pointer. */
  .day-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 26px;
    margin-bottom: 2px;
    pointer-events: none;
  }
  .day-top button {
    pointer-events: auto;
  }
  .day-head {
    min-width: 26px;
    height: 26px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--r-chip);
    background: transparent;
    color: var(--ink);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  .day-cell.selected .day-head {
    background: color-mix(in srgb, var(--ink) 10%, transparent);
  }
  /* Today's number is in the accent on a soft pill of it, as in the week's header. */
  .day-cell.today .day-head,
  .time-heading.today .time-date strong,
  .agenda .today .agenda-date strong {
    background: var(--today-pill);
    color: var(--today-ink);
    font-weight: 600;
  }
  .outside > * {
    opacity: 0.4;
  }
  .day-more {
    padding: 0 2px;
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: 13px;
  }
  .day-more:hover {
    color: var(--ink);
  }
  /* A month line: an event is the grid's chip in small (its tint and bar); a task is its circle and title. */
  .month-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    height: 22px;
    padding: 0 6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 13px;
    text-align: left;
  }
  .month-chip:hover {
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .month-chip.tinted {
    padding-left: 5px;
    border-left: 3px solid var(--block);
    background: color-mix(in srgb, var(--block) var(--tint), var(--cal-paper));
  }
  .month-chip.tinted:hover {
    background: color-mix(in srgb, var(--block) var(--tint-hot), var(--cal-paper));
  }
  .month-chip .ring {
    width: 12px;
    height: 12px;
  }
  .what {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    flex: none;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  /* On an event's tint its time and place read in a deeper shade of the event's colour, not grey
     (grey falls under 4.5:1 on the tints of dark themes). */
  .event-chip .timed-content span,
  .event-chip > .mark,
  .tinted .when,
  .tinted .where,
  .tinted .mark,
  .plan-event span {
    color: color-mix(in srgb, var(--ink) 60%, var(--block));
  }
  .selecting {
    background: color-mix(in srgb, var(--ink) 12%, transparent) !important;
  }
  /* An event with its x (calendar/EventDelete.svelte). Selected, it carries a ring inside its edge until Escape or a press elsewhere. */
  .event-row {
    position: relative;
    min-width: 0;
    border-radius: var(--r-item);
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
  }
  /* An event: a pastel tint of its colour over the sheet and a bar in the full colour down its left side. */
  .event-chip {
    display: flex;
    min-width: 0;
    border: 0;
    border-left: 3px solid var(--block);
    border-radius: 8px;
    background: color-mix(in srgb, var(--block) var(--tint), var(--cal-paper));
    color: var(--ink);
  }
  .event-chip:hover {
    background: color-mix(in srgb, var(--block) var(--tint-hot), var(--cal-paper));
  }
  /* A task: the sheet itself inside a hairline, its bar in its subject colour (else quiet), its circle first. */
  .task-block {
    display: flex;
    align-items: flex-start;
    min-width: 0;
    border: 1px solid var(--hairline);
    border-left: 3px solid var(--task-color, var(--subtle));
    border-radius: 8px;
    background: var(--cal-paper);
    color: var(--ink);
  }
  .task-block:hover {
    background: color-mix(in srgb, var(--ink) 4%, var(--cal-paper));
  }
  .task-block .check {
    margin: 1px -4px 0 2px;
  }
  .task-block.short .check {
    align-self: center;
    margin-top: 0;
  }
  .task-block > .timed-content {
    padding-left: 6px;
  }
  /* A dated task without a time, in the all-day row: the circle and its title on a faint wash. */
  .task-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 0 8px;
    border: 0;
    border-radius: 6px;
    background: color-mix(in srgb, var(--task-color, var(--ink)) 8%, var(--cal-paper));
    color: var(--ink);
    font-size: 13px;
    text-align: left;
  }
  .task-chip:hover {
    background: color-mix(in srgb, var(--task-color, var(--ink)) 14%, var(--cal-paper));
  }
  .task-chip .ring {
    width: 12px;
    height: 12px;
  }
  /* The week owns the surface's height and scrolls inside it. */
  .time-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    /* The all-day row grows once events load; anchoring would then push the opened hour down. */
    overflow-anchor: none;
  }
  .time-grid {
    --time-columns: var(--gutter) repeat(var(--days), minmax(90px, 1fr));
    display: grid;
    grid-template-columns: var(--time-columns);
    min-width: calc(var(--days) * 90px + var(--gutter));
    background: var(--cal-paper);
  }
  /* The day names, one hairline under them, then the all-day row: no boxed column headers. */
  .time-header {
    display: grid;
    grid-template-columns: var(--time-columns);
    grid-column: 1 / -1;
    position: sticky;
    top: 0;
    z-index: 5;
    background: var(--cal-paper);
    border-bottom: 1px solid var(--grid-line);
    /* Covers the sub-pixel seam a fractional scroll leaves above a sticky row. */
    box-shadow: 0 -2px 0 var(--cal-paper);
  }
  .time-zone,
  .all-day-label {
    align-content: center;
    padding-right: 10px;
    color: var(--subtle);
    font-size: 13px;
    text-align: right;
    white-space: nowrap;
  }
  .time-zone,
  .time-heading {
    border-bottom: 1px solid var(--hairline);
  }
  .time-heading {
    min-width: 0;
    padding: 6px 4px 10px;
  }
  .time-date {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    font-size: 15px;
  }
  .time-date span {
    color: var(--muted);
  }
  .time-date strong {
    display: grid;
    place-items: center;
    min-width: 30px;
    height: 28px;
    padding: 0 5px;
    border-radius: var(--r-chip);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .time-heading.selected .time-date strong {
    background: color-mix(in srgb, var(--ink) 9%, transparent);
  }
  .time-heading.today .time-date span {
    color: var(--ink);
  }
  .all-day-cell {
    position: relative;
    min-width: 0;
    min-height: 30px;
    padding: 3px 3px 1px;
    border-left: 1px solid var(--grid-line);
  }
  /* The add affordance appears with the pointer or the keyboard, over the cell's right end. */
  .all-day-add {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--cal-paper);
    color: var(--muted);
    font-size: 17px;
    line-height: 1;
    opacity: 0;
  }
  .all-day-cell:hover .all-day-add,
  .all-day-add:focus-visible {
    opacity: 1;
  }
  .all-day-add:hover {
    color: var(--ink);
  }
  .all-day-items {
    min-width: 0;
    max-height: 100px;
    overflow: auto;
  }
  /* The cell's + sits in the same corner: an all-day event's x stands beside it. */
  .all-day-items .event-row {
    --event-x-right: 24px;
  }
  .all-day-event,
  .all-day-items .task-chip {
    width: 100%;
    height: 24px;
    margin: 0 0 2px;
    font-size: 13px;
    white-space: nowrap;
  }
  .all-day-event {
    display: block;
    padding: 0 8px;
    overflow: hidden;
    border-radius: 6px;
    font-weight: 500;
    text-align: left;
    text-overflow: ellipsis;
  }
  /* Hour labels ("10 AM") sit centred on their lines; the one under the now time steps aside for it. */
  .time-axis {
    position: relative;
  }
  .time-label,
  .now-time {
    padding-right: 10px;
    font-size: 13px;
    line-height: 1;
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .time-label {
    box-sizing: border-box;
    height: calc(2 * var(--slot-height));
    color: var(--muted);
    transform: translateY(-0.5em);
  }
  /* The day's first line is the header's edge: 12 AM sits just under it instead of across it. */
  .time-label:first-child {
    padding-top: 5px;
    transform: none;
  }
  .time-label.hidden {
    visibility: hidden;
  }
  .now-time {
    position: absolute;
    right: 3px;
    padding: 3px 6px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent, var(--canvas));
    font-weight: 600;
    letter-spacing: -0.01em;
    transform: translateY(-50%);
  }
  .time-day {
    position: relative;
    height: calc(48 * var(--slot-height));
    min-width: 0;
    border-left: 1px solid var(--grid-line);
  }
  /* One layer under all the days paints the hour lines, so each runs unbroken across the week
     (lines drawn per cell came out in some columns and not others at fractional screen scales). */
  .time-days {
    display: grid;
    grid-column: 2 / -1;
    grid-template-columns: subgrid;
    background: linear-gradient(to bottom, var(--hairline) 1px, transparent 1px) 0 0 / 100% calc(2 * var(--slot-height));
  }
  .time-cell {
    box-sizing: border-box;
    height: var(--slot-height);
    position: relative;
  }
  .drop-target {
    background: color-mix(in srgb, var(--accent) 20%, var(--cal-paper));
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .invalid-drop {
    background: color-mix(in srgb, var(--danger, #d14b5a) 16%, var(--cal-paper));
    box-shadow: inset 0 0 0 2px var(--danger, #d14b5a);
  }
  .drop-status { position: fixed; bottom: 1rem; left: 50%; transform: translateX(-50%); z-index: 40; max-width: calc(100vw - 2rem); margin: 0; padding: 0.6rem 0.9rem; pointer-events: none; color: var(--ink); background: var(--surface-raised); border: 1px solid var(--hairline); border-radius: 6px; font-size: 14px; }
  [draggable="true"] { cursor: grab; }
  [draggable="true"]:active { cursor: grabbing; }
  .slot-button {
    position: absolute;
    inset: 0;
    width: 100%;
    border: 0;
    border-radius: 0;
    background: transparent;
    touch-action: none;
  }
  /* An empty slot shows nothing under the pointer (a resting pointer left a stray block); the keyboard's slot is marked. */
  .slot-button:focus-visible {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .slot-button:focus-visible {
    outline-offset: -2px;
    z-index: 2;
  }
  .timed {
    position: absolute;
    z-index: 1;
    box-sizing: border-box;
    overflow: hidden;
    /* A lane's own width decides how its title wraps (see the container rule below). */
    container-type: inline-size;
  }
  /* A block reads its title in ink (as many lines as it has room for, up to three) over its time, muted. */
  .timed > .timed-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    align-self: stretch;
    gap: 1px;
    min-width: 0;
    padding: 5px 8px;
    overflow: hidden;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: inherit;
    line-height: 1.3;
    text-align: left;
  }
  .timed > .timed-content.marked {
    padding-right: 24px;
  }
  .timed-content strong {
    display: -webkit-box;
    max-width: 100%;
    overflow: hidden;
    font-size: 14px;
    font-weight: 500;
    overflow-wrap: break-word;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--lines, 1);
    line-clamp: var(--lines, 1);
  }
  /* In a lane too narrow for a word, the title is one line ending in an ellipsis instead of broken letters. */
  @container (max-width: 96px) {
    .timed-content strong {
      display: block;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  .timed-content span {
    max-width: 100%;
    overflow: hidden;
    color: var(--muted);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The block clips what lies outside it, the focus ring included: draw it inside. */
  .timed > .timed-content:focus-visible {
    outline-offset: -2px;
  }
  /* Under 45 minutes there is one line: the title, then the time. */
  .timed.short > .timed-content {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding-block: 0;
  }
  .timed.short strong {
    flex: 0 1 auto;
    min-width: 0;
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }
  .timed.short span {
    flex: 1 1 0;
    min-width: 0;
  }
  /* What the block knows besides its time, at its top-right: it repeats. The x takes the corner on hover. */
  .mark {
    position: absolute;
    top: 5px;
    right: 6px;
    display: grid;
    color: var(--muted);
    pointer-events: none;
  }
  .timed.short > .mark {
    top: calc(50% - 6.5px);
  }
  :global([data-event]:is(:hover, :focus-within, .picked)) > .mark {
    opacity: 0;
  }
  /* The bottom edge resizes. */
  .timed .resize {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 6px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    cursor: ns-resize;
  }
  /* Now: one accent line across today's column with a dot where it starts; its time is in the gutter. */
  .now-line {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 3;
    border-top: 2px solid var(--accent);
    transform: translateY(-1px);
    pointer-events: none;
  }
  .now-line::before {
    content: "";
    position: absolute;
    left: -5px;
    top: -6px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--accent);
  }
  /* Agenda: a day per row, its events the grid's chips in a column, its tasks their circle and title. */
  .agenda section {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    gap: 0 16px;
    padding: 14px 0;
    border-bottom: 1px solid var(--grid-line);
  }
  .agenda h2 {
    margin: 0;
  }
  .agenda-date {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0;
    border: 0;
    background: transparent;
  }
  .agenda-date strong {
    display: grid;
    place-items: center;
    min-width: 32px;
    height: 30px;
    padding: 0 5px;
    border-radius: var(--r-chip);
    font-size: 20px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .agenda-date span {
    color: var(--muted);
    font-size: 14px;
    font-weight: 400;
  }
  .agenda-items {
    display: grid;
    gap: 4px;
  }
  .agenda-event,
  .agenda-task {
    display: grid;
    grid-template-columns: 132px minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 36px;
    padding: 4px 12px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    font-size: 14px;
    text-align: left;
  }
  .agenda-event.tinted {
    padding-left: 9px;
    border-left: 3px solid var(--block);
    background: color-mix(in srgb, var(--block) var(--tint), var(--cal-paper));
  }
  .agenda-event.tinted:hover {
    background: color-mix(in srgb, var(--block) var(--tint-hot), var(--cal-paper));
  }
  .agenda-event .when,
  .agenda-task .when {
    font-size: 13px;
  }
  .agenda-event strong,
  .agenda-task strong {
    min-width: 0;
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .agenda-event .where {
    color: var(--muted);
    font-size: 13px;
    white-space: nowrap;
  }
  .agenda-event .mark {
    position: static;
  }
  /* A task row: its time, then its circle beside the title that opens it. */
  .agenda-task {
    grid-template-columns: 132px auto minmax(0, 1fr);
    gap: 0 12px;
    padding-block: 2px;
    border: 1px solid var(--grid-line);
  }
  .agenda-task .check {
    margin: 0 -8px 0 -6px;
  }
  .agenda-open {
    min-width: 0;
    padding: 6px 0;
    overflow: hidden;
    border: 0;
    background: transparent;
    text-align: left;
  }
  .agenda-open:hover strong {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .agenda > .hint {
    margin: 0;
    padding: 12px 0;
  }
  .task-columns {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .task-column {
    background: var(--canvas);
    padding: 0.7rem;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
  }
  .task-card {
    padding: 0.7rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 0.45rem;
    margin: 0.6rem 0;
  }
  .task-card > div:first-child {
    display: flex;
    gap: 0.5rem;
    align-items: start;
  }
  .task-title {
    border: 0;
    padding: 0;
    background: transparent;
    font-weight: 600;
    text-align: left;
    margin-right: auto;
  }
  .task-card p {
    font-size: 13px;
    color: var(--muted);
    margin: 0.5rem 0;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .tags span {
    font-size: 13px;
    padding: 0.15rem 0.3rem;
    background: var(--surface-raised);
    border-radius: 0.3rem;
  }
  .activity-row {
    display: flex;
    gap: 1rem;
    align-items: center;
    margin: 0.6rem 0;
  }
  .activity-row > div {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .activity-bar {
    min-width: 8rem;
    background: var(--accent);
    color: var(--surface);
    font-size: 13px;
    padding: 0.35rem;
    white-space: nowrap;
  }
  .conflict {
    padding: 0.8rem;
    border: 1px solid var(--warning);
    border-radius: 0.5rem;
    margin: 0.6rem 0;
  }
  details {
    margin: 0.8rem 0;
  }
  summary {
    cursor: pointer;
    font-weight: 600;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
    background: #0009;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }
  .dialog {
    width: min(660px, 100%);
    max-height: 92vh;
    overflow: auto;
    background: var(--surface);
    color: var(--ink);
    padding: 1.2rem;
    border: 1px solid var(--border);
    border-radius: 0.8rem;
    box-shadow: 0 20px 80px #0005;
  }
  .dialog::backdrop {
    background: #0009;
  }
  .dialog.small {
    width: min(450px, 100%);
  }
  .dialog header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .dialog header button {
    font-size: 1.3rem;
    padding: 0.1rem 0.5rem;
  }
  .editor-options {
    border: 1px solid var(--border);
    border-radius: 0.6rem;
    padding: 0.85rem;
    margin: 0.7rem 0;
  }
  .editor-options summary {
    font-size: 0.85rem;
    color: var(--muted);
  }
  .editor-options[open] summary {
    margin-bottom: 0.8rem;
    color: var(--ink);
  }
  .editor-options > label {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    margin: 0.8rem 0;
  }
  .dialog footer {
    margin-top: 1rem;
    position: sticky;
    bottom: -1.2rem;
    background: var(--surface);
    border-top: 1px solid var(--border);
    padding: 1rem 0 0.25rem;
    z-index: 2;
  }
  .danger {
    color: var(--warning);
  }
  @media (min-width: 900px) {
    .calendar-workspace.drawer-open {
      padding-right: calc(min(400px, 100vw - 1.5rem) + 0.75rem);
    }
    /* The drawer stands in for the side panel while it is open. */
    .drawer-open .calendar-surface.side-shown:not(.narrow) {
      grid-template-columns: minmax(0, 1fr);
    }
    .drawer-open .selected-plan {
      display: none;
    }
  }
  .drawer-form {
    display: grid;
    gap: 10px;
  }
  .drawer-form .editor-options {
    margin: 0;
  }
  .drawer-form footer {
    position: sticky;
    bottom: -16px;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0.7rem 0 0.2rem;
    border-top: 1px solid var(--hairline);
    background: color-mix(in srgb, var(--solid-raised) 92%, transparent);
  }
  .drawer-title {
    padding: 0 0 4px;
    border: 0;
    border-bottom: 1px solid var(--hairline);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: 700 1.2rem var(--font-ui);
  }
  .drawer-title:focus-visible {
    outline: none;
    border-bottom-color: var(--accent);
  }
  .steppers {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .stepper {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--hairline);
    border-radius: 999px;
  }
  .stepper button {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
  }
  .stepper button:hover {
    color: var(--ink);
  }
  .stepper b {
    font: 600 13px var(--font-ui);
  }
  .steppers .arrow {
    color: var(--subtle);
  }
  .drawer-dates {
    display: grid;
    gap: 6px;
    font-size: 13px;
  }
  .drawer-dates .inline {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .drawer-field {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .drawer-field .eyebrow {
    color: var(--muted);
    padding: 0;
  }
  .swatches,
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .swatch {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--sw);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--solid-void) 30%, transparent);
  }
  .swatch[aria-pressed="true"] {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }
  .chips button {
    padding: 2px 9px;
    border: 1px solid var(--hairline);
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font-size: 13px;
  }
  .chips button[aria-pressed="true"] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--ink);
  }
  @media (max-width: 760px) {
    .agenda section {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }
    .agenda-event .where {
      display: none;
    }
    .toolbar {
      align-items: start;
    }
    .header-actions {
      margin-left: 0;
    }
    .calendar-layout {
      --bleed-inset: 10px;
    }
    .calendar-layout .calendar-search {
      flex-basis: 100px;
      min-width: 90px;
    }
    .modal-backdrop {
      padding: 0.3rem;
    }
    .dialog {
      padding: 0.8rem;
    }
    .activity-row {
      align-items: start;
      flex-direction: column;
    }
  }
</style>
