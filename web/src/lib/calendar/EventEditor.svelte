<script lang="ts">
  import { untrack } from "svelte";
  import CalendarDateTime from "../CalendarDateTime.svelte";
  import Select from "../ui/Select.svelte";
  import { api, safeUrl } from "../api";
  import ColorField from "./ColorField.svelte";
  import EditorForm from "./EditorForm.svelte";
  import { addDays, localInput, shiftWall } from "./dates";
  import { calendarPaint, type Subject } from "./palette";
  import { repeatOf, repeatOptions, repeatRule } from "./repeat";
  import type { Cal, CalendarEvent, EventDraft } from "./types";

  /** Every field of one event. Save sends only what changed, to one occurrence, the rest of the series or all of it. */
  let { event, calendars, subjects, locked, autofocus, pending, error, resolveTime, save, run, ondelete, onclose, draft = $bindable() }: {
    event: CalendarEvent;
    calendars: Cal[];
    subjects: Subject[];
    /** The event's calendar belongs to an outside account: it can be read, not saved. */
    locked: boolean;
    autofocus: boolean;
    pending: boolean;
    error: string;
    /** The instant of a wall time in a zone; `fold` picks the second of a repeated hour. */
    resolveTime: (wall: string, zone: string, fold?: number) => Promise<string>;
    save: (body: () => Promise<unknown>) => void;
    /** The page's error reporting around other requests. */
    run: (work: () => Promise<unknown>) => Promise<unknown>;
    ondelete?: () => void;
    onclose: () => void;
    /** What is typed but not saved, for the grid. */
    draft: EventDraft | null;
  } = $props();

  /** The event as text and form values. An all-day event's `end` is its last day here, and the day after it on the server. */
  const fields = (e: CalendarEvent) => ({
    title: e.title,
    calendar_id: e.calendar_id,
    subject_id: e.subject_id ?? null,
    color: e.color ?? null,
    all_day: e.all_day,
    start: localInput(e.start, e.all_day, e.timezone),
    end: e.all_day ? addDays(e.end, -1) : localInput(e.end, false, e.timezone),
    timezone: e.timezone,
    description: e.description,
    location: e.location,
    url: e.url,
    rrule: e.rrule,
    exdates: e.exdates.join("\n"),
    privacy: e.privacy,
    busy: e.busy,
    reminders: e.reminders,
    attendees: e.attendees.map((a) => `${a.email},${a.name},${a.response},${a.optional}`).join("\n"),
    attachments: e.attachments.map((a) => `${a.title} | ${a.url}`).join("\n"),
    event_type: e.event_type,
    google_options: JSON.stringify(e.google_options, null, 2),
  });
  const original = untrack(() => $state.snapshot(event)) as CalendarEvent;
  /** What the form was filled from: this occurrence, or the series once the scope says so. */
  let source = $state.raw(original);
  let form = $state(fields(original));
  let scope = $state(original.rrule ? "this" : "all");
  let fold = $state<number | null>(null);
  let editor = $state<EditorForm>();
  export const focusField = () => editor?.focusField();

  const calendar = $derived(calendars.find((c) => c.id === form.calendar_id));
  const inherited = $derived(calendar ? { ...calendarPaint(calendar, subjects), name: calendar.name } : null);

  const REMINDERS = [
    { value: "", label: "None" }, { value: "0", label: "At the start" }, { value: "5", label: "5 minutes before" }, { value: "10", label: "10 minutes before" },
    { value: "30", label: "30 minutes before" }, { value: "60", label: "1 hour before" }, { value: "1440", label: "1 day before" },
  ];
  const reminder = $derived(form.reminders.join(","));
  const reminderOptions = $derived(REMINDERS.some((item) => item.value === reminder) ? REMINDERS
    : [...REMINDERS, { value: reminder, label: `${form.reminders.join(", ")} minutes before` }]);

  const minutesBetween = (from: string, to: string) => (Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 60000;
  /** A new start carries the end along, so the event keeps its length. */
  function setStart(next: string) {
    const { start, end } = form;
    form.start = next;
    if (!next || !start || !end) return;
    form.end = form.all_day
      ? addDays(next, Math.max(0, minutesBetween(`${start}T00:00`, `${end}T00:00`) / 1440))
      : shiftWall(next, Math.max(0, minutesBetween(start, end)));
  }
  function setAllDay(allDay: boolean) {
    const [startDay, endDay] = [form.start.slice(0, 10), form.end.slice(0, 10)];
    form.all_day = allDay;
    form.start = allDay ? startDay : `${startDay}T09:00`;
    // A timed event ending at midnight ends the day before.
    form.end = !allDay ? `${endDay}T10:00` : form.end.endsWith("T00:00") && endDay > startDay ? addDays(endDay, -1) : endDay;
  }

  $effect(() => {
    const { title, calendar_id, subject_id, color, location, start, end } = form;
    const next: EventDraft = { id: original.id, occurrence: original.occurrence, title, calendar_id, subject_id, color, location };
    if (!form.all_day && !original.all_day && start && end && (scope === "this" || !original.rrule)) {
      // Same zone as the saved event, so its UTC offset carries over to the edited wall times.
      const offset = Date.parse(original.start) - Date.parse(`${localInput(original.start, false, original.timezone)}:00Z`);
      next.start = new Date(Date.parse(`${start}:00Z`) + offset).toISOString();
      next.end = new Date(Date.parse(`${end}:00Z`) + offset).toISOString();
    }
    draft = next;
    return () => (draft = null);
  });

  /** Refills the form with what the scope edits: the series' own values, or its values from this occurrence on. */
  async function changeScope() {
    await run(async () => {
      if (scope === "this") source = original;
      else {
        const series = await api<CalendarEvent>(`/calendar/events/${original.id}`);
        if (scope === "future") {
          const instant = (value: string) => new Date(value + (series.all_day ? "T00:00:00Z" : "")).getTime();
          const end = new Date(instant(original.occurrence) + instant(series.end) - instant(series.start)).toISOString();
          source = { ...series, start: original.occurrence, end: series.all_day ? end.slice(0, 10) : end };
        } else source = series;
      }
      form = fields(source);
      fold = null;
    });
  }

  function submit() {
    save(async () => {
      const { start, end, exdates, attendees, attachments, google_options, ...same } = $state.snapshot(form);
      const instant = async (wall: string, saved: string) =>
        !source.all_day && fold === null && wall === localInput(saved, false, form.timezone) ? saved : await resolveTime(wall, form.timezone, fold ?? 0);
      const lines = (text: string) => text.split("\n").filter((line) => line.trim());
      const changes = {
        ...same,
        start: form.all_day ? start : await instant(start, source.start),
        end: form.all_day ? addDays(end, 1) : await instant(end, source.end),
        exdates: lines(exdates),
        attendees: lines(attendees).map((line) => {
          const [email, name = "", response = "needsAction", optional = "false"] = line.split(",");
          return { email: email.trim(), name: name.trim(), response: response.trim(), optional: optional.trim() === "true" };
        }),
        attachments: lines(attachments).map((line) => {
          const [title, ...url] = line.split("|");
          return { title: title.trim(), url: url.join("|").trim() };
        }),
        google_options: JSON.parse(google_options),
      };
      const base = scope === "all" ? await api<CalendarEvent>(`/calendar/events/${original.id}`) : source;
      return api<CalendarEvent>(`/calendar/events/${original.id}`, {
        revision: original.revision,
        scope,
        occurrence: original.occurrence,
        changes: Object.fromEntries(Object.entries(changes).filter(([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(base[key as keyof CalendarEvent] ?? null))),
        delete: false,
      });
    });
  }

  /** What Google needs beside each special event type. */
  const GOOGLE_OPTIONS: Record<string, unknown> = {
    default: {},
    focusTime: { focusTimeProperties: { autoDeclineMode: "declineNone", chatStatus: "doNotDisturb" } },
    outOfOffice: { outOfOfficeProperties: { autoDeclineMode: "declineNone" } },
    workingLocation: { workingLocationProperties: { type: "homeOffice", homeOffice: {} } },
  };
</script>

<EditorForm bind:this={editor} title="Event" closeLabel="Close event" {autofocus} {pending} {error} onsave={locked ? undefined : submit} {ondelete} {onclose}>
  <label>Title<input required maxlength="500" bind:value={form.title} /></label>
  {#if original.rrule}
    <label>Change<Select label="Change" bind:value={scope} onchange={() => void changeScope()}
      options={[{ value: "this", label: "This one" }, { value: "future", label: "This and later" }, { value: "all", label: "All" }]} /></label>
  {/if}
  <CalendarDateTime label="Start" timed={!form.all_day} required bind:value={() => form.start, setStart} />
  <CalendarDateTime label="End" timed={!form.all_day} required bind:value={form.end} />
  <label class="check"><input type="checkbox" checked={form.all_day} onchange={(e) => setAllDay(e.currentTarget.checked)} />All day</label>
  <label>Repeat<Select label="Repeat" kind="list" value={repeatOf(form.rrule)} disabled={scope === "this" && !!original.rrule}
    options={repeatOptions(form.rrule)} onchange={(choice) => (form.rrule = repeatRule(choice, form.rrule))} /></label>
  <label>Place<input bind:value={form.location} /></label>
  <label>Calendar<Select label="Calendar" kind="list" bind:value={form.calendar_id} disabled={scope === "this" && !!original.rrule}
    options={calendars.map((c) => ({ value: c.id, label: c.name, color: calendarPaint(c, subjects).color }))} /></label>
  <label>Notes<textarea rows="3" bind:value={form.description}></textarea></label>
  {#snippet more()}
    <ColorField {subjects} bind:subject={form.subject_id} bind:color={form.color} {inherited} />
    <label>Reminder<Select label="Reminder" kind="list" value={reminder} options={reminderOptions}
      onchange={(value) => (form.reminders = value ? value.split(",").map(Number) : [])} /></label>
    <label>Link<input type="url" bind:value={form.url} /></label>
    <label class="check"><input type="checkbox" bind:checked={form.busy} />Counts as busy</label>
    <label>Privacy<Select label="Privacy" kind="list" bind:value={form.privacy}
      options={[{ value: "default", label: "Default" }, { value: "public", label: "Public" }, { value: "private", label: "Private" }, { value: "confidential", label: "Confidential" }]} /></label>
    <label>Time zone<Select kind="timezone" label="Time zone" bind:value={form.timezone} /></label>
    <label title="For the hour that comes twice when clocks go back">Repeated hour<Select label="Repeated hour" value={String(fold ?? 0)}
      onchange={(value) => (fold = Number(value))} options={[{ value: "0", label: "First" }, { value: "1", label: "Second" }]} /></label>
    <label>Repeat rule<input bind:value={form.rrule} disabled={scope === "this" && !!original.rrule} placeholder="FREQ=WEEKLY;BYDAY=MO,WE;COUNT=12" /></label>
    {#if form.rrule}<label title="One start per line: a date, or a time with its zone">Skipped dates<textarea rows="2" bind:value={form.exdates} disabled={scope === "this"}></textarea></label>{/if}
    <label title="email, name, reply, optional (true or false)">Guests, one per line<textarea rows="2" bind:value={form.attendees}
      placeholder="person@example.com,Person,needsAction"></textarea></label>
    <label>Attachments, one per line<textarea rows="2" bind:value={form.attachments} placeholder="Title | https://…"></textarea></label>
    <label>Google event type<Select label="Google event type" kind="list" bind:value={form.event_type}
      options={[{ value: "default", label: "Normal" }, { value: "focusTime", label: "Focus time" }, { value: "outOfOffice", label: "Out of office" }, { value: "workingLocation", label: "Working location" }]}
      onchange={(type) => (form.google_options = JSON.stringify(GOOGLE_OPTIONS[type], null, 2))} /></label>
    <label>Google properties (JSON)<textarea class="code" rows="3" bind:value={form.google_options} spellcheck="false"></textarea></label>
    {#if original.source_url && safeUrl(original.source_url)}<a href={safeUrl(original.source_url)} target="_blank" rel="noreferrer">Open source</a>{/if}
  {/snippet}
</EditorForm>

<style>
  .code {
    font-family: var(--font-code);
  }
</style>
