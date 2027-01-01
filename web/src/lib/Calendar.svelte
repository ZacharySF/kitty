<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import Icon from "./Icon.svelte";
  import { currentTheme, THEME_EVENT } from "./themes";
  import { wardrobe } from "./themes/wardrobe.svelte";
  import { getTheme } from "./themes/catalog";
  import { useWorkspaceContext } from "./workspaceContext.svelte";
  import { togglePanelFullscreen } from "./panelFullscreen";
  import type { OverflowItem } from "./ui/OverflowMenu.svelte";
  import ToastStack from "./ui/ToastStack.svelte";
  import { useFocus } from "./rika/focus.svelte";
  import type { Acts } from "./calendar/acts";
  import Agenda from "./calendar/Agenda.svelte";
  import CalendarIntegrations from "./calendar/CalendarIntegrations.svelte";
  import CalendarList from "./calendar/CalendarList.svelte";
  import Cells from "./calendar/Cells.svelte";
  import DayPlan from "./calendar/DayPlan.svelte";
  import Days from "./calendar/Days.svelte";
  import EventCard from "./calendar/EventCard.svelte";
  import Foot from "./calendar/Foot.svelte";
  import RepeatDelete from "./calendar/RepeatDelete.svelte";
  import SidePanel from "./calendar/SidePanel.svelte";
  import TaskCard from "./calendar/TaskCard.svelte";
  import TaskList from "./calendar/TaskList.svelte";
  import { addDays, clock12, clockOf, dateAt, placeTimed, wallParts } from "./calendar/dates";
  import { carried, EVENT_MINUTES, type Held, type Spot } from "./calendar/drag";
  import { deleteTarget, eventKey, taskKey, type DeleteScope } from "./calendar/eventDelete";
  import { itemsByDay, spanOf, type Faint, type Item, type Span } from "./calendar/items";
  import { readLine } from "./calendar/line";
  import { hexOf, itemPaint, subjectOf } from "./calendar/palette";
  import { still } from "./motion";
  import { nextFreeGap, PLAN_END, PLAN_LENGTH, PLAN_START } from "./calendar/plan";
  import { placeOf } from "./calendar/place";
  import { wallAt, type QuickSlot } from "./calendar/quickAdd";
  import { Records } from "./calendar/records.svelte";
  import { ACROSS, sheet as lay, stands, type Page, type Sheet, type SheetView } from "./calendar/sheet";
  import { Stage } from "./calendar/stage";
  import type { CalendarEvent, CalendarTask } from "./calendar/types";
  import { onScreen, periodLabel, stepDate, viewDays, VIEWS, weekdaysFrom, type CalendarView } from "./calendar/views";
  import { depthOf, LEVELS, NEAREST, pinchDepth, wheelDepth } from "./calendar/zoom";
  import type { NightView } from "./exam/view";

  /**
   * The calendar, alone on its page: the month's name, the days, and one row at the foot with the line to write in and
   * the pill. Day, week, month and year are one page at four distances (sheet.ts); Agenda and Plan are lists over it.
   */
  let { revision = 0, demo = false, active = true }: { revision?: number; demo?: boolean; active?: boolean } = $props();
  const pane = useWorkspaceContext();
  /** What his pages do for an exam, over the calendar; it is an entry of the window's history, so Back leads out of it. */
  let night = $state.raw<NightView | null>(null);
  const isActive = $derived(active && pane.active && !night);

  /* ── What is looked at ─────────────────────────────────────────────────── */
  /** Seven columns cannot be read on a phone: it opens on the day. */
  let view = $state<CalendarView>(matchMedia("(max-width: 760px)").matches ? "day" : "week");
  /** The calendar and its two quiet pages, opened from ⋯; each has an address, `#calendar/<slug>`. */
  const SECTIONS = [
    { id: "calendar", label: "Calendar", slug: "" },
    { id: "tasks", label: "Tasks", slug: "tasks" },
    { id: "integrations", label: "Import and sync", slug: "imports" },
  ] as const;
  type Section = (typeof SECTIONS)[number]["id"];
  const isSection = (value: unknown): value is Section => SECTIONS.some((one) => one.id === value);
  const slugIn = (hash: string) => { const [name, ...slug] = hash.slice(1).split("/"); return name === "calendar" ? slug.join("/") : null; };
  let section = $state<Section>("calendar");
  /** Opens a page and records it, so Back returns to the previous one. */
  function showSection(next: Section) {
    const { slug } = SECTIONS.find((one) => one.id === next)!, hash = slug ? `#calendar/${slug}` : "#calendar";
    if (pane.active && location.hash !== hash) history.pushState({ ...history.state, calendarSection: next }, "", hash);
    section = next;
  }
  function showNight(next: NightView) {
    history.pushState({ ...history.state, exam: next }, "", "#calendar");
    night = next;
  }
  /** Back, Forward or an address; a bare `#calendar` keeps the page unless its history entry names one. */
  function followAddress() {
    const slug = pane.active ? slugIn(location.hash) : null;
    if (slug === null) return;
    night = (slug === "" && history.state?.exam) || null;
    const named = slug && SECTIONS.find((one) => one.slug === slug), seen = VIEWS.find((one) => one.id === slug), kept = history.state?.calendarSection;
    const [, span = "day", on] = slug.match(/^(?:(week|month)\/)?(\d{4}-\d\d-\d\d)$/) ?? [];
    if (on) {
      // A day, or the week or month around one: as a view's address it is done once it shows.
      history.replaceState({ ...history.state, calendarSection: "calendar" }, "", "#calendar");
      section = "calendar";
      anchor = on;
      setView(span as CalendarView);
    } else if (named) section = named.id;
    else if (seen) {
      // A view has no page of its own: its address is done once it shows, so it can be asked for again.
      history.replaceState({ ...history.state, calendarSection: "calendar" }, "", "#calendar");
      section = "calendar";
      setView(seen.id);
    } else if (isSection(kept)) section = kept;
  }
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  let zone = $state(deviceZone);
  let clock = $state(new Date().toISOString());
  /** The page's zone, named beside the days when it is not this computer's ("GMT-6"). */
  const zoneName = $derived(zone === deviceZone ? "" : new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" })
    .formatToParts(new Date(clock)).find((part) => part.type === "timeZoneName")?.value ?? zone);
  const wallNow = $derived.by(() => { const { date, time } = wallParts(clock, zone); return `${date}T${time}`; });
  const today = $derived(wallNow.slice(0, 10));
  const minute = $derived(Number(wallNow.slice(11, 13)) * 60 + Number(wallNow.slice(14)));
  /** The day everything is built around: the period on screen holds it, and what is written without a day lands on it. */
  let anchor = $state(untrack(() => today));
  let search = $state("");
  let searching = $state(false);
  const days = $derived(viewDays(view, anchor));
  /** What is read: the month around the day with a week on both sides, so a step or a zoom finds its days there already. */
  let farther = $state(false);
  const from = $derived(view === "agenda" ? days[0] : addDays(viewDays(view === "year" || farther ? "year" : "month", anchor)[0], -7));
  const to = $derived(addDays(view === "agenda" ? days.at(-1)! : viewDays(view === "year" || farther ? "year" : "month", anchor).at(-1)!, 8));
  const records = new Records(() => ({ from, to, zone, search }));
  $effect(() => {
    void [revision, from, to, zone, search];
    untrack(() => void records.load());
  });
  /** Saving reports to the tab's status dot. */
  $effect(() => {
    if (!active) return;
    pane.setStatus(records.error ? { state: "failed", detail: records.error } : records.pending > 0 ? { state: "unsaved", detail: "Saving…" } : { state: "saved" });
    return () => pane.setStatus(null);
  });

  /* ── The things on it ──────────────────────────────────────────────────── */
  let theme = $state.raw(getTheme(currentTheme()));
  const eventOf = $derived(new Map(records.data.events.map((event) => [eventKey(event), event])));
  const taskOf = $derived(new Map(records.tasks.map((task) => [taskKey(task), task])));
  /** A thing's colour: its class's, else (an event) its own or its calendar's; a to-do without a class is grey. */
  const paint = (event: Pick<CalendarEvent, "calendar_id" | "subject_id" | "color">) => {
    const { color, subject } = itemPaint(event, records.data.calendars, records.data.subjects);
    return subject ? color : wardrobe.tint(color);
  };
  const grey = $derived(theme.roles.dim);
  const colorOf = (thing: CalendarEvent | CalendarTask) => "start" in thing ? hexOf(paint(thing), theme.graph) : subjectOf(thing, records.data.subjects)?.color ?? grey;
  /** What is written in the line at the foot. */
  let text = $state("");
  /** The time or the days pressed on the page: what is written without its own lands there. */
  let slot = $state.raw<QuickSlot | null>(null);
  const said = $derived(readLine(text, today, slot ?? { start: anchor }, section === "calendar" ? weekdaysFrom(view, anchor, today) : addDays(today, 1)));
  /** What would be put in, already standing where it will land. A single word may still become a month's name. */
  const faint = $derived.by<Faint | null>(() => {
    const color = records.home ? hexOf(paint({ calendar_id: records.home.id, subject_id: null, color: null }), theme.graph) : grey;
    if (said?.does === "add") {
      const { plan } = said, event = said.event && section !== "tasks";
      if (plan.start === null && !slot && !/\s/.test(text.trim())) return null;
      if (!event) return { kind: "task", title: plan.title, color: grey, start: plan.day, end: null };
      return { kind: "event", title: plan.title, color, ...(plan.start === null ? { start: plan.day, end: plan.endDay } : { start: wallAt(plan.day, plan.start), end: wallAt(plan.day, plan.end!) }) };
    }
    if (!slot || text) return null;
    const { start, end } = slot;
    if (start.length === 10) return { kind: end && end > addDays(start, 1) ? "event" : "task", title: "", color: end && end > addDays(start, 1) ? color : grey, start, end: end && end > addDays(start, 1) ? end : null };
    return { kind: "event", title: "", color, start, end: end ?? wallAt(start.slice(0, 10), Number(start.slice(11, 13)) * 60 + Number(start.slice(14)) + EVENT_MINUTES) };
  });
  /** What is being dragged, and where it would land. */
  let moved = $state.raw<(Span & { of: string }) | null>(null);
  const byDay = $derived.by(() => itemsByDay({ events: records.data.events, tasks: records.tasks, zone, now: wallNow, color: colorOf, moved, faint }));
  const NONE: Item[] = [];
  const itemsOn = (day: string) => byDay.get(day) ?? NONE;

  /* ── The page ──────────────────────────────────────────────────────────── */
  let page = $state<HTMLElement>();
  let main = $state<HTMLElement>();
  let rest = $state<HTMLElement>();
  let scroller = $state<HTMLElement>();
  let canvas = $state<HTMLCanvasElement>();
  let marks = $state<HTMLElement>();
  let width = $state(0);
  let height = $state(0);
  let ratio = $state(devicePixelRatio || 1);
  let large = $state(false);
  let family = $state("sans-serif");
  /** Words are measured in the page's face, which arrives after the page: what was measured before it is measured again. */
  let faces = $state(0);
  const measure = $derived.by(() => {
    void faces;
    const pen = document.createElement("canvas").getContext("2d")!, face = family, known = new Map<string, number>();
    return (text: string, size: number) => {
      const key = `${size} ${text}`;
      let wide = known.get(key);
      if (wide === undefined) {
        pen.font = `400 ${size}px ${face}`;
        known.set(key, wide = pen.measureText(text).width);
      }
      return wide;
    };
  });
  const narrow = $derived(width > 0 && width <= 620);
  const paper = $derived<Page>({ w: width, h: height, foot: narrow ? 134 : 94, ratio, large, measure, today, minute });
  const isSheet = (one: CalendarView): one is SheetView => (LEVELS as readonly string[]).includes(one);
  /** The hours the page is made for, kept while something is moved or one has gone to others: nothing jumps under the hand. */
  let hours = $state.raw<[number, number] | undefined>();
  const sheet = $derived(section === "calendar" && isSheet(view) && width ? lay(view, anchor, itemsOn, paper, hours) : null);
  const known = $derived(!!records.loaded && records.loaded.from <= days[0] && records.loaded.to > days.at(-1)!);

  /* ── The hours ─────────────────────────────────────────────────────────── */
  /** The hour at the upper edge once one has gone through them; null where the page opens. */
  let upper: number | null = null;
  const downTo = ({ hours, height, room }: Sheet) => (!hours ? 0 : upper === null ? hours.opens : Math.round(Math.min(upper * hours.high, height - room) * ratio) / ratio);
  const stand = () => { if (scroller && sheet?.hours) scroller.scrollTop = downTo(sheet); };
  /** Lays the page out for what is on it; while one looks at other hours it stays so, whatever is written there. */
  async function settle() {
    if (dragging) return;
    hours = undefined;
    await tick();
    if (upper !== null) hours = sheet?.hours?.shown;
    stand();
  }
  const high = $derived(sheet?.hours?.high);
  const opens = $derived(sheet?.hours?.opens);
  $effect(() => {
    void [scroller, high, opens];
    const timed = section === "calendar" && (view === "day" || view === "week");
    untrack(() => { if (timed) stand(); else { upper = null; hours = undefined; } });
  });
  $effect(() => { if (known) untrack(settle); });
  // What is being written comes in sight.
  $effect(() => {
    const start = faint?.start;
    if (!start || start.length === 10) return;
    untrack(() => {
      if (upper === null || !scroller || !sheet?.hours) return;
      const y = sheet.at(start.slice(0, 10), Number(start.slice(11, 13)) * 60 + Number(start.slice(14))) - sheet.top + ACROSS + sheet.hours.over;
      if (y < scroller.scrollTop || y > scroller.scrollTop + scroller.clientHeight - 60) scroller.scrollTo({ top: y - scroller.clientHeight / 3, behavior: still() ? "auto" : "smooth" });
    });
  });
  function scrolled() {
    if (!scroller || !sheet?.hours || Math.abs(scroller.scrollTop - downTo(sheet)) < 2) return;
    upper = scroller.scrollTop / sheet.hours.high;
    hours ??= sheet.hours.shown;
  }
  /** By key: an hour, or most of what is seen. */
  const goThrough = (by: 1 | -1, far: boolean) => scroller?.scrollBy({ top: by * (far ? scroller.clientHeight * 0.8 : high!), behavior: still() ? "auto" : "smooth" });
  /** Days with nothing on them say the next date there is. */
  let next = $state("");
  const bare = $derived(!!sheet?.bare && known && !search && !faint);
  const ahead = $derived(days[0] > today ? days[0] : today);
  $effect(() => {
    void records.data;
    const start = ahead;
    if (!bare) { next = ""; return; }
    let gone = false;
    records.next(start).then((found) => {
      if (gone) return;
      const { date, time } = found ? (found.at.length === 10 ? { date: found.at, time: "" } : wallParts(found.at, zone)) : { date: "", time: "" };
      next = found ? [dayWords(date), time && clock12(Number(time.slice(0, 2)) * 60 + Number(time.slice(3))), found.title].filter(Boolean).join(", ") : "";
    }, () => { /* The days stand without it. */ });
    return () => (gone = true);
  });
  const words = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }).format(dateAt(day));
  const dayWords = (day: string) => `${words(day, { weekday: "short" })} ${words(day, { month: "short", day: "numeric" })}`;

  /* ── Coming closer, and on in time ─────────────────────────────────────── */
  /** How close one is while the page moves; null at rest. */
  let depth = $state<number | null>(null);
  const title = $derived((depth === null ? view : LEVELS[Math.round(depth)]) === "year" ? anchor.slice(0, 4) : words(anchor, { month: "long" }));
  let stage: Stage | undefined;
  $effect(() => {
    if (!canvas) return;
    stage = untrack(() => new Stage({
      canvas: canvas!,
      rest: () => rest,
      marks: () => [...(marks?.children ?? [])] as HTMLElement[],
      size: () => ({ w: width, h: height, ratio }),
      face: () => {
        const probe = main!.appendChild(document.createElement("i"));
        const of = (name: string) => { probe.style.color = `var(--${name})`; return getComputedStyle(probe).color; };
        const face = { family, large, ink: of("ink"), muted: of("muted"), subtle: of("subtle") };
        probe.remove();
        return face;
      },
      sheet: (one, day) => lay(one, day, itemsOn, paper, one === view ? hours : undefined),
      stands: (one) => stands(one, downTo(one)),
      today: () => today,
      minute: () => minute,
      moving: (at) => (depth = at),
      arrive: async (one, day) => {
        anchor = day;
        view = one;
        farther = false;
        await settle();
        // The page is painted under the canvas before the canvas goes.
        await new Promise(requestAnimationFrame);
      },
    }));
    return () => stage?.destroy();
  });
  $effect(() => { void byDay; stage?.refresh(); });
  /** The day the pointer lies on, to come closer to. */
  const dayUnder = (x: number, y: number) => spotAt(x, y)?.day ?? anchor;
  /** Changes the page to what `change` makes of it: the one that stood fades to it. */
  function turnTo(change: () => void) {
    slot = null;
    void card?.close(acted);
    const old = sheet, down = scroller?.scrollTop ?? 0;
    change();
    void settle();
    if (old && depth === null && section === "calendar" && isSheet(view)) stage?.step(stands(old, down), old.hours ? 0 : down);
  }
  /** Another view: the four distances grow out of each other, the lists take the page's place. */
  function setView(one: CalendarView) {
    const from = depth === null ? view : LEVELS[stage?.heading ?? depthOf(view)];
    if (section !== "calendar") { showSection("calendar"); view = one; return; }
    if (one === from) return;
    slot = null;
    void card?.close(acted);
    // Closer to a week or a month today lies in, one comes to today.
    if (depth === null && view !== "year" && depthOf(one) > depthOf(view) && (view === "month" ? today.slice(0, 7) === anchor.slice(0, 7) : days.includes(today))) anchor = today;
    if (isSheet(one) && isSheet(view) && stage && width) stage.to(depthOf(view), anchor, depthOf(one));
    else view = one;
  }
  /** A month's day opens its week; on a phone, which has no room for seven, the day itself. */
  const openWeek = (day: string) => { slot = null; stage?.to(depthOf(view), day, depthOf(narrow ? "day" : "week")); };
  function openDay(day: string) {
    if (section === "calendar" && isSheet(view) && view !== "day" && stage) { slot = null; stage.to(depthOf(view), day, NEAREST); }
    else { anchor = day; view = "day"; section = "calendar"; }
  }
  const step = (by: number) => { if (section === "calendar" && depth === null) turnTo(() => (anchor = stepDate(view, anchor, by))); };
  const goToday = () => {
    if (section !== "calendar") showSection("calendar");
    if (anchor !== today || upper !== null) turnTo(() => { anchor = today; upper = null; });
  };
  /** Zooms by `by` around a point of the window. */
  function zoomBy(by: number, x: number, y: number, gripped = false) {
    if (section !== "calendar" || !by) return;
    // Agenda and Plan are lists: one leaves them for the page they lie over.
    if (!isSheet(view)) { view = LEVELS[depthOf(view)]; return; }
    if (by < 0 && depthOf(view) <= 1) farther = true;
    slot = null;
    void card?.close(acted);
    stage?.by(depthOf(view), by > 0 && depth === null ? dayUnder(x, y) : anchor, by, gripped);
  }
  /** How far a swipe has come, when its last event was, and which way it has gone on already. */
  let slid = 0, slidAt = 0, swiped = 0;
  function wheel(event: WheelEvent) {
    if (section !== "calendar") return;
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomBy(wheelDepth(event.deltaY * scale), event.clientX, event.clientY);
      return;
    }
    if (!sheet || held?.began || depth !== null) return;
    const aside = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY), by = (aside && event.deltaX ? event.deltaX : event.deltaY) * scale;
    if (!aside && scroller && sheet.room < sheet.height) {
      // Up and down is for the hours, also beside them. A month that is higher than its window goes on in time at its end.
      const { scrollTop, clientHeight, scrollHeight } = scroller;
      if (sheet.hours || (by > 0 ? scrollTop + clientHeight < scrollHeight - 1 : scrollTop > 0)) {
        void card?.close(acted);
        if (scroller.contains(event.target as Node)) return;
        event.preventDefault();
        scroller.scrollTop += by;
        return;
      }
    }
    event.preventDefault();
    if (event.timeStamp - slidAt > 200 || by * (slid || swiped) < 0) slid = swiped = 0;
    slidAt = event.timeStamp;
    // A swipe is one step, however far it runs out; every notch of a wheel is one.
    const { wheelDeltaX = 0, wheelDeltaY = 0 } = event as WheelEvent & { wheelDeltaX?: number; wheelDeltaY?: number }, turns = (wheelDeltaY || wheelDeltaX) / 120;
    const notch = turns !== 0 && Number.isInteger(turns);
    if (swiped && !notch) return;
    slid += by;
    if (!notch && Math.abs(slid) <= 90) return;
    slid = 0;
    swiped = Math.sign(by);
    step(swiped);
  }

  /* ── The line at the foot ──────────────────────────────────────────────── */
  let foot = $state<Foot>();
  let adding = $state(false);
  /** Where it lands, in words, while that day is not on screen. */
  const reading = $derived.by(() => {
    if (!faint || (section === "calendar" && isSheet(view) && view !== "year" && onScreen(view, anchor, faint.start.slice(0, 10)))) return "";
    const at = faint.start.length > 10 ? clockOf(Number(faint.start.slice(11, 13)) * 60 + Number(faint.start.slice(14))) : "";
    return [dayWords(faint.start.slice(0, 10)), at].filter(Boolean).join(", ");
  });
  function leaveLine() { slot = null; }
  async function say() {
    if (!said || adding) return;
    if (said.does === "add") {
      const { plan } = said;
      adding = true;
      const saved = await records.add(plan, said.event && section !== "tasks");
      adding = false;
      if (!saved) return;
      done();
      if (section === "calendar" && !onScreen(view, anchor, plan.day)) turnTo(() => (anchor = plan.day));
      return;
    }
    const order = said;
    done();
    if (order.does === "view") setView(order.view);
    else if (order.does === "step") step(order.by);
    else if (order.to === "today") goToday();
    else if (order.to === "day") { if (view === "day" || !isSheet(view) || section !== "calendar") { anchor = order.day; if (isSheet(view)) view = "day"; if (section !== "calendar") showSection("calendar"); } else openDay(order.day); }
    else {
      if (section !== "calendar") showSection("calendar");
      // A week that begins in the month, not the one that ends the month before.
      const first = dateAt(order.day).getUTCDay();
      turnTo(() => (anchor = view === "week" ? addDays(order.day, (8 - first) % 7) : order.day));
    }
  }
  /** What was written is done with; the keys are the page's again. */
  function done() {
    text = "";
    slot = null;
    foot?.blur();
  }

  /* ── Pressing, dragging, pinching ──────────────────────────────────────── */
  type Carry = Held & { of: string; pointer: number; x: number; y: number; began: boolean };
  let held: Carry | null = null;
  let dragging = $state(false);
  /** A press on an empty place, and where it began. */
  let pressed: { pointer: number; x: number; y: number; from: Spot; drawn: boolean } | null = null;
  const fingers = new Map<number, [number, number]>();
  let apart = 0;
  /** What lies under a point of the window: null outside the page or where no day is. */
  function spotAt(x: number, y: number): Spot | null {
    if (!sheet || !main) return null;
    const box = main.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
    return sheet.spot(x - box.left, y - box.top, (scroller?.scrollTop ?? 0) - (sheet.hours?.over ?? 0));
  }
  function hold(of: string, event: PointerEvent, mode: Held["mode"] = "move", tray = false) {
    if (!isActive || event.button || records.pending) return;
    const item = eventOf.get(of), task = taskOf.get(of);
    if ((item && records.locked.has(item.calendar_id)) || (!item && !task)) return;
    const at: Span = item ? spanOf(item, zone) : { start: task!.due ? spanOf({ start: task!.due, end: task!.due }, zone).start : today, end: null };
    held = { of, mode, at, grab: tray ? null : spotAt(event.clientX, event.clientY), pointer: event.pointerId, x: event.clientX, y: event.clientY, began: false };
  }
  function press(event: PointerEvent) {
    if (!isActive || event.button || !sheet || depth !== null) return;
    const target = event.target as Element;
    if (event.pointerType === "touch") {
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size === 2) {
        letGo();
        apart = distance();
        return;
      }
    }
    const thing = target.closest<HTMLElement>("[data-event]");
    if (thing) {
      if (!target.closest(".task-check, .event-x")) hold(thing.dataset.event!, event, target.closest(".resize") ? "resize" : "move");
      return;
    }
    // Beside an opened thing a press makes it small again, no more.
    if (opened) return;
    // A month's day is one button: pressed it opens, dragged on from it picks days.
    if (target.closest("button:not(.cell), a, input, label") || view === "year") return;
    const from = spotAt(event.clientX, event.clientY);
    if (from) pressed = { pointer: event.pointerId, x: event.clientX, y: event.clientY, from, drawn: false };
  }
  const distance = () => { const [[ax, ay], [bx, by]] = [...fingers.values()]; return Math.max(1, Math.hypot(ax - bx, ay - by)); };
  /** What a drag over empty time picks: half hours of a day, or whole days. A press alone takes the hour that begins there. */
  function span(a: Spot, b?: Spot): QuickSlot {
    if (a.minute === null || a.whole) {
      const [first, last] = [a.day, b?.day ?? a.day].sort();
      return { start: first, end: addDays(last, 1) };
    }
    if (!b) return { start: wallAt(a.day, Math.min(1410, Math.floor(a.minute / 30) * 30)) };
    const other = b.minute ?? a.minute, low = Math.floor(Math.min(a.minute, other) / 30) * 30, high = Math.ceil(Math.max(a.minute, other) / 30) * 30;
    return { start: wallAt(a.day, Math.min(low, 1410)), end: wallAt(a.day, Math.min(1440, Math.max(high, low + 30))) };
  }
  function move(event: PointerEvent) {
    if (fingers.has(event.pointerId)) {
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size === 2) {
        const now = distance(), [[ax, ay], [bx, by]] = [...fingers.values()];
        zoomBy(pinchDepth(now / apart), (ax + bx) / 2, (ay + by) / 2, true);
        apart = now;
        return;
      }
    }
    if (held?.pointer === event.pointerId) {
      if (!held.began) {
        if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < 5) return;
        held.began = dragging = true;
        slot = null;
        hours ??= sheet?.hours?.shown;
        // Over a narrow page the side panel makes way for where its task goes.
        if (!held.grab) sideOver = false;
      }
    } else if (pressed?.pointer === event.pointerId) {
      const [across, down] = [Math.abs(event.clientX - pressed.x), Math.abs(event.clientY - pressed.y)];
      // A finger that goes up or down moves the hours.
      if (!pressed.drawn && (Math.hypot(across, down) < 5 || (event.pointerType === "touch" && sheet?.hours && down >= across))) return;
      pressed.drawn = true;
    } else return;
    const [x, y] = [event.clientX, event.clientY];
    lead(x, y);
    // Held at the upper or the lower edge of the hours, it brings the others under the hand.
    const { top, bottom } = (sheet?.hours && scroller?.getBoundingClientRect()) || { top: -Infinity, bottom: Infinity };
    const by = y > bottom - 24 ? 4 : y > top + ACROSS / 2 && y < top + 1.5 * ACROSS ? -4 : 0;
    if (by !== edge.by) edge = { by, since: performance.now() };
    cancelAnimationFrame(edge.frame ?? 0);
    const go = () => {
      if (!scroller || !(held?.began || pressed?.drawn)) return;
      if (performance.now() - edge.since > 250) {
        scroller.scrollTop += by;
        lead(x, y);
      }
      edge.frame = requestAnimationFrame(go);
    };
    if (by) edge.frame = requestAnimationFrame(go);
  }
  let edge: { by: number; since: number; frame?: number } = { by: 0, since: 0 };
  /** What the hand holds, or the time it draws, goes to a point of the window. */
  function lead(x: number, y: number) {
    const spot = spotAt(x, y);
    if (held?.began) {
      const to = spot && carried(held, spot);
      if (to?.start !== moved?.start || to?.end !== moved?.end) moved = to && { of: held.of, ...to };
    } else if (pressed?.drawn && spot) slot = span(pressed.from, spot);
  }
  async function release(event: PointerEvent) {
    fingers.delete(event.pointerId);
    if (fingers.size) stage?.letGo();
    if (pressed?.pointer === event.pointerId) {
      const { from, drawn } = pressed;
      pressed = null;
      if (!drawn && view === "month") return;
      if (drawn) swallowClick();
      else slot = span(from);
      foot?.focus();
      return;
    }
    if (held?.pointer !== event.pointerId) return;
    const carry = held, to = moved;
    held = null;
    if (!carry.began) return;
    dragging = false;
    swallowClick();
    const item = eventOf.get(carry.of), task = taskOf.get(carry.of);
    if (to && (to.start !== carry.at.start || to.end !== carry.at.end || (task && !task.due))) {
      if (item) await records.moveEvent(item, carry.mode, to);
      else if (task) await records.changeTask(task, { due: to.start });
    }
    if (!held) moved = null;
    if (upper === null) hours = undefined;
  }
  /** The press that ends a drag opens nothing. */
  function swallowClick() {
    const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, true));
  }
  /** Whatever the pointer held goes back to where it was. */
  function letGo() {
    held = null;
    pressed = null;
    dragging = false;
    moved = null;
    if (upper === null) hours = undefined;
    slot = null;
  }

  /* ── Selecting, opening, deleting ──────────────────────────────────────── */
  /** What stands open where it was pressed: by its name now, `nth` apart from what was open before. */
  let opened = $state.raw<{ nth: number; of: string; pressed: Element | null; focus: boolean } | null>(null);
  let count = 0;
  let last: { nth: number; thing: CalendarEvent | CalendarTask } | undefined;
  /** The opened event or task; as it was last read, while a change puts another in its place. */
  const openThing = $derived.by(() => {
    if (!opened) return;
    const thing = eventOf.get(opened.of) ?? taskOf.get(opened.of);
    if (thing) last = { nth: opened.nth, thing };
    return last?.nth === opened.nth ? last.thing : undefined;
  });
  const gone = $derived(!!opened && !eventOf.has(opened.of) && !taskOf.has(opened.of) && !records.pending);
  let card = $state<EventCard | TaskCard>();
  /** When the last press or key came. */
  let acted = 0;
  let frame = $state<HTMLElement>();
  const placed = (of: string, pressed: Element | null) => placeOf(of, frame!, pressed, () => ({ w: across, h: height - paper.foot + 36 }), () => [byDay, sheet, view, section, sideShown]);
  const place = $derived(opened && placed(opened.of, opened.pressed));
  let calendarsOpen = $state(false);
  /** The event or task a click selected: Delete or Backspace removes it; Escape or a click elsewhere lets go. */
  let picked = $state<string | null>(null);
  /** The repeating event or task whose deletion waits for which of its days go. */
  let deleting = $state.raw<{ title: string; choose: (scope: DeleteScope) => void } | null>(null);
  async function open(of: string, click: MouseEvent) {
    const pressed = (click.currentTarget as Element).closest("[data-event]");
    // One at a time: the one that stands open is saved and small again first, or stays for its answer.
    if (!isActive || (card && !(await card.close(acted))) || !placed(of, pressed).home()) return;
    picked = of;
    opened = { nth: count += 1, of, pressed, focus: click.detail === 0 };
  }
  function closed() {
    opened = picked = null;
  }
  /** A change left another in its place: it goes on under that one's name. */
  function became(event: CalendarEvent) {
    if (opened) opened = { ...opened, of: picked = eventKey(event) };
  }
  // Taken away elsewhere. A change that puts another in its place says so at once.
  $effect(() => {
    if (!gone) return;
    const timer = setTimeout(closed, 100);
    return () => clearTimeout(timer);
  });
  /** Tasks ticked in the list on screen: it keeps them, struck through, so a second press can reopen them. */
  const justTicked = new SvelteSet<string>();
  $effect(() => {
    void [section, view, sideShown, isActive];
    untrack(() => justTicked.clear());
  });
  function toggle(task: CalendarTask) {
    justTicked.add(task.id!);
    void records.tick(task);
  }
  /** Deletes an event or a task: a single one at once, with an Undo toast; a repeating one asks which of its days go. */
  async function remove(of: string, scope?: DeleteScope) {
    const event = eventOf.get(of), task = taskOf.get(of);
    if (!isActive || (event && (records.pending || records.locked.has(event.calendar_id)))) return;
    if ((event?.rrule || task?.repeat_frequency) && !scope) {
      deleting = { title: (event ?? task)!.title, choose: (chosen) => void remove(of, chosen) };
      return;
    }
    deleting = null;
    if (!(event ? await records.removeEvent(event, scope) : task && await records.removeTask(task, scope))) return;
    if (opened?.of === of) {
      closed();
      // The field that had the focus is gone with it.
      await tick();
      if (document.activeElement === document.body) frame?.focus({ preventScroll: true });
    }
    if (picked === of) picked = null;
  }
  const acts: Acts = {
    get picked() { return picked; },
    event: (of) => eventOf.get(of),
    task: (of) => taskOf.get(of),
    times: (event) => `${records.words(event.start)} – ${records.words(event.end)}`,
    locked: (event) => records.locked.has(event.calendar_id),
    open: (of, click) => void open(of, click),
    tick: toggle,
    remove: (of) => void remove(of),
  };

  /* ── Plan ──────────────────────────────────────────────────────────────── */
  /** Open tasks on the plan day (undated, dated that day, or timed that day), with planned start minute. */
  const planTasks = $derived.by(() => {
    if (view !== "plan") return [];
    return records.tasks.flatMap((task) => {
      const at = task.due.length > 10 ? wallParts(task.due, zone) : null;
      const here = task.id && task.status !== "cancelled" && (!task.due || (at?.date ?? task.due) === anchor) && (task.status !== "done" || !!task.due || justTicked.has(task.id));
      return here ? [{ task, at: at && at.hour * 60 + at.minute }] : [];
    });
  });
  const planEvents = $derived(view === "plan" ? placeTimed(records.data.events.filter((event) => {
    if (event.all_day) return false;
    const { start, end } = spanOf(event, zone);
    return start.slice(0, 10) <= anchor && end! > `${anchor}T00:00`;
  }), anchor, zone) : []);
  async function planTask(id: string) {
    const entry = planTasks.find((item) => item.task.id === id);
    if (!entry) return;
    const busy = [...planEvents.map((p): [number, number] => [p.start, p.end]),
      ...planTasks.filter((item) => item.at !== null).map((item): [number, number] => [item.at!, item.at! + PLAN_LENGTH])];
    const start = nextFreeGap(busy, Math.max(PLAN_START, anchor === today ? minute : 0), PLAN_LENGTH);
    if (start === null) records.notice = `No free half hour left before ${clock12(PLAN_END)}.`;
    else await records.changeTask(entry.task, { due: wallAt(anchor, start) });
  }

  /* ── The side panel, ⋯, search ─────────────────────────────────────────── */
  /**
   * The side panel (mini month, tasks to schedule): ] folds or opens it. Beside a wide page the choice is
   * remembered; on a narrow one it opens over the page for the moment.
   */
  const SIDE_KEY = "kitty.calendar.side";
  const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
  let sideOpen = $state(stored(SIDE_KEY) === "1");
  let sideOver = $state(false);
  let across = $state(0);
  const small = $derived(across > 0 && across < 900);
  const sideShown = $derived(small ? sideOver : sideOpen);
  function toggleSide() {
    calendarsOpen = false;
    if (small) sideOver = !sideOver;
    else {
      sideOpen = !sideOpen;
      try { localStorage.setItem(SIDE_KEY, sideOpen ? "1" : "0"); } catch { /* It still applies in this session. */ }
    }
  }
  /** Open tasks without a time yet (undated or dated only); a task with a time stands on the page, so scheduled. */
  const trayTasks = $derived(records.tasks.filter((task) => (task.status !== "done" || justTicked.has(task.id!)) && task.status !== "cancelled" && task.due.length <= 10));
  const menu = $derived<OverflowItem[]>([
    ...(records.undoId ? [{ label: "Undo last change", kbd: "Ctrl Z", onselect: () => records.undoId && void records.undo(records.undoId) }] : []),
    ...(section === "calendar" ? [
      { label: "Search", onselect: openSearch },
      { label: sideShown ? "Hide side panel" : "Show side panel", kbd: "]", onselect: toggleSide },
      { label: "Full screen", kbd: "Ctrl F", onselect: () => page && togglePanelFullscreen(page) },
      { separator: true as const },
      { label: "Calendars", onselect: () => (calendarsOpen = true) },
    ] : []),
    ...(section === "tasks" ? [] : [{ label: "All tasks", onselect: () => openSection("tasks") }]),
    ...(section === "integrations" ? [] : [{ label: "Import and sync", onselect: () => openSection("integrations") }]),
  ]);
  function openSection(next: Section) {
    // The other pages have no search field to show what it hides.
    closeSearch();
    showSection(next);
  }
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
  useFocus(() => openThing && "start" in openThing
    ? { kind: "calendar_event", id: openThing.id, title: openThing.title || "Untitled event",
        detail: [openThing.all_day ? `${openThing.start.slice(0, 10)} all day` : `${openThing.start} to ${openThing.end}`, openThing.location].filter(Boolean).join(" · ") }
    : section === "calendar" ? { kind: "calendar_range", title: periodLabel(view, anchor, days), detail: `${view} view, ${days[0]} to ${days.at(-1)}` } : null);

  /* ── Keys ──────────────────────────────────────────────────────────────── */
  /** A key on the page itself, not in a field, a dialog, a menu or another part of the window. What stands open is of the page until one writes in it. */
  const onPage = (target: HTMLElement) =>
    (target.contains(page ?? null) || !!page?.closest("[data-kitty-panel]")?.contains(target)) && !target.isContentEditable &&
    (target.matches(".grown") || !target.closest("input:not([type=checkbox]), textarea, select, dialog, [role=dialog], [role=menu], [popover]"));
  function key(event: KeyboardEvent) {
    acted = event.timeStamp;
    if (!isActive) return;
    const target = event.target as HTMLElement, undoing = records.undoId;
    if ((event.ctrlKey || event.metaKey) && event.key === "z" && undoing && !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      event.preventDefault();
      void records.undo(undoing);
      return;
    }
    if (event.defaultPrevented) return;
    // Escape on the question about a repeating one closes only that.
    if (event.key === "Escape" && !deleting) {
      calendarsOpen = false;
      letGo();
      text = "";
      if (card) void card.close(acted);
      else picked = null;
      sideOver = false;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || !onPage(target)) return;
    // Typing at an opened thing goes on in its name, this letter first.
    if (target.matches(".grown") && (event.key === "Enter" || (event.key.length === 1 && event.key !== " "))) {
      if (event.key === "Enter") event.preventDefault();
      card?.focusField();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") return deleteKey(event, target);
    // These are the window's: Rika, the sidebar, the list of keys.
    if (["/", "[", "?"].includes(event.key)) return;
    const { left, top, width: w, height: h } = (main ?? target).getBoundingClientRect();
    if (event.key === "]") { if (section === "calendar") toggleSide(); }
    else if (["ArrowLeft", "ArrowRight"].includes(event.key) && !event.shiftKey) step(event.key === "ArrowLeft" ? -1 : 1);
    else if (sheet?.hours && ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(event.key) && !event.shiftKey) goThrough(event.key.endsWith("Up") ? -1 : 1, event.key.startsWith("Page"));
    else if (section === "calendar" && ["+", "=", "-"].includes(event.key)) zoomKey(event.key === "-" ? -1 : 1, left + w / 2, top + h / 2);
    // Whatever is typed on the page goes into the line, this letter first.
    else if (event.key.length === 1 && event.key !== " ") return foot?.focus();
    else return;
    event.preventDefault();
  }
  function zoomKey(by: 1 | -1, x: number, y: number) {
    if (!isSheet(view)) return zoomBy(by, x, y);
    if (by < 0) farther = true;
    slot = null;
    stage?.to(depthOf(view), anchor, (stage.heading ?? depthOf(view)) + by);
  }
  /** Delete or Backspace removes the focused event or task, else the selected one. */
  function deleteKey(event: KeyboardEvent, target: HTMLElement) {
    if (event.repeat || event.shiftKey) return;
    const focused = target.closest<HTMLElement>("[data-event]")?.dataset.event;
    if (!focused && !picked) return;
    // Taken even when nothing is deleted (a read-only event), so Backspace never turns into Back.
    event.preventDefault();
    const of = focused ?? picked!;
    if (taskOf.has(of) || deleteTarget(records.data.events, records.locked, focused, picked)) void remove(of);
  }

  $effect(() => { if (!isActive) untrack(() => { letGo(); void card?.close(acted); }); });
  onMount(() => {
    followAddress();
    if (pane.active && slugIn(location.hash) === "") history.replaceState({ ...history.state, calendarSection: section }, "");
    const look = () => {
      theme = getTheme(currentTheme());
      large = document.documentElement.dataset.density === "comfortable";
      family = getComputedStyle(page!).fontFamily;
    };
    const face = () => (faces += 1);
    const resolution = () => (ratio = devicePixelRatio || 1);
    look();
    // A theme's own face and the text size come a moment after its colours.
    const watch = new MutationObserver(look);
    watch.observe(document.documentElement, { attributeFilter: ["data-theme", "data-density", "data-theme-motif"] });
    window.addEventListener("popstate", followAddress);
    window.addEventListener("hashchange", followAddress);
    window.addEventListener(THEME_EVENT, look);
    window.addEventListener("resize", resolution);
    document.fonts.addEventListener("loadingdone", face);
    const timer = setInterval(() => (clock = new Date().toISOString()), 15_000);
    return () => {
      watch.disconnect();
      window.removeEventListener("popstate", followAddress);
      window.removeEventListener("hashchange", followAddress);
      window.removeEventListener(THEME_EVENT, look);
      window.removeEventListener("resize", resolution);
      document.fonts.removeEventListener("loadingdone", face);
      clearInterval(timer);
    };
  });
</script>

<svelte:window onpointermove={move} onpointerup={release} onpointercancel={(event) => { fingers.delete(event.pointerId); if (held || pressed) letGo(); }} onkeydown={key}
  onpointerdown={(event) => {
    acted = event.timeStamp;
    // A press anywhere but an event, a task, what stands open or a popover lets the selected one go.
    if (picked && !(event.target as Element).closest?.("[data-event], [role=dialog]")) picked = null;
  }} />

<section class="calendar" class:dragging bind:this={page} data-fills-window data-writes aria-label="Calendar workspace">
  <div class="columns" tabindex="-1" bind:this={frame} bind:clientWidth={across}>
    <!-- svelte-ignore a11y_no_static_element_interactions (the line at the foot does by key what a press on an empty time does) -->
    <div class="main" bind:this={main} bind:clientWidth={width} bind:clientHeight={height} onpointerdown={press} onwheel={wheel} style:--pad={width < 560 ? "14px" : "32px"}
      style:--thing={large ? "15px" : "14px"} style:--thing-when={large ? "14px" : "13px"} style:--thing-line={large ? "19px" : "18px"}>
      <h1 class="title">{#if section !== "calendar"}<button type="button" class="back" onclick={() => showSection("calendar")}>Calendar</button> / {/if}<button type="button" data-calls-sidebar onclick={(event) => pane.callSidebar(!event.detail)}>{section === "calendar" ? title : SECTIONS.find((one) => one.id === section)!.label}</button></h1>
      <div class="said">
        {#if searching && section === "calendar"}
          <input type="search" bind:this={searchField} bind:value={search} aria-label="Search the calendar" placeholder="Search"
            onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeSearch(); } }} />
          <button type="button" class="icon-button" aria-label="Close search" title="Close search (Esc)" onclick={closeSearch}><Icon name="close" size={15} /></button>
        {/if}
        {#if records.error && !calendarsOpen}
          <p role="alert">{records.error}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (records.error = "")}><Icon name="close" size={14} /></button></p>
        {:else if records.notice}
          <p role="status">{records.notice}<button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (records.notice = "")}><Icon name="close" size={14} /></button></p>
        {/if}
      </div>
      {#if sheet}
        <div class="rest" class:away={depth !== null}>
          <Days {sheet} {acts} {ratio} zone={zoneName} empty={next} bind:root={rest} bind:scroller onscroll={scrolled} onday={openDay}
            onmonth={(day) => stage?.to(depthOf(view), day, 1)}>
            {#snippet month()}<Cells {sheet} items={itemsOn} {ratio} {width} {height} quiet={dragging || !!slot} onday={openWeek} />{/snippet}
          </Days>
        </div>
      {:else if section !== "integrations"}
        <div class="list" class:plan={section === "calendar" && view === "plan"}>
          {#if section === "tasks"}
            <TaskList tasks={records.tasks} subjects={records.data.subjects} {today} {picked} when={records.words} onopen={(task, click) => open(taskKey(task), click)} ontoggle={(task) => toggle(task)} ondelete={(task) => void remove(taskKey(task))} />
          {:else if section === "calendar" && view === "agenda"}
            <Agenda {days} {today} items={itemsOn} {acts} onday={openDay} />
          {:else if section === "calendar" && view === "plan"}
            <span class="planned" class:today={anchor === today}>{words(anchor, { weekday: "short" })} {Number(anchor.slice(8))}</span>
            <DayPlan
              now={anchor === today ? minute : null}
              busy={records.pending > 0}
              events={planEvents.map((p) => ({ key: eventKey(p.event), title: p.event.title, start: p.start, end: p.end, column: p.column, columns: p.columns,
                style: `--block:${paint(p.event)}`, picked: picked === eventKey(p.event), open: (click: MouseEvent) => open(eventKey(p.event), click),
                ondelete: records.locked.has(p.event.calendar_id) ? undefined : () => void remove(eventKey(p.event)) }))}
              tasks={planTasks.map(({ task, at }) => ({ task, at, key: taskKey(task), color: subjectOf(task, records.data.subjects)?.color, picked: picked === taskKey(task),
                open: (click: MouseEvent) => open(taskKey(task), click), ontoggle: () => toggle(task), ondelete: () => void remove(taskKey(task)) }))}
              onplan={(id) => void planTask(id)}
              onunplan={(id) => { const entry = planTasks.find((item) => item.task.id === id); if (entry) void records.changeTask(entry.task, { due: anchor }); }} />
          {/if}
        </div>
      {/if}
      <!-- It stays mounted, so a running sync keeps going. -->
      <div class="list" hidden={section !== "integrations"}>
        <CalendarIntegrations visible={section === "integrations"} active={isActive} {demo} tz={zone} {anchor} {paint} run={records.run} load={records.load}
          onerror={(message) => (records.error = message)} onnotice={(message) => (records.notice = message)} onundo={(id) => (records.undoId = id)} />
      </div>
      <canvas bind:this={canvas} hidden aria-hidden="true"></canvas>
      <div class="depth" class:on={depth !== null} bind:this={marks} aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <Foot bind:this={foot} id={`${pane.id}-calendar-tools`} bind:text active={isActive} {reading} view={section !== "calendar" ? null : depth === null ? view : LEVELS[Math.round(depth)]} {height} {menu}
        onsay={() => void say()} onleave={leaveLine} onview={setView} onstep={step} ontoday={goToday} />
    </div>
    {#if opened && place && openThing}
      {@const { nth, of, focus } = opened}{@const thing = openThing}
      {#key nth}
        {#if "start" in thing}<EventCard bind:this={card} event={thing} {records} {zone} {today} color={colorOf(thing)} {place} {focus} onbecame={became} ondelete={() => void remove(of)} onclosed={closed} onnight={showNight} />
        {:else}<TaskCard bind:this={card} task={thing} {records} {zone} {today} color={colorOf(thing)} {place} {focus} ontick={() => toggle(thing)} ondelete={() => void remove(of)} onclosed={closed} />{/if}
      {/key}
    {/if}
    {#if calendarsOpen}
      <div class="side editor" class:over={small}><CalendarList calendars={records.data.calendars} subjects={records.data.subjects} bind:tz={zone} pending={records.pending > 0} error={records.error} onclose={() => (calendarsOpen = false)}
        save={async (work) => (await records.run(async () => { await work(); await records.load(); return true; })) === true} /></div>
    {:else if sideShown && section === "calendar"}
      <div class="side" class:over={small}><SidePanel selected={anchor} {today} tasks={view === "plan" ? null : trayTasks} {acts} onpick={(day) => { turnTo(() => (anchor = day)); sideOver = false; }}
        onhold={(of, press) => hold(of, press, "move", true)} onclose={small ? () => (sideOver = false) : undefined} /></div>
    {/if}
    {#if night}{#await import("./exam/ExamNight.svelte") then { default: ExamNight }}<ExamNight view={night} onleave={() => history.back()} />{/await}{/if}
  </div>
</section>

{#if deleting}
  <RepeatDelete title={deleting.title} onchoose={deleting.choose} onclose={() => (deleting = null)} />
{/if}

{#if isActive}
  <ToastStack items={records.removed} total={Records.UNDO_MS} label="Calendar changes" offset="var(--rika-toasts, 0px)" publish="--calendar-toasts"
    ondismiss={(item) => (records.removed = records.removed.filter((other) => other.id !== item.id))}>
    {#snippet toast(item)}
      <div class="top">
        <span>{item.what}</span>
        <button class="x" aria-label="Dismiss" onclick={() => (records.removed = records.removed.filter((other) => other.id !== item.id))}><Icon name="close" size={13} /></button>
      </div>
      <strong>{item.title}</strong>
      <div class="acts"><button class="button" onclick={() => records.undo(item.id)}>Undo</button></div>
    {/snippet}
  </ToastStack>
{/if}

<style>
  .calendar {
    /* An event's fill in Plan: this much of its colour over the page; under the pointer, a little more. */
    --tint: 24%;
    --tint-hot: 28%;
    --r-event: 0px;
    --gutter: 72px;
    /* The accent as text: deepened toward ink, 4.5:1 on every theme's page. */
    --today-ink: color-mix(in srgb, var(--accent) 75%, var(--ink));
    display: grid;
    background: var(--canvas);
    color: var(--ink);
  }
  .columns {
    position: relative;
    display: flex;
    min-width: 0;
    min-height: 0;
  }
  .columns:focus {
    outline: none;
  }
  .main {
    /* What a list begins at, as the days do. */
    --page-x: var(--pad);
    container: calendar / inline-size;
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }
  .title {
    position: absolute;
    top: 14px;
    left: var(--pad);
    z-index: 6;
    margin: 0;
  }
  .title button {
    padding: 0;
    background: none;
    font: inherit;
    letter-spacing: inherit;
  }
  .title .back:not(:hover) {
    color: var(--subtle);
  }
  /* What the page has to say, and its search: at the right of its name. */
  .said {
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 7;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 60%;
  }
  .said p {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    background: var(--canvas);
    color: var(--ink);
    font-size: var(--fs-control);
    overflow-wrap: anywhere;
  }
  .rest {
    position: absolute;
    inset: 0;
    touch-action: none;
  }
  /* Not by visibility: a panel in full screen makes all of itself visible. */
  .rest.away {
    opacity: 0;
    pointer-events: none;
  }
  .rest:has(:global(.scrolls)) {
    touch-action: pan-y;
  }
  canvas {
    position: absolute;
    inset: 0;
    z-index: 5;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  /* How close one is, at the right edge while it changes: the pill says the rest. */
  .depth {
    position: absolute;
    top: 50%;
    right: 0;
    z-index: 6;
    display: grid;
    justify-items: end;
    gap: 9px;
    opacity: 0;
    pointer-events: none;
    transform: translateY(-50%);
    transition: opacity 0.3s 0.25s;
  }
  .depth.on {
    opacity: 1;
    transition: opacity 0.1s;
  }
  .depth i {
    width: 26px;
    height: 2px;
    background: var(--ink);
  }
  .depth i:nth-child(2) {
    width: 20px;
  }
  .depth i:nth-child(3) {
    width: 14px;
  }
  .depth i:nth-child(4) {
    width: 8px;
  }
  /* A list scrolls between the page's name and its foot. */
  .list {
    position: absolute;
    inset: 46px 0 54px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .list[hidden] {
    display: none;
  }
  .plan {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .planned {
    flex: none;
    padding-left: 72px;
    color: var(--subtle);
    font-size: 15px;
    line-height: 20px;
  }
  .planned.today {
    color: var(--ink);
  }
  @container calendar (max-width: 620px) {
    .list {
      bottom: 94px;
    }
  }
  .dragging,
  .dragging :global(*) {
    cursor: grabbing !important;
  }
  .dragging :global(.event-x) {
    opacity: 0 !important;
  }
  /* What an opened thing would cover, it itself among them. */
  .columns :global([data-behind]) {
    opacity: 0;
    transition: opacity 0.08s;
  }

  /* The one column beside the page: the side panel, or whatever is being edited. */
  .side {
    flex: none;
    width: 288px;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 14px 18px 24px;
  }
  .side.editor {
    width: 380px;
    padding: 0;
    overflow: hidden;
  }
  /* Beside a narrow page it opens over the page's right side instead. */
  .side.over {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 8;
    max-width: 100%;
    background: var(--solid-panel);
  }
  @media (max-width: 760px) {
    .side,
    .side.editor {
      width: 100%;
    }
  }
</style>
