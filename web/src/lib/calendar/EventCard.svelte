<script lang="ts">
  import Select from "../ui/Select.svelte";
  import { safeUrl } from "../api";
  import { isClass } from "../classes/course";
  import { meetingOf, pageOf } from "../classes/meeting";
  import { openClassPage } from "../classes/page.svelte";
  import { drawn } from "../notes/drawn.svelte";
  import { examOf } from "../exam/exam";
  import ExamWords from "../exam/ExamWords.svelte";
  import type { NightView } from "../exam/view";
  import { Changes } from "./changes.svelte";
  import ColorField from "./ColorField.svelte";
  import { addDays, wallParts } from "./dates";
  import type { DeleteScope } from "./eventDelete";
  import Grown from "./Grown.svelte";
  import { spanOf } from "./items";
  import Line from "./Line.svelte";
  import { calendarPaint } from "./palette";
  import type { Place } from "./place";
  import type { EventChange, Records } from "./records.svelte";
  import { repeatOf, repeatOptions, repeatRule } from "./repeat";
  import type { CalendarEvent } from "./types";
  import { readWhen, sayWhen, type When } from "./when";

  /**
   * An event that opened where it stands. Each of its lines is kept as one leaves it, each of its choices at once; of a
   * repeating one it asks once which days are meant. Undo takes the last change back.
   */
  let { event, records, zone, today, color, place, focus, onbecame, ondelete, onclosed, onnight }: {
    event: CalendarEvent;
    records: Records;
    zone: string;
    today: string;
    color: string;
    place: Place;
    focus: boolean;
    /** A change left another event in its place: the later part of a series, or it moved. */
    onbecame: (event: CalendarEvent) => void;
    ondelete: () => void;
    onclosed: () => void;
    /** What his pages do for this exam. */
    onnight: (view: NightView) => void;
  } = $props();
  let card = $state<Grown>();
  export const close = (since: number) => card!.close(since);
  export const focusField = () => card!.focusField();

  const { calendars, subjects } = $derived(records.data);
  const locked = $derived(records.locked.has(event.calendar_id));
  const calendar = $derived(calendars.find((one) => one.id === event.calendar_id));
  const inherited = $derived(calendar ? { ...calendarPaint(calendar, subjects), name: calendar.name } : null);
  const span = $derived(spanOf(event, zone));
  const exam = $derived(examOf(event, records.data));

  type Name = "title" | "when" | "location" | "description" | "url" | "rrule" | "exdates" | "attendees" | "attachments" | "google_options";
  const said = $derived<Record<Name, string>>({
    title: event.title,
    when: sayWhen(span, event.rrule, today),
    location: event.location,
    description: event.description,
    url: event.url,
    rrule: event.rrule,
    exdates: event.exdates.join("\n"),
    attendees: event.attendees.map((one) => [one.email, one.name, one.response, ...(one.optional ? ["true"] : [])].join(", ")).join("\n"),
    attachments: event.attachments.map((one) => `${one.title} | ${one.url}`).join("\n"),
    google_options: JSON.stringify(event.google_options),
  });
  const changes = new Changes<Name>(() => said, leaveLine);
  const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
  function leaveLine(name: Name, text: string) {
    if (name === "title") return text ? change({ title: text.replace(/\s+/g, " ") }, name) : changes.drop(name);
    if (name === "when") return changeWhen(text);
    if (name === "exdates") return change({ exdates: lines(text) }, name);
    if (name === "attendees") return change({ attendees: lines(text).map((line) => {
      const [email, who = "", response = "", optional = ""] = line.split(",").map((part) => part.trim());
      return { email, name: who, response: response || "needsAction", optional: optional === "true" };
    }) }, name);
    if (name === "attachments") return change({ attachments: lines(text).map((line) => {
      const [title, ...url] = line.split("|");
      return { title: title.trim(), url: url.join("|").trim() };
    }) }, name);
    if (name === "google_options") {
      try { return change({ google_options: JSON.parse(text || "{}") }, name); }
      catch { records.error = "Google properties are not valid JSON."; return; }
    }
    return change({ [name]: text }, name);
  }

  /* ── Which days a change is for ────────────────────────────────────────── */
  const SCOPES: { scope: DeleteScope; label: string }[] = [{ scope: "this", label: "This one" }, { scope: "future", label: "This and later" }, { scope: "all", label: "All" }];
  const forDays = (scopes: DeleteScope[], then: (scope: DeleteScope) => void, line?: Name) => (event.rrule ? changes.ask(scopes, then, line) : then("all"));
  /** A series keeps its calendar and its rule for all of its days. */
  const SERIES = ["calendar_id", "rrule", "exdates"];
  const change = (what: EventChange, line?: Name) =>
    forDays(Object.keys(what).some((name) => SERIES.includes(name)) ? ["future", "all"] : ["this", "future", "all"], (scope) => keep(what, scope, line), line);
  function changeWhen(text: string) {
    // Of a series, one day alone may go anywhere; other weekdays are for the series.
    const once = readWhen(text, span, event.rrule, true), every = readWhen(text, span, event.rrule);
    if (!every) return;
    const one = !!once && !once.days && once.rrule === event.rrule, weekly = event.rrule.startsWith("FREQ=WEEKLY");
    const dated = weekly && !every.days && every.rrule === event.rrule && every.start.slice(0, 10) !== span.start.slice(0, 10);
    forDays(dated ? ["this"] : one ? ["this", "future", "all"] : ["future", "all"], (scope) => keep({ when: scope === "this" ? once! : every }, scope, "when"), "when");
  }

  /* ── Keeping ───────────────────────────────────────────────────────────── */
  let undo = $state.raw<{ id: number; was: CalendarEvent } | null>(null);
  const keep = (what: EventChange, scope: DeleteScope, line?: Name) => changes.keep(async () => {
    const was = event;
    // Deleted while a line was still being written: there is nothing left to keep it in.
    if (!records.data.events.some((one) => one.id === was.id)) return true;
    const kept = await records.changeEvent(was, what, scope);
    if (!kept) return false;
    undo = kept.undo ? { id: kept.undo, was } : null;
    if (kept.event) onbecame(kept.event);
    return true;
  }, line);
  async function takeBack() {
    const { id, was } = undo!;
    undo = null;
    await records.undo(id);
    onbecame(was);
  }
  /* ── The page of a class ───────────────────────────────────────────────── */
  /** Its meeting, while that is still to come or has a page. */
  const meeting = $derived.by(() => {
    if (!isClass(event, records.data)) return null;
    const meeting = meetingOf(event, records.data);
    return Date.parse(event.end) > Date.now() || pageOf(meeting, drawn.pages) ? meeting : null;
  });
  void drawn.load().catch(() => { /* Then only what is to come has the word. */ });
  /* ── More ──────────────────────────────────────────────────────────────── */
  let open = $state(false);
  const REMINDERS = [
    { value: "", label: "None" }, { value: "0", label: "At the start" }, { value: "5", label: "5 minutes before" }, { value: "10", label: "10 minutes before" },
    { value: "30", label: "30 minutes before" }, { value: "60", label: "1 hour before" }, { value: "1440", label: "1 day before" },
  ];
  const reminder = $derived(event.reminders.join(","));
  const reminders = $derived(REMINDERS.some((one) => one.value === reminder) ? REMINDERS : [...REMINDERS, { value: reminder, label: `${event.reminders.join(", ")} minutes before` }]);
  const wholeDays = $derived(span.start.length === 10);
  function setWhole(whole: boolean) {
    const start = span.start.slice(0, 10), end = span.end!.slice(0, 10), over = whole && !span.end!.endsWith("T00:00");
    const when: When = { start: whole ? start : `${start}T09:00`, end: whole ? (over ? addDays(end, 1) : end) : `${addDays(end, -1)}T10:00`, rrule: event.rrule, days: null };
    change({ when });
  }
  /** The other instant with the same hour on the clock, on the night it goes back. */
  const twin = $derived.by(() => {
    if (event.all_day) return null;
    const { date, time } = wallParts(event.start, zone);
    for (const by of [3_600_000, -3_600_000]) {
      const other = wallParts(new Date(Date.parse(event.start) + by).toISOString(), zone);
      if (other.date === date && other.time === time) return { by, second: by < 0 };
    }
    return null;
  });
  const later = (value: string, by: number) => new Date(Date.parse(value) + by).toISOString();
  /** What only Google knows shows for its calendars, and wherever it says something. */
  const google = $derived(!!calendar?.google_id || event.event_type !== "default" || Object.keys(event.google_options).length > 0);
  /** What Google needs beside each special event type. */
  const GOOGLE_OPTIONS: Record<string, Record<string, unknown>> = {
    default: {},
    focusTime: { focusTimeProperties: { autoDeclineMode: "declineNone", chatStatus: "doNotDisturb" } },
    outOfOffice: { outOfOfficeProperties: { autoDeclineMode: "declineNone" } },
    workingLocation: { workingLocationProperties: { type: "homeOffice", homeOffice: {} } },
  };
  const source = $derived(event.source_url ? safeUrl(event.source_url) : undefined);
  const link = $derived(event.url ? safeUrl(event.url) : undefined);
  const bad = $derived(!readWhen(changes.text("when"), span, event.rrule));
