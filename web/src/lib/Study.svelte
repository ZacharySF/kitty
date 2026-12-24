<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import Icon from "./Icon.svelte";
  import { createNotePage, setStudyClassFilter } from "./noteClasses";
  import PageActions from "./PageActions.svelte";
  import { useFocus } from "./rika/focus.svelte";
  import AddExam from "./study/AddExam.svelte";
  import ExamsView from "./study/ExamsView.svelte";
  import ItemEditor from "./study/ItemEditor.svelte";
  import PlanDialog from "./study/PlanDialog.svelte";
  import ProgressView from "./study/ProgressView.svelte";
  import SessionEditor from "./study/SessionEditor.svelte";
  import { deviceZone, studyTimer } from "./studyTimer.svelte";
  import StudyNotes from "./study/StudyNotes.svelte";
  import TimerSettings from "./study/TimerSettings.svelte";
  import TodayView from "./study/TodayView.svelte";
  import type { Collection, Item, Session, Settings, Workspace } from "./study/types";
  import type { OverflowItem } from "./ui/OverflowMenu.svelte";
  import Select from "./ui/Select.svelte";
  import { usePageMenu, usePageTabs, useWorkspaceContext } from "./workspaceContext.svelte";

  let { revision = 0 }: { revision?: number } = $props();
  const pane = useWorkspaceContext();
  function confirm(message: string) {
    return pane.active && window.confirm(message);
  }
  const TABS = [
    { id: "today", label: "Today" },
    { id: "progress", label: "Progress" },
    { id: "exams", label: "Exams" },
    { id: "notes", label: "Notes" },
  ] as const;
  type Tab = (typeof TABS)[number]["id"];
  let tab = $state<Tab>("today");
  usePageTabs(() => ({ label: "Study tools", items: TABS, current: tab, select: (id) => (tab = id as Tab) }));

  const CLASS_KEY = "kitty.study.class";
  const SNAPSHOT_KEY = "kitty-study-snapshot";
  let today = $state<ReturnType<typeof TodayView>>();
  let data = $state<Workspace | null>(null);
  let error = $state("");
  /** False from a failed load until the next good one, and while the page still shows its cached copy. */
  let online = $state(true);
  let busy = $state(false);
  let loaded = $state(false);
  let now = $state(Date.now());
  let serverOffset = $state(0);
  let historyDate = $state("");
  /** The chosen class, which filters every tab and is remembered per browser; empty for all of them. */
  let subjectId = $state("");
  let editing = $state<{ kind: Collection; item: Item } | null>(null);
  let sessionEditing = $state<{ session: Session | null } | null>(null);
  let planning = $state<Item | null>(null);
  let settingsOpen = $state(false);
  let showPast = $state(false);
  const disabled = $derived(busy || !online);
  const idle = $derived(data?.timer.status === "idle");

  const chosen = $derived(data?.subjects.find((item) => String(item.id) === subjectId));
  useFocus(() => chosen && data ? { kind: "study_subject", id: chosen.id, title: chosen.name || "Class",
    detail: `${data.tasks.filter((item) => item.subject_id === chosen.id && !item.done).length} open tasks · timer ${data.timer.status}` } : null);

  const remaining = $derived(data?.timer.status === "running" && data.timer.deadline_at
    ? Math.min(data.timer.duration_seconds, Math.max(0, (Date.parse(data.timer.deadline_at) - now - serverOffset) / 1000))
    : data?.timer.remaining_seconds || 0);
  const clock = $derived(`${String(Math.floor(Math.ceil(remaining) / 60)).padStart(2, "0")}:${String(Math.ceil(remaining) % 60).padStart(2, "0")}`);

  function accept(result: Workspace) {
    data = result;
    // The clock stands still while idle: a phase that just began must not be measured from its last tick.
    now = Date.now();
    serverOffset = Date.parse(result.server_now) - now;
    online = true;
    if (!loaded) try { subjectId = localStorage.getItem(CLASS_KEY) ?? ""; } catch { /* Every class. */ }
    if (subjectId && !result.subjects.some((item) => String(item.id) === subjectId)) subjectId = "";
    loaded = true;
    try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(result)); } catch { /* The server keeps it. */ }
  }
  let mounted = false;
  let inFlight = false;
  async function load(silent = false) {
    if (inFlight) return;
    inFlight = true;
    const date = historyDate;
    try {
      await studyTimer.followZone();
      accept(await api<Workspace>(`/study?${new URLSearchParams({ period: "week", timezone: deviceZone, ...(date ? { date } : {}) })}`));
      if (!silent) error = "";
      openFound();
    } catch (cause) {
      online = false;
      error = (cause as Error).message;
    } finally {
      inFlight = false;
      if (date !== historyDate) void load(true);
    }
  }
  let turn = Promise.resolve(true);
  /** Saves one change after another, so what is written while the last one saves is kept. */
  function change(path: string, body: unknown): Promise<boolean> {
    return (turn = turn.then(() => send(path, body)));
  }
  async function send(path: string, body: unknown): Promise<boolean> {
    busy = true;
    error = "";
    try {
      await api(path, body);
      await load(true);
      window.dispatchEvent(new CustomEvent("kitty-study-changed"));
      return true;
    } catch (cause) {
      const message = (cause as Error).message;
      await load(true);
      error = message;
      return false;
    } finally {
      busy = false;
    }
  }
  async function timerAction(action: string, start: Record<string, unknown> = {}) {
    if (!pane.active || !data || disabled) return;
    if (action === "start" || action === "resume") window.dispatchEvent(new CustomEvent("kitty-study-unlock-sound"));
    if (action === "start") tab = "today";
    if ((action === "stop" || action === "reset") && !idle && !confirm("Stop this session? A focus you have not finished is not counted.")) return;
    await change("/study/timer", {
      action, revision: data.timer.revision, request_id: crypto.randomUUID(),
      ...(action === "start" ? { subject_id: subjectId ? Number(subjectId) : null, project_id: null, target_id: null, timezone: deviceZone, ...start } : {}),
    });
  }

  export async function handleKey(event: KeyboardEvent): Promise<boolean> {
    if (!pane.active || event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.defaultPrevented || !data) return false;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input,textarea,select,[contenteditable=true],[role=dialog],[role=menu],[role=listbox]")) return false;
    const key = event.key.toLowerCase();
    let run: (() => unknown) | undefined;
    if (key === "t" && !event.shiftKey && tab === "today") run = () => today?.addTask();
    else if (key === "l" && !event.shiftKey) run = () => (sessionEditing = { session: null });
    else if (target?.closest("button, a")) return false;
    else if (key === " " || key === "p") run = () => timerAction(data?.timer.status === "running" ? "pause" : idle ? "start" : "resume");
    else if ((key === "s" || key === "r") && !idle) run = () => timerAction(key === "s" ? "stop" : "reset");
    else if (key === "b" && !idle && data.timer.phase === "short_break") run = () => timerAction("skip_break");
    if (!run) return false;
    event.preventDefault();
    await run();
    return true;
  }
  onMount(() => {
    mounted = true;
    try {
      const snapshot = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) ?? "null") as Workspace | null;
      if (snapshot?.stats?.history && snapshot.stats.timezone === deviceZone) {
        data = snapshot;
        online = false;
      }
    } catch { /* A broken copy does not replace the server's answer. */ }
    const ready = load();
    const ticking = window.setInterval(() => {
      if (data?.timer.status !== "running") return;
      now = Date.now();
      if (remaining === 0) void load(true);
    }, 250);
    const refresh = window.setInterval(() => {
      if (!busy) void load(true);
    }, 5000);
    const wake = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    const changed = () => void load(true);
    /** A map's topic asks for a session about it. */
    const focusTopic = async (event: Event) => {
      const detail = (event as CustomEvent<{ subject_id?: number; concept?: string }>).detail;
      await ready;
      if (!pane.active || !mounted || !data) return;
      if (!idle) { error = "Stop the timer first."; return; }
      await timerAction("start", { subject_id: detail.subject_id ? Number(detail.subject_id) : null, notes: detail.concept ?? "" });
    };
    window.addEventListener("kitty-study-focus", focusTopic);
    window.addEventListener("focus", changed);
    window.addEventListener("online", changed);
    window.addEventListener("kitty-study-changed", changed);
    document.addEventListener("visibilitychange", wake);
    return () => {
      mounted = false;
      window.clearInterval(ticking);
      window.clearInterval(refresh);
      window.removeEventListener("focus", changed);
      window.removeEventListener("online", changed);
      window.removeEventListener("kitty-study-changed", changed);
      window.removeEventListener("kitty-study-focus", focusTopic);
      document.removeEventListener("visibilitychange", wake);
    };
  });
  $effect(() => {
    void revision;
    if (mounted) void load(true);
  });
  $effect(() => {
    if (!loaded) return;
    try { localStorage.setItem(CLASS_KEY, subjectId); } catch { /* Kept for this visit. */ }
    // Ctrl + N files a new page under it.
    setStudyClassFilter(subjectId ? Number(subjectId) : "all");
  });

  /** A search hit left the task it found (searchHits.ts). */
  function openFound() {
    if (!pane.active) return;
    try {
      const id = sessionStorage.getItem("kitty.study.open-task");
      sessionStorage.removeItem("kitty.study.open-task");
      const task = data?.tasks.find((item) => String(item.id) === id);
      if (task) openEditor("tasks", task);
    } catch { /* Without storage Study still opens. */ }
  }
  function openEditor(kind: Collection, item?: Item, defaults: Partial<Item> = {}) {
    editing = {
      kind,
      item: item ?? {
        id: 0, revision: 0, name: "", title: "", color: "#4c9be8", subject_id: null, project_id: null,
        period: "weekly", minutes: 300, priority: "normal", due_date: "", done: false, checklist: [],
        exam_date: data?.stats.today, timezone: deviceZone, notes: "", ...defaults,
      },
    };
  }
  async function deleteItem(kind: Collection, item: Item): Promise<boolean> {
    if (!confirm(`Delete ${item.name || item.title}? ${kind === "exams" ? "Its steps go with it." : "Your logged sessions stay."}`)) return false;
    return change(`/study/${kind}`, { action: "delete", id: item.id, revision: item.revision });
  }
  async function deleteSession(session: Session): Promise<boolean> {
    if (!confirm("Delete this session? Its study time goes with it.")) return false;
    return change("/study/sessions", { action: "delete", id: session.id, revision: session.revision, request_id: crypto.randomUUID() });
  }
  const saveSettings = (next: Settings) => change("/study/settings", next);
  const createItem = (kind: Collection, fields: Record<string, unknown>) => change(`/study/${kind}`, { action: "save", ...fields });
  async function newNote() {
    try { window.location.hash = `#notes/${await createNotePage(subjectId ? Number(subjectId) : null)}`; }
    catch (cause) { error = (cause as Error).message; }
  }

  const exams = $derived((data?.exams ?? []).filter((exam) => !subjectId || String(exam.subject_id) === subjectId).sort((a, b) => a.exam_date!.localeCompare(b.exam_date!)));
  const upcoming = $derived(exams.filter((exam) => exam.exam_date! >= (data?.stats.today ?? "")));
  const past = $derived(exams.filter((exam) => !upcoming.includes(exam)).reverse());
  const classes = $derived([{ value: "", label: "All classes" }, ...(data?.subjects ?? []).map((item) => ({ value: String(item.id), label: item.name ?? "", color: item.color }))]);
  const focusMinutes = $derived(Math.round((data?.settings.focus_seconds ?? 1500) / 60));
  const lengths = $derived([...new Set([15, 20, 25, 30, 45, 50, 60, 90, 120, focusMinutes])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: `${value} min` })));

  usePageMenu(() => {
    const menu: OverflowItem[] = [
      { label: "Log study", kbd: "L", onselect: () => (sessionEditing = { session: null }) },
      { label: "Timer settings", onselect: () => (settingsOpen = true) },
    ];
    if (tab === "exams" && past.length) menu.push({ label: "Past exams", checked: showPast, onselect: () => (showPast = !showPast) });
    return data ? menu : [];
  });
