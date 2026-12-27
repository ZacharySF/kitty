<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import EmptyState from "./EmptyState.svelte";
  import Icon from "./Icon.svelte";
  import PageActions from "./PageActions.svelte";
  import { api, ApiError } from "./api";
  import { usePageMenu, usePageTabs, useWorkspaceContext } from "./workspaceContext.svelte";
  import { togglePanelFullscreen } from "./panelFullscreen";
  import { itemPaint, subjectOf, type Subject } from "./calendar/palette";
  import { periodLabel, stepDate, viewDays, VIEWS, type CalendarView } from "./calendar/views";
  import YearHeatmap from "./calendar/YearHeatmap.svelte";
  import MiniMonth from "./calendar/MiniMonth.svelte";
  import DayPlan from "./calendar/DayPlan.svelte";
  import TaskList from "./calendar/TaskList.svelte";
  import CalendarList from "./calendar/CalendarList.svelte";
  import EventEditor from "./calendar/EventEditor.svelte";
  import TaskEditor from "./calendar/TaskEditor.svelte";
  import RepeatDelete from "./calendar/RepeatDelete.svelte";
  import { nextFreeGap, PLAN_END, PLAN_LENGTH, PLAN_START } from "./calendar/plan";
  import { addDays, clock12, dateAt, dayLoad, placeTimed, shiftWall, slot, span12, wallParts, type TimedPlacement } from "./calendar/dates";
  import ToastStack from "./ui/ToastStack.svelte";
  import CalendarQuickAdd from "./calendar/CalendarQuickAdd.svelte";
  import { wallAt, type QuickKind, type QuickPlan, type QuickSlot } from "./calendar/quickAdd";
  import { useFocus } from "./rika/focus.svelte";
  import CalendarIntegrations from "./calendar/CalendarIntegrations.svelte";
  import EventDelete from "./calendar/EventDelete.svelte";
  import TaskCheck from "./calendar/TaskCheck.svelte";
  import { deleteBody, deleteTarget, eventKey, lockedCalendars, taskKey, type DeleteScope } from "./calendar/eventDelete";
  import type { Cal, CalendarEvent as Event, CalendarTask as Task, EventDraft } from "./calendar/types";
  let { revision = 0, demo = false, active = true }: {
    revision?: number; demo?: boolean; active?: boolean;
  } = $props();
  const pane = useWorkspaceContext();
  const isActive = $derived(active && pane.active);
  type Snapshot = { calendars: Cal[]; events: Event[]; tasks: Task[]; subjects: Subject[] };
  let data = $state<Snapshot>({ calendars: [], events: [], tasks: [], subjects: [] });
  /** Seven columns cannot be read on a phone: it opens on the day. */
  let view = $state<CalendarView>(matchMedia("(max-width: 760px)").matches ? "day" : "week");
  /** The calendar and its two quiet pages, opened from ⋯; each has an address, `#calendar/<slug>`. */
  const SECTIONS = [
    { id: "calendar", label: "Calendar", slug: "" },
    { id: "tasks", label: "Tasks", slug: "tasks" },
    { id: "integrations", label: "Import and sync", slug: "imports" },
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
  $effect(() => {
    if (section === "calendar") return;
    // The other pages have no search field to show what it hides.
    closeSearch();
    pane.setTrail("calendar", [{ label: SECTIONS.find((s) => s.id === section)!.label }], () => showSection("calendar"));
    return () => pane.clearTrail("calendar");
  });
  const initialDate = new Date();
  const initialDay = `${initialDate.getFullYear()}-${String(initialDate.getMonth() + 1).padStart(2, "0")}-${String(initialDate.getDate()).padStart(2, "0")}`;
  /** The day the period on screen is built around, and the day an add without a date lands on. */
  let anchor = $state(initialDay);
  let selectedDate = $state(initialDay);
  let tz = $state(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const deviceZone = untrack(() => tz);
  let search = $state("");
  let searching = $state(false);
  let error = $state("");
  let notice = $state("");
  let pending = $state(0);
  let undoId = $state<number | null>(null);
  /** The one editor open in the side column: an event, a task or the list of calendars. */
  let editor = $state.raw<Event | null>(null);
  let taskEditor = $state.raw<Task | null>(null);
  let calendarsOpen = $state(false);
  let draft = $state.raw<EventDraft | null>(null);
  /** The event or task a click selected (`eventKey`, `taskKey`): Delete or Backspace removes it; Escape or a click elsewhere lets go. */
  let picked = $state<string | null>(null);
  /** Whether the editor takes focus when it opens: not after a pointer click, which leaves it on what was clicked. */
  let editorFocus = $state(true);
  /** The repeating event or task whose deletion waits for which of its days go. */
  let deleting = $state.raw<{ title: string; choose: (scope: DeleteScope) => void } | null>(null);
  const locked = $derived(lockedCalendars(data.calendars));
  /** How long the Undo toast of something deleted stays. */
  const UNDO_MS = 8000;
  let removed = $state<{ id: number; left: number; title: string; what: string }[]>([]);
  let rangeStart = $state<string | null>(null);
  let rangeEnd = $state<string | null>(null);
  let rangeAllDay = $state(false);
  let dragEvent: Event | null = null;
  let dragMode = "move";
  let dragTarget = $state("");
  let invalidDropTarget = $state("");
  /** Why what is dragged cannot land here. */
  let dragMessage = $state("");
  /**
   * The side panel (mini month, tasks to schedule): ] folds or opens it. Beside a wide grid the choice is
   * remembered; on a narrow one it opens over the grid for the moment.
   */
  const SIDE_KEY = "kitty.calendar.side";
  const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
  const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* The state still applies in this session. */ } };
  let sideOpen = $state(stored(SIDE_KEY) === "1");
  let sideOver = $state(false);
  let width = $state(0);
  const narrow = $derived(width > 0 && width < 900);
  const sideShown = $derived(narrow ? sideOver : sideOpen);
  function toggleSide() {
    closeEditors();
    if (narrow) sideOver = !sideOver;
    else {
      sideOpen = !sideOpen;
      remember(SIDE_KEY, sideOpen ? "1" : "0");
    }
  }
  function closeEditors() {
    editor = null;
    taskEditor = null;
    calendarsOpen = false;
  }
  function openTask(task: Task, focus = true) {
    closeEditors();
    editorFocus = focus;
    taskEditor = task;
  }
  /** The quick add; a clicked slot or range fills in its time, else the selected day. */
  let quickOpen = $state(false);
  let quickKind = $state<QuickKind>("event");
  let quickPick = $state<QuickSlot | null>(null);
  const quickSlot = $derived(quickPick ?? { start: selectedDate });
  $effect(() => {
    if (quickOpen) return;
    quickPick = null;
    quickKind = section === "tasks" ? "task" : "event";
  });
  /** Saving reports to the header's status dot. */
  $effect(() => {
    if (!active) return;
    pane.setStatus(error ? { state: "failed", detail: error } : pending > 0 ? { state: "unsaved", detail: "Saving…" } : { state: "saved" });
    return () => pane.setStatus(null);
  });
  /** Ticks on their way to the server: the status each task is about to have, so its box answers at once. */
  let ticks = $state.raw<Record<string, { status: string }>>({});
  const tasks = $derived(data.tasks.map((task) => (ticks[task.id!] ? { ...task, status: ticks[task.id!].status } : task)));
  /** Tasks ticked in the list on screen: it keeps them, struck through, so a second press can reopen them. */
  const justTicked = new SvelteSet<string>();
  $effect(() => {
    void [section, view, sideShown, isActive];
    untrack(() => justTicked.clear());
  });
  /** Open tasks without a time yet (undated or dated only); a task with a time is on the grid, so scheduled. */
  const trayTasks = $derived(tasks.filter((task) =>
    (task.status !== "done" || justTicked.has(task.id!)) && task.status !== "cancelled" && task.due.length <= 10,
  ));
  const hours = Array.from({ length: 48 }, (_, i) => i);
  let focusedSlot = $state(18);
  let clock = $state(new Date().toISOString());
  /** Height of a half-hour row in px: an hour is 72px. */
  const SLOT = 36;
  /** The working day: the time grid opens with 8 AM near its top. */
  const WORK_START = 8 * 60;
  let scroller = $state<HTMLDivElement>();
  /**
   * The time grid opens on the working day (half an hour above 8 AM), not midnight. Once today is
   * under way past what that shows, it opens on now instead, with an hour and a half above it.
   */
  function scrollToNow() {
    if (!scroller) return;
    const shown = (scroller.clientHeight / SLOT) * 30;
    const start = WORK_START - 30;
    const minute = days.includes(today) && currentMinute > start + shown - 60 ? currentMinute - 90 : start;
    scroller.scrollTop = Math.round((Math.max(0, minute) / 30) * SLOT);
  }
  function openAtNow(_node: HTMLDivElement) {
    const frame = requestAnimationFrame(scrollToNow);
    return { destroy: () => cancelAnimationFrame(frame) };
  }
  let loadCounter = 0;
  const days = $derived(viewDays(view, anchor));
  /** The page's zone, named in the grid's corner when it is not this computer's ("GMT-6"). */
  const zoneShort = $derived(new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" })
    .formatToParts(new Date(clock)).find((part) => part.type === "timeZoneName")?.value ?? tz);
  const dateTitle = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(dateAt(day));
  const period = $derived(periodLabel(view, anchor, days));
  const unit = $derived(view === "plan" ? "day" : view === "agenda" ? "month" : view);
  const today = $derived(parts(clock).date);
  const currentMinute = $derived(parts(clock).hour * 60 + parts(clock).minute);
  const showsToday = $derived(view === "month" ? anchor.slice(0, 7) === today.slice(0, 7) : days.includes(today));
  useFocus(() => editor?.id
    ? { kind: "calendar_event", id: editor.id, title: editor.title || "Untitled event",
        detail: [editor.all_day ? `${editor.start.slice(0, 10)} all day` : `${editor.start} to ${editor.end}`, editor.location].filter(Boolean).join(" · ") }
    : section === "calendar" ? { kind: "calendar_range", title: period, detail: `${view} view, ${days[0]} to ${days[days.length - 1]}` } : null);
  usePageTabs(() => ({ label: "Calendar views", items: VIEWS, current: view, select: (id) => setView(id as CalendarView) }));
  usePageMenu(() => [
    ...(undoId ? [{ label: "Undo last change", kbd: "Ctrl Z", onselect: () => undoId && void undo(undoId) }] : []),
    ...(section === "calendar" ? [
      { label: "Search", onselect: openSearch },
      { label: sideShown ? "Hide side panel" : "Show side panel", kbd: "]", onselect: toggleSide },
      { label: "Full screen", kbd: "Ctrl F", onselect: () => page && togglePanelFullscreen(page) },
      { separator: true as const },
      { label: "Calendars", onselect: () => { closeEditors(); calendarsOpen = true; } },
      { label: "All tasks", onselect: () => showSection("tasks") },
    ] : []),
    ...(section === "integrations" ? [] : [{ label: "Import and sync", onselect: () => showSection("integrations") }]),
  ]);
  let page = $state<HTMLElement>();
  let searchField = $state<HTMLInputElement>();
  async function openSearch() {
    searching = true;
    await tick();
    searchField?.focus();
  }
  function closeSearch() {
    searching = false;
    search = "";
  }
  function chooseDate(day: string) {
    anchor = day;
    selectedDate = day;
  }
  /** Today, at the hour the grid opens on. */
  async function goToday() {
    chooseDate(today);
    await tick();
    scrollToNow();
  }
  function openDay(day: string) {
    chooseDate(day);
    view = "day";
  }
  /** Wall parts in the display timezone unless another zone is given. */
  function parts(value: string, zoneName = tz) {
    return wallParts(value, zoneName);
  }
  async function resolveTime(value: string, zoneName = tz, fold = 0) {
    return (await api<{ value: string }>("/calendar/time", { value, timezone: zoneName, fold })).value;
  }
  function label(value: string, allDay = false) {
    return allDay
      ? dateTitle(value, { weekday: "short", month: "short", day: "numeric" })
      : new Intl.DateTimeFormat(undefined, { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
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
  /** Events as drawn: the one open in the editor shows what is typed there, saved or not. */
  const shownEvents = $derived.by(() => {
    const open = draft;
    return open ? data.events.map((e) => (e.id === open.id && e.occurrence === open.occurrence ? { ...e, ...open } : e)) : data.events;
  });
  function tasksOn(day: string) {
    return tasks.filter(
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
            ...tasks.filter((t) => t.due.length > 10 && t.status !== "cancelled" && parts(t.due).date === day)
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
  /** An event's colour: its (or its calendar's) study subject's, else its palette slot, else its calendar's. */
  const paint = (e: Pick<Event, "calendar_id" | "subject_id" | "color">) => itemPaint(e, data.calendars, data.subjects).color;
  /** A task's colour when it is linked to a study subject; unlinked tasks stay muted. */
  const taskColor = (t: Task) => subjectOf(t, data.subjects)?.color;
  /** An event's colour, which tints its fill. */
  const blockStyle = (e: Event) => `--block:${paint(e)}`;
  /** The next load supersedes one still running. */
  async function load() {
    const serial = ++loadCounter;
    try {
      const [start, end] = await Promise.all([resolveTime(`${days[0]}T00:00`), resolveTime(`${addDays(days[days.length - 1], 1)}T00:00`)]);
      const result = await api<Snapshot>(
        `/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&timezone=${encodeURIComponent(tz)}&search=${encodeURIComponent(search)}`,
      );
      if (serial === loadCounter) data = result;
    } catch (e) {
      if (serial === loadCounter) error = e instanceof Error ? e.message : String(e);
    }
  }
  const yearMinutes = $derived(view === "year" ? dayLoad(data.events, tz) : {});
  /** Open tasks on the plan day (undated, dated that day, or timed that day), with planned start minute. */
  const planTasks = $derived(view === "plan"
    ? tasks
        .filter((t) => t.id && t.status !== "cancelled" &&
          (!t.due || (t.due.length === 10 ? t.due : parts(t.due).date) === anchor) &&
          (t.status !== "done" || !!t.due || justTicked.has(t.id)))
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
      notice = `No free half hour left before ${clock12(PLAN_END)}.`;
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
  async function changed(work: () => Promise<{ undo_id?: number; next_task?: Task | null }>) {
    return run(async () => {
      const result = await work();
      undoId = result.undo_id || null;
      await load();
      if (result.next_task) notice = `Next one: ${label(result.next_task.due, result.next_task.due.length === 10)}`;
      return result;
    });
  }
  function navigate(step: number) {
    chooseDate(stepDate(view, anchor, step));
  }
  function setView(next: CalendarView) {
    view = next;
    anchor = selectedDate;
  }
  let eventEditor = $state<EventEditor>();
  let taskForm = $state<TaskEditor>();
  /**
   * A clicked event or task keeps focus while its editor is open, so Delete reaches it. Typing (or Enter) there
   * goes to the editor's title.
   */
  function typeInEditor(event: KeyboardEvent, target: HTMLElement) {
    const open = editor ? eventKey(editor) : taskEditor && taskKey(taskEditor);
    if (!open || event.ctrlKey || event.metaKey || event.altKey || (event.key.length !== 1 && event.key !== "Enter") ||
        !target.matches("[data-event] > button:not(.event-x, .resize)") || target.parentElement?.dataset.event !== open) return false;
    // Enter would press it again and reopen the editor over what was typed.
    if (event.key === "Enter") event.preventDefault();
    (editor ? eventEditor : taskForm)?.focusField();
    return true;
  }
  /** A key on the page itself (its header included), not in a field, a dialog, a menu or another part of the window. */
  const onPage = (target: HTMLElement) =>
    (target === document.body || !!page?.closest("[data-kitty-panel]")?.contains(target) || !!page?.contains(target)) && !target.isContentEditable &&
    !target.closest("input:not([type=checkbox]), textarea, select, dialog, [role=dialog], [role=menu], [popover]");
  /** Single keys: N adds; on the calendar itself D/W/M/A/Y/P views, J/K step, T today, ] side panel. */
  function calendarKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (section === "integrations" || typeInEditor(event, target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented || !onPage(target)) return;
    const key = event.key.toLowerCase();
    const hit = VIEWS.find((v) => v.id[0] === key);
    if (key === "n") openQuick(selectedDate);
    else if (section === "tasks") return;
    else if (hit) setView(hit.id);
    else if (key === "j") navigate(-1);
    else if (key === "k") navigate(1);
    else if (key === "t") void goToday();
    else if (key === "]") toggleSide();
    else return;
    event.preventDefault();
  }
  /** Opens the quick add at `start` (a day or a wall time), ending at `end` when a range was picked. */
  function openQuick(start: string, end?: string) {
    if (!isActive) return;
    error = "";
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
    if (more && kind === "task") openTask(result as Task);
    else if (more) openEvent(data.events.find((e) => e.id === (result as Event).id) ?? (result as Event));
    return true;
  }
  function openEvent(e: Event, focus = true) {
    if (!isActive) return;
    closeEditors();
    editorFocus = focus;
    editor = e;
  }
  /** A click selects the event or task for Delete and Backspace and opens its editor; only a keyboard press moves focus there. */
  function pick(key: string, click: MouseEvent, open: (focus: boolean) => void) {
    if (!isActive) return;
    picked = key;
    open(click.detail === 0);
    if (click.detail) (click.currentTarget as HTMLElement).focus({ preventScroll: true });
  }
  const pickEvent = (e: Event, click: MouseEvent) => pick(eventKey(e), click, (focus) => openEvent(e, focus));
  const pickTask = (t: Task, click: MouseEvent) => pick(taskKey(t), click, (focus) => openTask(t, focus));
  /** Saves an editor's changes and closes it; a failure stays open with its error. */
  const saveEditor = (work: () => Promise<unknown>) => void changed(async () => {
    const result = await work() as { undo_id?: number; next_task?: Task | null };
    closeEditors();
    return result;
  });
  function deleted(result: { undo_id?: number }, title: string, what: string) {
    if (result.undo_id) removed = [...removed, { id: result.undo_id, left: UNDO_MS, title, what }].slice(-3);
  }
  /**
   * Deletes an event (its x, Delete or Backspace, its editor): a single one at once, with an Undo toast; a
   * repeating one asks which of its days go. Read-only calendars are left alone.
   */
  async function removeEvent(item: Event, scope?: DeleteScope) {
    if (!isActive || pending || locked.has(item.calendar_id)) return;
    if (item.rrule && !scope) {
      deleting = { title: item.title, choose: (chosen) => void removeEvent(item, chosen) };
      return;
    }
    deleting = null;
    const result = (await changed(() => api<Event>(`/calendar/events/${item.id}`, deleteBody(item, scope)))) as Event | undefined;
    if (!result) return;
    if (editor?.id === item.id) editor = null;
    if (picked === eventKey(item)) picked = null;
    deleted(result, item.title, "Event deleted");
  }
  /** Deletes a task as an event is deleted: at once with an Undo toast, a repeating one after asking which of its days go. */
  async function removeTask(item: Task, scope?: DeleteScope) {
    if (!isActive) return;
    if (item.repeat_frequency && !scope) {
      deleting = { title: item.title, choose: (chosen) => void removeTask(item, chosen) };
      return;
    }
    deleting = null;
    const result = await saveTask(item.id!, scope ? { delete: true, scope } : { delete: true });
    if (!result) return;
    if (taskEditor?.id === item.id) taskEditor = null;
    if (picked === taskKey(item)) picked = null;
    deleted(result, item.title, "Task deleted");
  }
  async function undo(id: number) {
    removed = removed.filter((item) => item.id !== id);
    await run(async () => {
      await api("/calendar/undo", { id });
      if (undoId === id) undoId = null;
      await load();
    });
  }
  /** Delete or Backspace removes the focused event or task, else the selected one; never while typing or inside a dialog. */
  function deleteKey(event: KeyboardEvent) {
    if ((event.key !== "Delete" && event.key !== "Backspace") || event.defaultPrevented || event.repeat ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !onPage(event.target as HTMLElement)) return;
    const focused = (event.target as HTMLElement).closest<HTMLElement>("[data-event]")?.dataset.event;
    if (!focused && !picked) return;
    // Taken even when nothing is deleted (a read-only event), so Backspace never turns into Back.
    event.preventDefault();
    const task = tasks.find((one) => taskKey(one) === (focused ?? picked));
    if (task) return void removeTask(task);
    const item = deleteTarget(data.events, locked, focused, picked);
    if (item) void removeEvent(item);
  }
  function beginRange(value: string, allDay: boolean, event: PointerEvent) {
    if (!isActive) return;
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
      openQuick(a, addDays(b, 1));
    } else openQuick(a, a === b ? undefined : shiftWall(b, 30));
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
  /** The arrows walk the month's days, into the next month at its edge. */
  async function monthKey(day: string, event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (step === undefined) return keyboardRange(day, true, event);
    event.preventDefault();
    const next = addDays(day, step);
    if (event.shiftKey && rangeStart) extendRange(next);
    if (!days.includes(next)) anchor = next;
    selectedDate = next;
    await tick();
    page?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus();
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
    dragMessage = valid ? "" : pending ? "Wait for the last change to save." : "Resize within the same row.";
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
  }
  function dragTask(task: Task, event: DragEvent) {
    if (!isActive || pending || !task.id) { event.preventDefault(); return; }
    rangeStart = null;
    rangeEnd = null;
    dragEvent = null;
    dragMode = "move";
    event.dataTransfer?.setData("application/kitty-task", task.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  }
  function dayDropSlot(day: string, event: DragEvent) {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return slot(day, Math.max(0, Math.min(47, Math.floor((event.clientY - bounds.top) / bounds.height * 48))));
  }
  let taskLine: Promise<unknown> = Promise.resolve();
  /**
   * Saves one change to a task. Changes wait for each other, so a quick second press is never lost and goes out on the
   * revision the first one left. A task changed elsewhere meanwhile (by Rika, in another window) is read again and
   * takes this change all the same: it names one thing, not the whole task.
   */
  function saveTask(id: string, change: { status: string } | { delete: true; scope?: DeleteScope }) {
    const send = () => api<Task>("/calendar/tasks", { id, revision: data.tasks.find((task) => task.id === id)?.revision, ...change });
    const turn = taskLine.then(() => changed(async () => {
      try {
        return await send();
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        await load();
        return await send();
      }
    }) as Promise<Task | undefined>);
    taskLine = turn;
    return turn;
  }
  /** Completes or reopens a task: shown at once, taken back with the reason when it could not be saved. */
  async function toggleTask(task: Task) {
    const id = task.id!;
    const tick = { status: task.status === "done" ? "todo" : "done" };
    ticks = { ...ticks, [id]: tick };
    justTicked.add(id);
    const saved = await saveTask(id, tick);
    // Its open editor goes on from what was just saved.
    if (saved && taskEditor?.id === id) taskEditor = saved;
    // A later press has its own.
    if (ticks[id] !== tick) return;
    const { [id]: _, ...rest } = ticks;
    ticks = rest;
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
    if (!isActive) {
      rangeStart = null;
      rangeEnd = null;
      finishDrag();
    }
  });
  onMount(() => {
    if (pane.active && sectionIn(location.hash) === null) history.replaceState({ ...history.state, calendarSection: section }, "");
    window.addEventListener("popstate", followSection);
    window.addEventListener("hashchange", followSection);
    const clockTimer = setInterval(() => (clock = new Date().toISOString()), 60000);
    return () => {
      window.removeEventListener("popstate", followSection);
      window.removeEventListener("hashchange", followSection);
      clearInterval(clockTimer);
    };
  });
  /** How many lines a month's day holds, from the height its weeks share. */
  let monthHeight = $state(0);
  const weeks = $derived(days.length / 7);
  const dayLines = $derived(Math.max(1, Math.floor((Math.max(76, (monthHeight - 30) / weeks) - 34) / 24)));
</script>

<svelte:window
  onpointerup={finishRange}
  onpointercancel={() => { rangeStart = null; rangeEnd = null; }}
  onpointerdowncapture={finishDrag}
  onpointerdown={(e) => {
    // A press anywhere but an event, a task or an open editor or popover lets the selected one go.
    if (picked && !(e.target as Element).closest?.("[data-event], [role=dialog]")) picked = null;
  }}
  onkeydown={(e) => {
    if (!isActive) return;
    // Escape on the question about a repeating one closes only that.
    if (e.key === "Escape" && !e.defaultPrevented && !deleting) {
      closeEditors();
      rangeStart = null;
      picked = null;
      sideOver = false;
    }
    calendarKey(e);
    deleteKey(e);
    if ((e.ctrlKey || e.metaKey) && e.key === "z" && undoId && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      void undo(undoId);
    }
  }}
/>

{#if section !== "integrations"}
  <PageActions>
    {#if section === "calendar"}
      <div class="range" role="group" aria-label="Period">
        <button type="button" class="step back" aria-label={`Previous ${unit}`} title={`Previous ${unit} (J)`} aria-keyshortcuts="J" onclick={() => navigate(-1)}><Icon name="chevron-right" size={15} /></button>
        <button type="button" class="period" class:away={!showsToday} aria-label={`${period}, back to today`} title="Back to today (T)" aria-keyshortcuts="T" onclick={() => void goToday()}
          ><span class="long">{period}</span><span class="short">{periodLabel(view, anchor, days, true)}</span></button>
        <button type="button" class="step" aria-label={`Next ${unit}`} title={`Next ${unit} (K)`} aria-keyshortcuts="K" onclick={() => navigate(1)}><Icon name="chevron-right" size={15} /></button>
      </div>
    {/if}
    <CalendarQuickAdd label={section === "tasks" ? "New task" : "New event"} {today} at={quickSlot} bind:kind={quickKind} bind:open={quickOpen} onsave={quickSave} />
  </PageActions>
{/if}

<!-- An event's x; a read-only calendar's events have none. -->
{#snippet eventX(e: Event)}
  {#if !locked.has(e.calendar_id)}<EventDelete title={e.title} ondelete={() => void removeEvent(e)} />{/if}
{/snippet}
{#snippet taskCheck(t: Task)}<TaskCheck task={t} color={taskColor(t)} ontoggle={() => void toggleTask(t)} />{/snippet}
{#snippet taskX(t: Task)}<EventDelete title={t.title} ondelete={() => void removeTask(t)} />{/snippet}
<!-- A task on one line, in a month's day or the all-day row: its box, then the rest, which opens it. -->
{#snippet taskChip(t: Task, day: string)}
  <div class="event-row task" class:done={t.status === "done"} class:picked={picked === taskKey(t)} data-event={taskKey(t)}
    draggable="true" role="group" aria-label={t.title} ondragstart={(event) => dragTask(t, event)} ondragend={finishDrag}>
    {@render taskCheck(t)}
    <button type="button" class="chip" title={t.title} aria-current={picked === taskKey(t) ? "true" : undefined}
      onclick={(click) => { selectedDate = day; pickTask(t, click); }}><span class="what">{t.title}</span>{#if t.due.length > 10}<span class="when">{at12(t.due)}</span>{/if}</button>
    {@render taskX(t)}
  </div>
{/snippet}
{#snippet repeats()}<span class="mark" role="img" aria-label="Repeats" title="Repeats"><Icon name="refresh" size={12} /></span>{/snippet}

<section class="calendar" bind:this={page} data-fills-window aria-label="Calendar workspace">
  {#if searching && section === "calendar"}
    <div class="page-bar">
      <label class="search-field"><Icon name="search" size={14} /><input type="search" bind:this={searchField} bind:value={search} aria-label="Search the calendar" placeholder="Search"
        onkeydown={(e) => { if (e.key === "Escape") { e.preventDefault(); closeSearch(); } }} /></label>
      <button type="button" class="icon-button" aria-label="Close search" title="Close search (Esc)" onclick={closeSearch}><Icon name="close" size={15} /></button>
    </div>
  {/if}
  {#if error && !editor && !taskEditor && !calendarsOpen}
    <div role="alert" class="strip error">{error}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = "")}><Icon name="close" size={14} /></button></div>
  {/if}
  {#if notice}
    <div role="status" class="strip">{notice}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (notice = "")}><Icon name="close" size={14} /></button></div>
  {/if}
  {#if dragMessage}<p class="drop-status" role="status">{dragMessage}</p>{/if}
  <div class="columns" class:narrow bind:clientWidth={width}>
    <div class="main" class:scrolls={section !== "calendar" || view === "agenda" || view === "year"}>
      {#if section === "tasks"}
        <TaskList {tasks} subjects={data.subjects} {today} {picked} when={(due) => label(due, due.length === 10)} onopen={pickTask} ontoggle={(task) => void toggleTask(task)} ondelete={(task) => void removeTask(task)} />
      {:else if section === "integrations"}
        <!-- CalendarIntegrations, below: it stays mounted so a running sync keeps going. -->
      {:else if view === "month"}
        <div class="month" role="grid" aria-label="Month calendar" bind:clientHeight={monthHeight} style:--weeks={weeks}>
          {#each days.slice(0, 7) as day}<div class="weekday" role="columnheader">{dateTitle(day, { weekday: "short" })}</div>{/each}
          {#each days as day (day)}
            {@const dayEvents = eventsOn(day)}
            {@const dayTasks = tasksOn(day)}
            {@const total = dayEvents.length + dayTasks.length}
            {@const lines = total > dayLines ? dayLines - 1 : total}
            <div class="day-cell" class:today={day === today} class:outside={day.slice(0, 7) !== anchor.slice(0, 7)} role="gridcell"
              aria-label={`${dateTitle(day, { weekday: "long", month: "long", day: "numeric" })}, ${dayEvents.length === 1 ? "1 event" : `${dayEvents.length} events`}`}
              aria-selected={day === selectedDate} data-date={day} tabindex={day === selectedDate ? 0 : -1}
              class:selecting={!!rangeStart && rangeAllDay && day >= [rangeStart, rangeEnd || rangeStart].sort()[0] && day <= [rangeStart, rangeEnd || rangeStart].sort()[1]}
              class:drop-target={onDay(dragTarget, day)} class:invalid-drop={onDay(invalidDropTarget, day)}
              onkeydown={(e) => { if (e.target === e.currentTarget) void monthKey(day, e); }}
              onpointerdown={(e) => { if (e.target === e.currentTarget) beginRange(day, true, e); }}
              onpointerenter={() => extendRange(day)}
              ondragleave={leaveDrop} ondragover={(e) => allowDrop(...monthDrop(day), e)} ondrop={(e) => dropOn(...monthDrop(day), e)}>
              <button type="button" class="day-number" aria-label={`Open ${dateTitle(day, { weekday: "long", month: "long", day: "numeric" })}`} onclick={() => openDay(day)}>{Number(day.slice(8))}</button>
              {#each dayEvents.slice(0, lines) as e (e.id + e.occurrence)}
                <div class="event-row" class:picked={picked === eventKey(e)} data-event={eventKey(e)}>
                  <button type="button" class="chip event" style={blockStyle(e)} title={e.title} draggable="true" ondragstart={(event) => drag(e, event)} ondragend={finishDrag}
                    aria-current={picked === eventKey(e) ? "true" : undefined} onclick={(click) => { selectedDate = day; pickEvent(e, click); }}>
                    <span class="what">{e.title}</span>{#if !e.all_day}<span class="when">{at12(e.start)}</span>{/if}
                  </button>
                  {@render eventX(e)}
                </div>
              {/each}
              {#each dayTasks.slice(0, Math.max(0, lines - dayEvents.length)) as t (t.id)}
                {@render taskChip(t, day)}
              {/each}
              {#if total > lines}<button type="button" class="more" onclick={() => openDay(day)}>+{total - lines}<span class="long">&nbsp;more</span></button>{/if}
            </div>
          {/each}
        </div>
      {:else if view === "week" || view === "day"}
        <div class="time" class:week={days.length > 1} role="region" aria-label={view === "week" ? "Week calendar" : "Day calendar"} style={`--days:${days.length};--slot-height:${SLOT}px`}>
          <div class="time-header">
            {#if days.length > 1}
              <div class="gutter" title={tz}>{tz === deviceZone ? "" : zoneShort}</div>
              {#each days as day}
                <button type="button" class="day-head" class:today={day === today} aria-current={day === today ? "date" : undefined}
                  aria-label={`Open ${dateTitle(day, { weekday: "long", month: "long", day: "numeric" })}`} onclick={() => openDay(day)}
                  ><span class="long">{dateTitle(day, { weekday: "short" })}</span><span class="short">{dateTitle(day, { weekday: "narrow" })}</span><strong>{Number(day.slice(8))}</strong></button>
              {/each}
            {/if}
            <div class="gutter all-day-label">All day</div>
            {#each days as day}
              <div class="all-day" class:drop-target={dragTarget === `day:${day}`} class:invalid-drop={invalidDropTarget === `day:${day}`}
                role="group" aria-label={`All-day events and tasks on ${day}`}
                ondragleave={leaveDrop} ondragover={(event) => allowDrop(day, true, event)} ondrop={(event) => dropOn(day, true, event)}>
                <button type="button" class="slot" aria-label={`Create all-day event on ${day}`} onclick={() => openQuick(day, addDays(day, 1))}></button>
                {#each eventsOn(day).filter((e) => e.all_day) as e (eventKey(e))}
                  <div class="event-row" class:picked={picked === eventKey(e)} data-event={eventKey(e)}>
                    <button type="button" class="chip event" style={blockStyle(e)} draggable="true" ondragstart={(event) => drag(e, event)} ondragend={finishDrag}
                      aria-current={picked === eventKey(e) ? "true" : undefined} onclick={(click) => { selectedDate = day; pickEvent(e, click); }} title={e.title}><span class="what">{e.title}</span></button>
                    {@render eventX(e)}
                  </div>
                {/each}
                {#each tasksOn(day).filter((task) => task.due.length === 10) as t (t.id)}
                  {@render taskChip(t, day)}
                {/each}
              </div>
            {/each}
          </div>
          <div class="time-scroll" bind:this={scroller} use:openAtNow>
            <div class="time-grid">
              <div class="time-axis" aria-hidden="true">
                {#each Array(24) as _, hour}
                  <div class="time-label" class:hidden={days.includes(today) && Math.abs(hour * 60 - currentMinute) < 20}>{clock12(hour * 60)}</div>
                {/each}
                {#if days.includes(today)}<div class="now-time" style={`top:${currentMinute / 1440 * 100}%`}>{clock12(currentMinute)}</div>{/if}
              </div>
              <!-- The days share one layer that draws every hour line across all of them at once. -->
              <div class="time-days">
                {#each days as day}
                  <div class="time-day" aria-label={dateTitle(day, { weekday: "long", month: "long", day: "numeric" })} role="group"
                    ondragover={(event) => allowDrop(dayDropSlot(day, event), false, event)} ondragleave={leaveDrop} ondrop={(event) => dropOn(dayDropSlot(day, event), false, event)}>
                    {#each hours as halfHour}
                      {@const at = slot(day, halfHour)}
                      <div class="time-cell" role="group" aria-label={`${day} ${at.slice(-5)}`}
                        class:drop-target={dragTarget === `time:${at}`} class:invalid-drop={invalidDropTarget === `time:${at}`}
                        ondragleave={leaveDrop} ondragover={(e) => allowDrop(at, false, e)} ondrop={(e) => dropOn(at, false, e)}>
                        <button type="button" class="slot" data-day={day} data-slot={halfHour} tabindex={day === selectedDate && halfHour === focusedSlot ? 0 : -1}
                          class:selecting={!!rangeStart && !rangeAllDay && at >= [rangeStart, rangeEnd || rangeStart].sort()[0] && at <= [rangeStart, rangeEnd || rangeStart].sort()[1]}
                          aria-label={`Create event ${day} ${at.slice(-5)}`}
                          onfocus={() => { selectedDate = day; focusedSlot = halfHour; }}
                          onpointerdown={(e) => beginRange(at, false, e)}
                          onpointerenter={() => extendRange(at)}
                          onkeydown={(e) => slotKey(day, halfHour, e)}
                          onclick={(e) => { if (e.detail === 0 && !editor) openQuick(at); }}></button>
                      </div>
                    {/each}
                    {#if day === today}<div class="now-line" style={`top:${currentMinute / 1440 * 100}%`} role="img" aria-label={`Now ${clock12(currentMinute)}`}></div>{/if}
                    {#each weekItems[day] as placement (placement.event.kind === "event" ? eventKey(placement.event.item) : `task:${placement.event.item.id}`)}
                      {@const minutes = placement.end - placement.start}
                      {#if placement.event.kind === "event"}
                        {@const lines = Math.max(1, Math.min(3, Math.floor(((Math.max(30, minutes) / 30) * SLOT - 28) / 18)))}
                        {@const e = placement.event.item}
                        <div class="timed event" class:brief={minutes < 45} class:picked={picked === eventKey(e)} draggable="true" role="group" aria-label={e.title} data-event={eventKey(e)}
                          style={`${blockStyle(e)};--lines:${lines};${lane(placement)}`} ondragstart={(event) => drag(e, event)} ondragend={finishDrag}>
                          <button type="button" class="words" title={`${e.title}, ${when12(e)}`} aria-label={`Edit ${e.title}, ${label(e.start)} – ${label(e.end)}`}
                            aria-current={picked === eventKey(e) ? "true" : undefined} onclick={(click) => { selectedDate = day; pickEvent(e, click); }}>
                            <strong>{e.title}</strong>
                            <span class="when">{minutes < 45 ? at12(e.start) : when12(e)}{#if e.rrule}{@render repeats()}{/if}</span>
                          </button>
                          {@render eventX(e)}
                          <button type="button" class="resize" draggable="true" ondragstart={(event) => { event.stopPropagation(); drag(e, event, "resize"); }} aria-label={`Resize ${e.title}`}></button>
                        </div>
                      {:else}
                        {@const t = placement.event.item}
                        <!-- A task: its box completes it (or reopens it), the rest opens it; it drags like one in the side panel. -->
                        <div class="timed brief task" class:done={t.status === "done"} class:picked={picked === taskKey(t)} data-event={taskKey(t)}
                          draggable="true" role="group" aria-label={t.title} style={lane(placement)} ondragstart={(event) => dragTask(t, event)} ondragend={finishDrag}>
                          {@render taskCheck(t)}
                          <button type="button" class="words" title={`${t.title}, ${at12(t.due)}`} aria-current={picked === taskKey(t) ? "true" : undefined}
                            onclick={(click) => { selectedDate = day; pickTask(t, click); }}>
                            <span class="flow"><span><strong>{t.title}</strong> <span class="when">{at12(t.due)}{#if t.repeat_frequency}{@render repeats()}{/if}</span></span></span>
                          </button>
                          {@render taskX(t)}
                        </div>
                      {/if}
                    {/each}
                  </div>
                {/each}
              </div>
            </div>
          </div>
        </div>
      {:else if view === "year"}
        <YearHeatmap year={anchor.slice(0, 4)} busy={yearMinutes} {today} onday={openDay} onmonth={(day) => { chooseDate(day); view = "month"; }} />
      {:else if view === "plan"}
        <DayPlan
          now={anchor === today ? currentMinute : null}
          busy={pending > 0}
          events={timedEvents(anchor).map((p) => ({ key: eventKey(p.event), title: p.event.title,
            start: p.start, end: p.end, column: p.column, columns: p.columns, style: blockStyle(p.event),
            picked: picked === eventKey(p.event), open: (click: MouseEvent) => pickEvent(p.event, click),
            ondelete: locked.has(p.event.calendar_id) ? undefined : () => void removeEvent(p.event) }))}
          tasks={planTasks.map(({ task, at }) => ({ task, at, key: taskKey(task), color: taskColor(task), picked: picked === taskKey(task),
            open: (click: MouseEvent) => pickTask(task, click), ontoggle: () => void toggleTask(task), ondelete: () => void removeTask(task) }))}
          onplan={(id) => void planTask(id)}
          onunplan={(id) => void unplanTask(id)} />
      {:else}
        <div class="agenda" role="region" aria-label="Agenda">
          {#each days as day}{#if eventsOn(day).length || tasksOn(day).length}
            <section class:today={day === today}>
              <h2><button type="button" onclick={() => openDay(day)} aria-label={`Open ${dateTitle(day, { weekday: "long", month: "long", day: "numeric" })}`}
                >{dateTitle(day, { weekday: "short" })} <strong>{dateTitle(day, { month: "short", day: "numeric" })}</strong></button></h2>
              <div class="rows">
                {#each eventsOn(day) as e (eventKey(e))}
                  <div class="event-row row" class:picked={picked === eventKey(e)} data-event={eventKey(e)}>
                    <button type="button" style={blockStyle(e)} aria-current={picked === eventKey(e) ? "true" : undefined} onclick={(click) => pickEvent(e, click)}>
                      <i></i><strong>{e.title}{#if e.rrule}{@render repeats()}{/if}</strong>
                      <span class="where">{e.location}</span><span class="when">{when12(e)}</span>
                    </button>
                    {@render eventX(e)}
                  </div>
                {/each}
                {#each tasksOn(day) as t (t.id)}
                  <div class="event-row row" class:done={t.status === "done"} class:picked={picked === taskKey(t)} data-event={taskKey(t)}>
                    {@render taskCheck(t)}
                    <button type="button" aria-current={picked === taskKey(t) ? "true" : undefined} onclick={(click) => pickTask(t, click)}><strong>{t.title}</strong><span class="when">{t.due.length > 10 ? at12(t.due) : ""}</span></button>
                    {@render taskX(t)}
                  </div>
                {/each}
              </div>
            </section>
          {/if}{/each}
          {#if days.every((day) => !eventsOn(day).length && !tasksOn(day).length)}<EmptyState title="Nothing scheduled" />{/if}
        </div>
      {/if}
      <CalendarIntegrations visible={section === "integrations"} active={isActive} {demo} {tz} {anchor} {paint}
        {run} {load} onerror={(message) => (error = message)} onnotice={(message) => (notice = message)} onundo={(id) => (undoId = id)} />
    </div>
    <!-- The editors stay, with what is typed in them, while another tab hides this one. -->
    {#if editor}
      {@const event = editor}
      {#key eventKey(event)}
        <div class="side editor"><EventEditor bind:this={eventEditor} {event} calendars={data.calendars} subjects={data.subjects} locked={locked.has(event.calendar_id)} autofocus={editorFocus} pending={pending > 0} {error} {resolveTime} {run} save={saveEditor}
          ondelete={locked.has(event.calendar_id) ? undefined : () => void removeEvent(event)} onclose={() => { closeEditors(); picked = null; }} bind:draft /></div>
      {/key}
    {:else if taskEditor}
      {@const task = taskEditor}
      {#key task.id}
        <div class="side editor"><TaskEditor bind:this={taskForm} {task} autofocus={editorFocus} calendars={data.calendars} subjects={data.subjects} pending={pending > 0} {error} {resolveTime} save={saveEditor}
          ondelete={() => void removeTask(task)} onclose={() => { closeEditors(); picked = null; }} /></div>
      {/key}
    {:else if calendarsOpen}
      <div class="side editor"><CalendarList calendars={data.calendars} subjects={data.subjects} bind:tz pending={pending > 0} {error} onclose={closeEditors}
        save={async (work) => (await run(async () => { await work(); await load(); return true; })) === true} /></div>
    {:else if sideShown && section === "calendar"}
      <aside class="side" aria-label="Side panel">
        {#if narrow}<button type="button" class="icon-button close" aria-label="Close side panel" onclick={() => (sideOver = false)}><Icon name="close" size={15} /></button>{/if}
        <MiniMonth selected={selectedDate} {today} onpick={(day) => { chooseDate(day); sideOver = false; }} />
        {#if view !== "plan"}
          <section aria-label="Tasks to schedule">
            <h3>Tasks to schedule</h3>
            {#each trayTasks as task (task.id)}
              <div class="tray" class:done={task.status === "done"} class:picked={picked === taskKey(task)} data-event={taskKey(task)}
                draggable="true" role="group" aria-label={task.title} title="Drag onto a time" ondragstart={(event) => dragTask(task, event)} ondragend={finishDrag}>
                {@render taskCheck(task)}
                <button type="button" onclick={(click) => pickTask(task, click)}><span class="what">{task.title}</span>{#if task.due}<small class:late={task.due < today}>{dateTitle(task.due, { month: "short", day: "numeric" })}</small>{/if}</button>
                {@render taskX(task)}
              </div>
            {:else}<p>None</p>{/each}
          </section>
        {/if}
      </aside>
    {/if}
  </div>
</section>

{#if deleting}
  <RepeatDelete title={deleting.title} onchoose={deleting.choose} onclose={() => (deleting = null)} />
{/if}

{#if isActive}
  <ToastStack items={removed} total={UNDO_MS} label="Calendar changes" offset="var(--rika-toasts, 0px)" publish="--calendar-toasts"
    ondismiss={(item) => (removed = removed.filter((other) => other.id !== item.id))}>
    {#snippet toast(item)}
      <div class="top">
        <span>{item.what}</span>
        <button class="x" aria-label="Dismiss" onclick={() => (removed = removed.filter((other) => other.id !== item.id))}><Icon name="close" size={13} /></button>
      </div>
      <strong>{item.title}</strong>
      <div class="acts"><button class="button" onclick={() => undo(item.id)}>Undo</button></div>
    {/snippet}
  </ToastStack>
{/if}

<style>
  /* One sheet over the pane, clipped to its rounded foot and a pixel inside its border; only hairlines divide it. */
  .calendar {
    /* An event's fill: this much of its colour over the pane; under the pointer, a little more. */
    --tint: 24%;
    --tint-hot: 28%;
    --r-event: min(5px, var(--r-panel));
    /* The columns' lines sit back further than the hours'. */
    --grid-line: color-mix(in srgb, var(--hairline) 62%, transparent);
    --gutter: 68px;
    /* The accent as text: deepened toward ink, 4.5:1 on every theme's pane. */
    --today-ink: color-mix(in srgb, var(--accent) 75%, var(--ink));
    display: flex;
    flex-direction: column;
    margin: 0 1px 1px;
    overflow: hidden;
    border-end-start-radius: max(0px, var(--r-panel) - 1px);
    border-end-end-radius: max(0px, var(--r-panel) - 1px);
  }
  h2,
  h3,
  p {
    margin: 0;
  }
  button {
    border-radius: 0;
  }

  /* In the header: ‹ December 2026 ›, one control. The period goes back to today, in the accent while today is elsewhere. */
  .range {
    display: flex;
    align-items: center;
    height: var(--control-h);
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
  }
  .range button {
    height: 100%;
    padding: 0;
    border-radius: inherit;
    background: none;
  }
  .range .step {
    display: grid;
    place-items: center;
    width: calc(var(--control-h) - 2px);
    color: var(--muted);
  }
  .back :global(svg) {
    transform: scaleX(-1);
  }
  .range button:hover {
    background: var(--wash);
    color: var(--ink);
  }
  .range .period {
    min-width: 116px;
    padding: 0 4px;
    font-size: var(--fs-control);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .range .away {
    color: color-mix(in srgb, var(--accent) 75%, var(--ink));
  }
  .short {
    display: none;
  }

  .strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    gap: 12px;
    padding: 5px 10px 5px var(--page-x);
    border-bottom: 1px solid var(--hairline);
    font-size: var(--fs-control);
    overflow-wrap: anywhere;
  }
  .strip.error {
    background: color-mix(in srgb, var(--error) 10%, transparent);
  }
  .drop-status {
    position: absolute;
    bottom: 16px;
    left: 50%;
    z-index: 40;
    padding: 7px 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: var(--solid-raised);
    font-size: var(--fs-control);
    pointer-events: none;
    transform: translateX(-50%);
  }

  .columns {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .main {
    container: calendar / inline-size;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .main.scrolls {
    display: block;
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* The one column beside the grid: the side panel, or whatever is being edited. */
  .side {
    flex: none;
    width: 288px;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 14px 18px 24px;
    border-left: 1px solid var(--hairline);
  }
  .side.editor {
    position: relative;
    width: 380px;
    padding: 0;
    overflow: hidden;
  }
  /* Beside a narrow grid it opens over the grid's right side instead. */
  .narrow .side {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 8;
    max-width: 100%;
    background: var(--solid-panel);
  }
  .side .close {
    display: grid;
    margin: 0 0 6px auto;
  }
  .side section {
    margin-top: 22px;
  }
  .side h3 {
    margin-bottom: 6px;
  }
  .side p {
    color: var(--muted);
  }
  .tray {
    --task-box: 12px;
    position: relative;
    display: flex;
    align-items: center;
    min-height: 34px;
    border-bottom: 1px solid var(--hairline);
  }
  .tray:hover {
    background: var(--wash);
  }
  .tray > button:not(:global(.event-x)) {
    display: flex;
    flex: 1;
    align-items: center;
    align-self: stretch;
    gap: 9px;
    min-width: 0;
    padding: 0 0 0 9px;
    background: none;
    text-align: left;
  }
  .tray .what {
    font-weight: inherit;
  }
  .tray small {
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .tray .late {
    color: var(--warning);
  }

  .done :is(strong, .what) {
    color: var(--muted);
    text-decoration: line-through;
  }
  [draggable="true"] {
    cursor: grab;
  }
  [draggable="true"]:active {
    cursor: grabbing;
  }

  /* An event: a flat tint of its colour. Its time reads in a deeper shade of that colour, not grey, for contrast. */
  .event {
    background: color-mix(in srgb, var(--block) var(--tint), var(--solid-panel));
    color: var(--ink);
  }
  .event:hover {
    background: color-mix(in srgb, var(--block) var(--tint-hot), var(--solid-panel));
  }
  .when {
    flex: none;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .event .when {
    color: color-mix(in srgb, var(--ink) 70%, var(--block));
  }
  .mark {
    display: inline-grid;
    margin-left: 6px;
    vertical-align: -2px;
  }
  /* An event or a task with its x (calendar/EventDelete.svelte). Selected, it carries a ring until Escape or a press elsewhere. */
  .event-row {
    position: relative;
    flex: none;
    min-width: 0;
    border-radius: var(--r-event);
  }
  .picked {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
  }
  /* One line: a month's day, the all-day row. */
  .chip {
    position: relative;
    display: flex;
    align-items: center;
    flex: none;
    gap: 6px;
    width: 100%;
    min-width: 0;
    height: 22px;
    padding: 0 7px;
    border-radius: var(--r-event);
    font-size: var(--fs-label);
    text-align: left;
  }
  .event-row.task {
    --task-box: 12px;
    display: flex;
  }
  .event-row.task:hover {
    background: var(--wash);
  }
  .task > .chip {
    flex: 1;
    padding-left: 6px;
    background: none;
  }
  .event-row.task > :global(.task-check) {
    margin-left: -1px;
  }
  .what {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .selecting {
    background: color-mix(in srgb, var(--accent) 16%, transparent) !important;
  }
  .drop-target {
    background: color-mix(in srgb, var(--accent) 24%, transparent);
  }
  .invalid-drop {
    background: color-mix(in srgb, var(--error) 18%, transparent);
  }

  /* Month: seven columns and the month's weeks share the whole surface. */
  .month {
    display: grid;
    flex: 1;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    grid-template-rows: 30px repeat(var(--weeks), minmax(76px, 1fr));
    min-height: 0;
    overflow: auto;
  }
  .weekday {
    align-content: center;
    padding: 0 10px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .day-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    min-height: 0;
    padding: 3px 3px 2px;
    overflow: hidden;
    border-top: 1px solid var(--hairline);
    border-left: 1px solid var(--grid-line);
  }
  .day-cell:nth-child(7n + 1) {
    border-left: 0;
  }
  .day-cell:focus-visible {
    outline-offset: -2px;
  }
  .day-number {
    align-self: start;
    flex: none;
    min-width: 28px;
    height: 24px;
    padding: 0 7px;
    border-radius: var(--r-control);
    background: none;
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
    text-align: left;
  }
  .day-number:hover {
    background: var(--wash);
  }
  .outside .day-number {
    color: var(--subtle);
  }
  .outside .event-row {
    opacity: 0.55;
  }
  .today .day-number {
    color: var(--today-ink);
    font-weight: 700;
  }
  .more {
    flex: none;
    height: 20px;
    padding: 0 7px;
    background: none;
    color: var(--muted);
    font-size: var(--fs-label);
    text-align: left;
    white-space: nowrap;
  }
  .more:hover {
    color: var(--ink);
  }

  /* The time grid: its days' names and all-day row stand still, the hours scroll under them. The hour labels show where
     it is, so neither draws a scrollbar and their columns line up. */
  .time {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
  .time-header,
  .time-grid {
    display: grid;
    grid-template-columns: var(--gutter) repeat(var(--days), minmax(0, 1fr));
  }
  .time-header {
    flex: none;
    max-height: 40%;
    overflow: hidden auto;
    scrollbar-width: none;
    border-bottom: 1px solid var(--hairline);
  }
  .time-scroll {
    flex: 1;
    min-height: 0;
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .gutter {
    align-content: center;
    padding-right: 10px;
    color: var(--muted);
    font-size: var(--fs-label);
    text-align: right;
    white-space: nowrap;
  }
  .day-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 38px;
    padding: 0 10px;
    border-left: 1px solid var(--grid-line);
    background: none;
    font-size: var(--fs-control);
  }
  .day-head:hover {
    background: var(--wash);
  }
  .day-head:focus-visible {
    outline-offset: -2px;
  }
  .day-head span {
    color: var(--muted);
  }
  .day-head strong {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .day-head.today strong {
    color: var(--today-ink);
    font-weight: 700;
  }
  .all-day {
    position: relative;
    display: grid;
    align-content: start;
    gap: 2px;
    min-width: 0;
    min-height: 30px;
    padding: 4px 3px;
    border-left: 1px solid var(--grid-line);
  }
  .all-day > .slot:hover {
    background: var(--wash);
  }
  .time-axis {
    position: relative;
  }
  .time-label,
  .now-time {
    padding-right: 10px;
    color: var(--muted);
    font-size: var(--fs-label);
    line-height: 1;
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .time-label {
    height: calc(2 * var(--slot-height));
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
    right: 0;
    color: var(--today-ink);
    font-weight: 600;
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
    position: relative;
    height: var(--slot-height);
  }
  /* What an empty time or day is pressed on; it shows nothing under a resting pointer, a wash for the keyboard. */
  .slot {
    position: absolute;
    inset: 0;
    width: 100%;
    background: none;
  }
  .time-cell .slot {
    touch-action: none;
  }
  .slot:focus-visible {
    z-index: 2;
    background: var(--wash);
    outline-offset: -2px;
  }
  .now-line {
    position: absolute;
    inset-inline: 0;
    z-index: 3;
    height: 1px;
    background: var(--accent);
    pointer-events: none;
  }
  .timed {
    position: absolute;
    z-index: 1;
    display: flex;
    min-width: 0;
    overflow: hidden;
    border-radius: var(--r-event);
    /* A lane's own width decides how its title wraps. */
    container: block / inline-size;
  }
  /* A task with a time: the pane itself inside a hairline, its box first. */
  .timed.task {
    border: 1px solid var(--hairline);
    background: var(--solid-panel);
  }
  .timed.task:hover {
    background: color-mix(in srgb, var(--ink) 4%, var(--solid-panel));
  }
  .timed > :global(.task-check) {
    margin-left: -1px;
  }
  .words {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    align-self: stretch;
    gap: 1px;
    min-width: 0;
    padding: 5px 8px;
    overflow: hidden;
    background: none;
    line-height: 1.3;
    text-align: left;
  }
  .words strong {
    display: -webkit-box;
    max-width: 100%;
    overflow: hidden;
    font-size: var(--fs-control);
    font-weight: 500;
    overflow-wrap: break-word;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--lines, 1);
    line-clamp: var(--lines, 1);
  }
  .words .when {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* The block clips what lies outside it, the focus ring included: draw it inside. */
  .words:focus-visible {
    outline-offset: -2px;
  }
  /* Under 45 minutes there is one line: the title, then the time. */
  .brief > .words {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding-block: 0;
  }
  .brief .words strong {
    flex: 0 1 auto;
    min-width: 0;
    -webkit-line-clamp: 1;
    line-clamp: 1;
    word-break: break-all;
  }
  .brief .words .when {
    flex: none;
  }
  /* A task's title runs on over its second line, with the time after it while there is room. */
  .flow {
    display: -webkit-box;
    max-width: 100%;
    overflow: hidden;
    font-size: var(--fs-control);
    line-height: 1.15;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .brief .flow strong {
    display: inline;
    word-break: normal;
  }
  /* In a lane too narrow for a word, the title is one line ending in an ellipsis instead of broken letters. */
  @container block (max-width: 76px) {
    .words strong,
    .brief .flow strong {
      display: block;
      text-overflow: ellipsis;
      white-space: nowrap;
      word-break: normal;
    }
    .brief .words .when {
      display: none;
    }
  }
  /* Narrower than the box and the x together, a task keeps its box; Delete and its editor delete it. */
  @container block (max-width: 56px) {
    .task > :global(.event-x) {
      display: none;
    }
  }
  /* The bottom edge resizes. */
  .resize {
    position: absolute;
    inset: auto 0 0;
    height: 6px;
    padding: 0;
    background: none;
    cursor: ns-resize;
  }

  /* Agenda: a day beside its rows, a hairline under each. */
  .agenda section {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr);
    border-bottom: 1px solid var(--hairline);
  }
  .agenda h2 {
    font-size: var(--fs-control);
    font-weight: 400;
  }
  .agenda h2 button {
    min-height: 44px;
    padding: 0 0 0 var(--page-x);
    background: none;
    color: var(--muted);
    text-align: left;
  }
  .agenda h2 strong {
    color: var(--ink);
    font-weight: 600;
  }
  .agenda h2 button:hover strong {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .agenda .today h2 strong {
    color: var(--today-ink);
  }
  .row {
    display: flex;
    align-items: center;
    min-height: 44px;
    border-radius: 0;
  }
  .row + .row {
    border-top: 1px solid var(--hairline);
  }
  .row:hover {
    background: var(--wash);
  }
  .row > button:not(:global(.event-x)) {
    display: grid;
    flex: 1;
    align-self: stretch;
    align-items: center;
    grid-template-columns: 17px minmax(0, 1fr) auto 148px;
    gap: 12px;
    min-width: 0;
    padding: 0 var(--page-x) 0 12px;
    background: none;
    text-align: left;
  }
  .row > :global(.task-check) {
    margin-left: 4px;
  }
  /* The window draws its scrollbar over the right edge. */
  .row > :global(.event-x) {
    right: 14px;
  }
  .row > :global(.task-check + button) {
    grid-template-columns: minmax(0, 1fr) 148px;
  }
  .row i {
    justify-self: center;
    width: 8px;
    height: 8px;
    border-radius: min(2px, var(--r-panel));
    background: var(--block);
  }
  .row strong {
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .where {
    color: var(--muted);
    font-size: var(--fs-label);
  }

  /* A month's day beside an open editor has room for the title or the time: the title. */
  @container calendar (max-width: 900px) {
    .month .when {
      display: none;
    }
  }
  /* On a phone, and in a window split small, the columns are too narrow for times: a block is its title alone. */
  @container calendar (max-width: 560px) {
    .time-header,
    .time-grid {
      grid-template-columns: 60px repeat(var(--days), minmax(0, 1fr));
    }
    .gutter,
    .time-label,
    .now-time {
      padding-right: 4px;
      font-size: var(--fs-chrome);
    }
    .day-head {
      justify-content: center;
      gap: 4px;
      padding: 0;
      font-size: var(--fs-label);
    }
    /* The x would cover half of a block this narrow; its editor deletes it. */
    .week .when,
    .week :global(.task-check),
    .month :global(.task-check),
    :is(.month, .week) :global(.event-x) {
      display: none;
    }
    .week .words {
      padding: 3px;
    }
    .week .words strong {
      display: block;
      font-size: var(--fs-chrome);
      line-height: 1.25;
      hyphens: auto;
      text-overflow: clip;
      white-space: normal;
    }
    .week .brief .words strong {
      white-space: nowrap;
    }
    .what {
      text-overflow: clip;
    }
    .day-head .long,
    .more .long {
      display: none;
    }
    .day-head .short {
      display: inline;
    }
    .weekday {
      padding: 0 6px;
    }
    .day-cell {
      padding-inline: 1px;
    }
    .chip {
      padding: 0 4px;
      font-size: var(--fs-chrome);
    }
    .more {
      padding: 0 4px;
      font-size: var(--fs-chrome);
    }
    .agenda section {
      grid-template-columns: minmax(0, 1fr);
    }
    .agenda h2 button {
      min-height: 36px;
      padding: 8px 14px 0;
    }
    .where {
      display: none;
    }
    .row > button:not(:global(.event-x)) {
      grid-template-columns: 17px minmax(0, 1fr) auto;
      padding-inline: 14px;
    }
    .row > :global(.task-check) {
      margin-left: 6px;
    }
    .row > :global(.task-check + button) {
      grid-template-columns: minmax(0, 1fr) auto;
      padding-left: 12px;
    }
  }
  @container block (max-width: 32px) {
    .week .words strong {
      white-space: nowrap;
    }
  }
  @media (max-width: 760px) {
    .side,
    .side.editor {
      width: 100%;
    }
    .range .step {
      width: 26px;
    }
    .range .period {
      min-width: 76px;
      padding: 0;
      font-size: var(--fs-label);
    }
    .range .long {
      display: none;
    }
    .range .short {
      display: inline;
    }
    .strip {
      padding-left: 14px;
    }
  }
</style>