</script>

<Grown bind:this={card} label="Event" {color} {place} {focus} bind:open deletable={!locked} wide={exam ? 330 : undefined} {changes} {ondelete} {onclosed}>
  <Line {changes} name="title" label="Name" big long {locked} />
  <Line {changes} name="when" label="Days and time" {bad} {locked} />
  {#if exam}<ExamWords {event} onopen={onnight} />{/if}
  <Line {changes} name="location" label="Place" placeholder="Place" {locked} />
  <Line {changes} name="description" label="Note" placeholder="Note" long {locked} />
  {#snippet words()}
    {#if changes.asked}
      <div class="asked" role="group" aria-label="Which days are meant">
        {#each SCOPES.filter((one) => changes.asked!.scopes.includes(one.scope)) as { scope, label } (scope)}<button type="button" onclick={() => changes.asked!.answer(scope)}>{label}</button>{/each}
      </div>
    {:else}
      {#if meeting}{@const one = meeting}<button type="button" onclick={() => openClassPage(one)}>Page</button>{/if}
      {#if undo && records.undoId === undo.id}<button type="button" onclick={() => void takeBack()}>Undo</button>{/if}
    {/if}
  {/snippet}
  {#snippet rest()}
    <div class="row"><span>All day</span><Select label="All day" kind="list" value={wholeDays ? "yes" : "no"} disabled={locked} onchange={(value) => setWhole(value === "yes")} options={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} /></div>
    <div class="row"><span>Repeats</span><Select label="Repeats" kind="list" value={repeatOf(event.rrule)} disabled={locked} options={repeatOptions(event.rrule)}
      onchange={(choice) => change({ rrule: repeatRule(choice, event.rrule) })} /></div>
    {#if event.rrule}
      <Line {changes} name="rrule" label="Repeat rule" caption="Rule" long {locked} />
      <Line {changes} name="exdates" label="Skipped dates, one a line" caption="But not on" placeholder="2027-03-15" list {locked} />
    {/if}
    <div class="row"><span>Calendar</span><Select label="Calendar" kind="list" value={event.calendar_id} disabled={locked} onchange={(calendar_id) => change({ calendar_id })}
      options={calendars.map((one) => ({ value: one.id, label: one.name, color: calendarPaint(one, subjects).color }))} /></div>
    {#if !locked}<ColorField {subjects} bind:subject={() => event.subject_id, (subject_id) => change({ subject_id })} bind:color={() => event.color, (color) => change({ color })} {inherited} />{/if}
    <div class="row"><span>Reminder</span><Select label="Reminder" kind="list" value={reminder} disabled={locked} options={reminders} onchange={(value) => change({ reminders: value ? value.split(",").map(Number) : [] })} /></div>
    <Line {changes} name="url" label="Link" caption="Link" placeholder="https://…" {locked} />
    {#if link}<div class="row"><span></span><a href={link} target="_blank" rel="noreferrer">Open link</a></div>{/if}
    <Line {changes} name="attendees" label="People, one a line: address, name" caption="People" placeholder="address, name" list {locked} />
    <Line {changes} name="attachments" label="Attachments, one a line: title | address" caption="Files" placeholder="title | https://…" list {locked} />
    <div class="row"><span>Shows as</span><Select label="Shows as" kind="list" value={event.busy ? "busy" : "free"} disabled={locked} onchange={(value) => change({ busy: value === "busy" })} options={[{ value: "busy", label: "Busy" }, { value: "free", label: "Free" }]} /></div>
    <div class="row"><span>Privacy</span><Select label="Privacy" kind="list" value={event.privacy} disabled={locked} onchange={(privacy) => change({ privacy })}
      options={[{ value: "default", label: "Default" }, { value: "public", label: "Public" }, { value: "private", label: "Private" }, { value: "confidential", label: "Confidential" }]} /></div>
    <div class="row"><span>Time zone</span><Select kind="timezone" label="Time zone" value={event.timezone} disabled={locked} onchange={(timezone) => change({ timezone })} /></div>
    {#if twin}<div class="row" title="The clocks go back: this hour comes twice"><span>This hour</span><Select label="Which of the two hours" kind="list" value={twin.second ? "second" : "first"} disabled={locked}
      onchange={() => change({ start: later(event.start, twin.by), end: later(event.end, twin.by) })} options={[{ value: "first", label: "The first time" }, { value: "second", label: "The second time" }]} /></div>{/if}
    {#if google}
      <div class="row"><span>In Google</span><Select label="Google event type" kind="list" value={event.event_type} disabled={locked} onchange={(event_type) => change({ event_type, google_options: GOOGLE_OPTIONS[event_type] })}
        options={[{ value: "default", label: "Normal" }, { value: "focusTime", label: "Focus time" }, { value: "outOfOffice", label: "Out of office" }, { value: "workingLocation", label: "Working location" }]} /></div>
      <Line {changes} name="google_options" label="Google properties, as JSON" caption="Properties" long {locked} />
    {/if}
    {#if source}<div class="row"><span></span><a href={source} target="_blank" rel="noreferrer">Open source</a></div>{/if}
  {/snippet}
</Grown>

<style>
  .asked {
    display: flex;
    gap: 14px;
  }
</style>