</script>

<PageActions>
  {#if data?.subjects.length}
    {#if tab === "today" && idle}<Select kind="list" label="Session length" options={lengths} value={String(focusMinutes)} {disabled} onchange={(next) => data && saveSettings({ ...data.settings, focus_seconds: Number(next) * 60 })} />
    {:else}<span class="class"><Select kind="list" label="Class" options={classes} bind:value={subjectId} /></span>{/if}
  {/if}
  {#if data && tab === "exams"}<AddExam {data} {subjectId} {change} onmore={(defaults) => openEditor("exams", undefined, defaults)} />
  {:else if tab === "notes"}<button type="button" class="button primary" aria-label="New note" title="New note (Ctrl N)" onclick={newNote}><Icon name="plus" size={15} /><span class="wide">New note</span></button>{/if}
</PageActions>

<section class="study" data-fills-window aria-label="Study workspace">
  {#if error}
    <p class="strip" role="alert"><span>{online ? error : "Offline. This is the last copy."}</span>
      {#if online}<button type="button" class="icon-button" aria-label="Dismiss message" onclick={() => (error = "")}><Icon name="close" size={14} /></button>
      {:else}<button type="button" class="text-button" onclick={() => load()}>Reconnect</button>{/if}</p>
  {/if}
  <div class="page">
    {#if data}
      {#if tab === "today"}
        <TodayView bind:this={today} {data} {subjectId} exams={upcoming} {remaining} {clock} total={data.timer.duration_seconds} {disabled} {change} onaction={timerAction}
          onstart={(subject) => timerAction("start", { subject_id: subject.id })} onpick={(id) => (subjectId = id)} onedit={openEditor} ondelete={deleteItem} oncreate={createItem} />
      {:else if tab === "progress"}
        <ProgressView {data} {subjectId} date={historyDate} onnavigate={(day) => { historyDate = day; void load(); }} onedit={openEditor} onsession={(session) => (sessionEditing = { session })} />
      {:else if tab === "exams"}
        <ExamsView {data} exams={showPast ? [...upcoming, ...past] : upcoming} {disabled} {change} {confirm} fail={(message) => (error = message)} onedit={openEditor} ondelete={deleteItem} onplan={(exam) => (planning = exam)} />
      {:else}
        <StudyNotes {data} {subjectId} />
      {/if}
    {/if}
  </div>
</section>

{#if data}
  {#if editing}
    {#key editing}<ItemEditor kind={editing.kind} item={editing.item} {data} {disabled} {change} ondelete={deleteItem} onclose={() => (editing = null)} />{/key}
  {/if}
  {#if sessionEditing}
    {#key sessionEditing}<SessionEditor session={sessionEditing.session} {data} {subjectId} {disabled} {change} ondelete={deleteSession} onclose={() => (sessionEditing = null)} />{/key}
  {/if}
  {#if planning}
    {#key planning}<PlanDialog {data} exams={upcoming} exam={planning} {disabled} {change} onclose={() => (planning = null)} />{/key}
  {/if}
  {#if settingsOpen}<TimerSettings settings={data.settings} {disabled} onsave={saveSettings} onclose={() => (settingsOpen = false)} />{/if}
{/if}

<style>
  .study {
    display: flex;
    flex-direction: column;
  }
  .page {
    container: study / inline-size;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .class :global(.select-trigger) {
    max-width: min(220px, 40vw);
  }
  .strip {
    display: flex;
    align-items: center;
    flex: none;
    gap: 12px;
    min-height: 40px;
    margin: 0;
    padding: 4px 26px;
    border-bottom: 1px solid var(--hairline);
    color: var(--warning);
  }
  .strip span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  @media (max-width: 760px) {
    .strip {
      padding-inline: 14px;
    }
    /* A phone's header has room for the plus alone. */
    .wide {
      display: none;
    }
  }
</style>
