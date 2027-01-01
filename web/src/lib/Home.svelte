<script lang="ts" module>
  /** What is typed and not done with: it outlives a visit to another page. */
  const draft = $state({ text: "" });
</script>

<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { devicePixelRatio } from "svelte/reactivity/window";
  import { addDays, dateAt, wallParts } from "./calendar/dates";
  import { wallAt, type QuickPlan } from "./calendar/quickAdd";
  import { Records } from "./calendar/records.svelte";
  import type { CalendarEvent } from "./calendar/types";
  import { DOT } from "./dither";
  import { Finder, type Acts, type Found as FoundRow } from "./finding.svelte";
  import Answer from "./home/Answer.svelte";
  import Cat from "./home/Cat.svelte";
  import Focus from "./home/Focus.svelte";
  import Found from "./home/Found.svelte";
  import { homeFocus } from "./home/homeFocus.svelte";
  import JobNews from "./home/JobNews.svelte";
  import Letter from "./home/Letter.svelte";
  import Letters from "./home/Letters.svelte";
  import Line from "./home/Line.svelte";
  import { asks, entryIn, fits, focusIn, meanings, meaningWord, type Meaning } from "./home/meaning";
  import { addMode, MODE_NAME_MAX, modeName, removeMode, tells, type HomeMode } from "./home/modes";
  import { homeModes, saveModes, useMode } from "./home/modes.svelte";
  import ModeStrip from "./home/ModeStrip.svelte";
  import { jobNews } from "./home/news.svelte";
  import Placed from "./home/Placed.svelte";
  import Rows from "./home/Rows.svelte";
  import { laterWord, type Act, type News } from "./home/things";
  import Sky from "./home/Sky.svelte";
  import Voice from "./home/Voice.svelte";
  import { Waiting } from "./home/waiting.svelte";
  import Icon from "./Icon.svelte";
  import { activeModules } from "./modules.svelte";
  import { createQuickNote, deleteQuickNote, noteTitle } from "./quickNotes";
  import { SpaceHold } from "./rika/hold";
  import { conversationBlocks, downloadLabel, voiceEnabled, type Id, type RikaDraft } from "./rika/rika";
  import { rika } from "./rika/session.svelte";
  import { shown as showing } from "./rika/shown.svelte";
  import { standsForRika } from "./rika/standIn.svelte";
  import type { Row } from "./upNext";
  import { upNext } from "./upNext.svelte";
  import { buildStore, setTheme } from "./build.svelte";
  import { getTheme, type ThemeId } from "./themes/catalog";
  import { desktop } from "./themes/desktopLook.svelte";
  import { shownThemes } from "./themes/installed";
  import { lookNamed } from "./themes/naming";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Home: a line that waits (home/Line.svelte). What is typed anywhere on the page lands in it, and Enter does what the grey
   * word says (home/meaning.ts): into the calendar, to Rika, open what was found, or keep it as a note. Held, Space speaks to
   * Rika. She sleeps at the foot; pressed she lifts her head, and a small line over her is hers alone. What there is to do
   * today stands over the line, which is that list's next row (home/Rows.svelte); what comes after today is one grey line
   * under it. The letters Rika wrote and news about jobs stand at the edges. While the study timer runs all
   * of that is gone, and she comes out of the dark (home/Focus.svelte); the line still takes what is typed.
   */
  let { revision, acts }: { revision: number; acts: Acts } = $props();
  const pane = useWorkspaceContext();
  const SIZES = [44, 34, 28], ROW = [28], SMALL = [28, 22];
  /** One of the cat's dots, in px; how many of them she is high, awake; and how far her feet are from the foot of the page, in px. */
  const dot = $derived(DOT / (devicePixelRatio.current ?? 1));
  const CAT_HIGH = 95, FEET = 24;
  /** How long an entry and a note stand there, in ms. */
  const PLACED = 3600, KEPT = 2600;
  /** At most so many of what was found. */
  const MOST = 4;

  let home = $state<HTMLElement>();
  let line = $state<Line>();
  let small = $state<Line>();
  let found = $state<Found>();
  const modes = $derived(homeModes());
  const waiting = new Waiting(() => tells(modes.mode, activeModules.enabled));

  $effect(() => upNext.use());
  $effect(() => jobNews.use());
  // What another page saved may change what is due.
  let seen = untrack(() => revision);
  $effect(() => {
    if (revision === seen) return;
    seen = revision;
    untrack(() => void upNext.load());
  });

  // ------------------------------------------------------- the name of a look: it comes up behind her, the words go
  const looks = $derived(shownThemes(buildStore.build.ui.themes.installed, getTheme(buildStore.build.theme.base).id, desktop.look));
  /** The name as it stands there until the look is on. */
  let named = $state<{ text: string; gone: boolean } | null>(null);
  async function wear(look: string, text: string) {
    draft.text = words = "";
    const mine = (named = { text, gone: false });
    await setTheme(look as ThemeId, "rise");
    named = named === mine ? { text, gone: true } : named;
    setTimeout(() => { if (named?.gone) named = null; }, 700);
  }

  // ------------------------------------------------------- what is typed, and what it means
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const now = $derived.by(() => {
    void draft.text;
    const { date, time } = wallParts(new Date().toISOString(), zone);
    return `${date}T${time}`;
  });
  const today = $derived(now.slice(0, 10));
  const finder = new Finder(() => (asks(draft.text) ? "" : draft.text), () => acts);
  /** What was found, what fits the words first. */
  const rows = $derived.by(() => {
    const all = finder.groups.flatMap((group) => group.rows), fit = (row: FoundRow) => fits(row.label, draft.text);
    return [...all.filter(fit), ...all.filter((row) => !fit(row))].slice(0, MOST);
  });
  const focusSaid = $derived(homeFocus.minutes === null ? null : focusIn(draft.text, homeFocus.minutes, upNext.sources.calendar?.subjects ?? []));
  const all = $derived(meanings(draft.text, rows[0]?.label, now, focusSaid, lookNamed(draft.text, looks)));
  /** Another meaning was chosen, by Tab or a press on the word. */
  let chosen = $state<Meaning["does"] | null>(null);
  const meaning = $derived(all.find((one) => one.does === chosen) ?? all[0]);
  const other = () => { if (meaning) chosen = all[(all.indexOf(meaning) + 1) % all.length].does; };
  /** The words a focus began with, while they fade. */
  let begun = $state<string>();
  /** What went wrong with the last thing done here. */
  let wrong = $state("");

  /** The last thing done with the line; it stands there for a moment, and Ctrl Z takes it back. */
  type Done = { text: string; plan?: QuickPlan; undo: () => Promise<unknown> };
  let done = $state.raw<Done | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));
  function stands(next: Done, ms: number) {
    draft.text = "";
    done = next;
    clearTimeout(timer);
    timer = setTimeout(() => (done = null), ms);
  }
  async function takeBack() {
    const { undo, text } = done ?? { undo: waiting.back, text: "" };
    if (done) draft.text = text;
    else waiting.back = null;
    done = null;
    await undo?.();
    if (undo) void upNext.load();
  }

  const records = new Records(() => ({ from: today, to: addDays(today, 1), zone, search: "" }));
  let busy = false;
  /** Into the calendar: the first that is seen. */
  async function enter({ plan, event }: Extract<Meaning, { does: "add" }>) {
    if (!records.loaded) await records.load();
    return records.add(plan, event);
  }
  async function act() {
    const text = draft.text.trim(), means = meaning;
    if (!text || !means || busy || asked) return;
    wrong = "";
    if (means.does === "ask") return ask(text);
    if (means.does === "wear") return void wear(means.look, text);
    if (means.does === "open") {
      const [first] = rows;
      draft.text = "";
      first.run();
      return;
    }
    busy = true;
    try {
      if (means.does === "add") {
        const { plan, event } = means;
        // What is for today stays where it was typed; what has another day is seen going there.
        if (tells(modes.mode, activeModules.enabled).due && plan.day === today && !plan.rrule && plan.endDay <= addDays(today, 1)) {
          // The next one can be typed meanwhile.
          busy = false;
          draft.text = "";
          const put = await waiting.type(plan.title, plan.start === null ? dateAt(today).getTime() : Date.parse(wallAt(today, plan.start)), plan.start === null, async () => {
            const saved = await enter(means);
            if (!saved) return;
            waiting.back = async () => { await records.undo(saved.undo_id!); if (!draft.text) draft.text = text; };
            return event ? `event:${saved.id}:${(saved as CalendarEvent).occurrence ?? (saved as CalendarEvent).start}` : `task:${saved.id}`;
          });
          if (!put) { wrong = records.error || "It was not saved"; if (!draft.text) draft.text = text; }
          return;
        }
        const saved = await enter(means);
        if (!saved) { wrong = records.error; return; }
        stands({ text, plan: means.plan, undo: () => records.undo(saved.undo_id!) }, PLACED);
        void upNext.load();
      } else if (means.does === "focus") {
        if (!(await homeFocus.begin(means, text))) return;
        begun = text;
        draft.text = "";
        setTimeout(() => (begun = undefined), 700);
      } else {
        const note = await createQuickNote(text, "rose");
        stands({ text, undo: () => deleteQuickNote(note).catch((cause: Error) => { wrong = cause.message; }) }, KEPT);
      }
    } catch (cause) { wrong = (cause as Error).message; }
    finally { busy = false; }
  }

  // ------------------------------------------------------------------ Rika
  /** She is up, and her small line takes what is typed. */
  let awake = $state(false);
  let words = $state("");
  /** What was asked here last, and the request before it: what came after that is the answer. It stands until one goes on. */
  let asked = $state.raw<{ text: string; after: Id | null } | null>(null);
  const request = $derived(rika.entries.filter((entry) => entry.kind === "message" && entry.role === "user").at(-1));
  const last = () => request?.id ?? null;
  const blocks = $derived.by(() => {
    // What she shows is not said here too (rika/shown.svelte.ts).
    if (!asked || !request || request.id === asked.after || rika.entries.some((entry) => entry.kind === "message" && entry.reply_to === request.id && rika.showed(entry.id))) return [];
    return conversationBlocks(rika.entries.slice(rika.entries.indexOf(request) + 1), new Date());
  });
  async function ask(text: string) {
    rika.error = "";
    asked = { text, after: last() };
    if (await rika.send(text)) return;
    asked = null;
    wrong = rika.error;
  }
  // It comes up: Escape leads back to the line as it was before the question.
  $effect(() => { if (showing.now) untrack(() => { if (asked) { asked = null; draft.text = words = ""; } }); });
  const waits = $derived(waiting.letters.length + waiting.asks.length > 0);
  async function wake(on: boolean) {
    awake = on;
    words = wrong = "";
    asked = done = null;
    await tick();
    focus();
  }
  export function askRika() { void wake(!awake); }
  standsForRika({ active: () => pane.active, focus: askRika, conversation: () => !!asked || speaking, tells: true });

  // Whatever is typed next goes on from what stands there.
  $effect(() => {
    const text = awake ? words : draft.text;
    untrack(() => {
      chosen = null;
      if (asked && text !== asked.text) asked = null;
      if (text) { done = named = null; wrong = ""; begun = undefined; }
    });
  });
  // A question that was answered is done with; anything else that is typed waits for the next visit.
  onDestroy(() => { if (asked && !awake) draft.text = ""; });

  // ----------------------------------------------------------------- his voice
  /** What is heard was begun here. */
  let mine = $state(false);
  const speaking = $derived(mine && rika.voice.mode === "command");
  /** What is heard so far is the name of a look: it stands in the line already. */
  const names = $derived(speaking && !!lookNamed(rika.voice.partial, looks, true));
  const heard = $derived(mine && !names && ["loading", "listening"].includes(rika.voice.phase));
  /** The dots are on their way or in their line. */
  let gathers = $state(false);
  $effect(() => { if (heard) gathers = true; });
  const hold = new SpaceHold({
    // Nothing begins with a space.
    type: () => {},
    start: () => {
      wrong = "";
      if (!voiceEnabled(activeModules)) { wrong = "Speaking needs the Voice module. Turn it on in Settings, then restart rika!."; return; }
      asked = done = named = null;
      draft.text = words = "";
      mine = true;
      void rika.listen("command", "", (text) => {
        const look = lookNamed(text, looks, true);
        if (look) void wear(look, text.trim());
        return !!look;
      });
    },
    latch: () => rika.latch(),
    stop: () => rika.finish(),
  });
  $effect(() => {
    if (rika.listening) { if (rika.voice.mode === "dump") hold.adopt(); return; }
    hold.reset();
    // Nothing was heard, or there is no microphone.
    untrack(() => { if (mine && !asked) wrong = rika.error; mine = false; });
  });
  onDestroy(() => hold.reset());
  // What was said stands in the line, and she has it already.
  $effect(() => rika.subscribe((event) => {
    if (event.type !== "voice.final" || !speaking) return;
    const text = (event as { type: string; text: string }).text.trim();
    if (!text || lookNamed(text, looks, true)) return;
    if (awake) words = text;
    else draft.text = text;
    asked = { text, after: last() };
  }));
  const said = $derived(speaking && (names || rika.voice.phase === "finishing") ? rika.voice.partial : undefined);
  const notice = $derived(mine && rika.model ? `Getting the voice model ready, ${downloadLabel(rika.model.received, rika.model.total)}` : wrong);

  // ------------------------------------------------------------------- keys
  const focus = () => (awake ? small : line)?.focus();
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    const text = awake ? words : draft.text, plain = !event.ctrlKey && !event.metaKey && !event.altKey, chord = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey ? event.key.toLowerCase() : "";
    if (event.key === " " && plain && !event.shiftKey && (!text || asked || hold.state !== "idle")) {
      event.preventDefault();
      hold.down(event.repeat);
      return;
    }
    hold.typing();
    if (rika.listening && mine) {
      if (event.key === "Escape") { hold.reset(); rika.cancel(); }
      if (plain && (event.key.length === 1 || ["Escape", "Enter", "Backspace"].includes(event.key))) event.preventDefault();
      return;
    }
    if (chord === "z" && homeFocus.held && !text) {
      event.preventDefault();
      void homeFocus.back().then((words) => { if (words) draft.text = words; });
      return;
    }
    if (chord === "z" && (done || (waiting.back && !text))) {
      event.preventDefault();
      void takeBack();
      return;
    }
    // Something new takes the place of what was answered.
    if (asked && ((plain && event.key.length === 1) || chord === "v")) (awake ? small : line)?.replace();
    if (event.key === "Escape" && !awake && !text && laterOpen) {
      event.preventDefault();
      laterOpen = false;
    } else if (event.key === "Escape" && (awake || text || done || wrong)) {
      event.preventDefault();
      if (awake) return void wake(false);
      done = null;
      wrong = "";
      line?.clear();
    } else if (event.key === "Escape" && homeFocus.shown) {
      event.preventDefault();
      void homeFocus.end();
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!awake) void act();
      else if (words.trim() && !asked) void ask(words.trim());
    } else if (!awake && event.key === "Tab" && plain && !event.shiftKey && all.length && !asked) {
      event.preventDefault();
      other();
    } else if (!awake && event.key === "ArrowDown" && plain && shown.length && !text.includes("\n")) {
      event.preventDefault();
      found?.focus();
    } else if (!awake && !text && plain && !homeFocus.shown && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      if (event.key === "ArrowUp") list?.focus("last");
      else if (after.length) void showLater(true);
    }
  }
  /** A letter typed with the keyboard elsewhere on the page goes into the line; the window's own keys stay the window's. */
  function typed(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (!pane.active || event.defaultPrevented) return;
    // What had the keyboard is gone (a letter that was sent).
    if (rests(target) && !document.querySelector("dialog[open]")) {
      focus();
      key(event);
      return;
    }
    if (event.key === "Escape" && lettersOpen) {
      event.preventDefault();
      lettersOpen = false;
      focus();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z" && waiting.back && home?.contains(target) && !target.matches("input, textarea")) {
      event.preventDefault();
      void takeBack();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || [" ", "/", "[", "?"].includes(event.key)) return;
    if (home?.contains(target) && !target.matches("input, textarea")) focus();
  }
  /** The page itself has the keyboard: the line takes it. */
  const rests = (target: EventTarget | null) => target === document.body || (target instanceof Element && target.matches("main, .view") && target.contains(home!));
  $effect(() => { if (pane.active) void tick().then(() => { if (rests(document.activeElement)) focus(); }); });
  const shown = $derived(meaning?.does === "ask" || asked || done ? [] : rows);

  // -------------------------------------------------------------- what waits
  let lettersOpen = $state(false);
  let reading = $state.raw<RikaDraft | null>(null);
  /** Nothing is typed and nothing answered: the page is his list's and what stands at the edges. */
  const free = $derived(!(awake ? words : draft.text) && !done && !asked && !gathers && !named && !homeFocus.shown);
  const quiet = $derived(waiting.ready && free);
  $effect(() => { if (!quiet) lettersOpen = false; });
  function openNews({ key, job }: News) {
    if (job === null) acts.view("pipeline");
    else acts.job(job);
    jobNews.open(key);
  }
  function shut(send: boolean) {
    if (send && reading) void waiting.send([reading]);
    reading = null;
    focus();
  }
  const dayOf = (at: number) => { const day = new Date(at); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`; };

  // --------------------------------------------------------- what is to be done today, and later
  let list = $state<Rows>();
  let afterwards = $state<Rows>();
  const before = $derived(waiting.today), after = $derived(waiting.later);
  /** The list is known; until then the line does not stand where it would have to leave. */
  const known = $derived(upNext.loaded || !!upNext.error || !!draft.text);
  let high = $state(0), across = $state(0);
  /** One row, the line for what does not fit, and the one for later; the modes' room, and the cat's air. In px. */
  const ROW_HIGH = 44, MORE = 36, LATER = 40, HEAD = 72, AIR = 20, MOST_ROWS = 8;
  /** Where the middle of it all is, and how far down it may go. */
  const middle = $derived(high * (across <= 760 ? 0.38 : 0.4386)), foot = $derived(high - FEET - CAT_HIGH * dot - AIR);
  const fit = $derived(Math.max(3, Math.min(MOST_ROWS, Math.floor((2 * Math.min(middle - HEAD, foot - middle) - ROW_HIGH - LATER) / ROW_HIGH))));
  let unfolded = $state(false);
  const shownRows = $derived(unfolded || before.length <= fit ? before : before.slice(0, fit));
  /** So many rows were there when he came: the list stays where it stands while rows come and go. */
  let stood = $state<number | null>(null);
  $effect(() => { void modes.mode.id; stood = null; unfolded = laterOpen = false; });
  $effect(() => { if (known && upNext.loaded && (stood === null || !before.length)) stood = Math.min(before.length, fit); });
  const top = $derived.by(() => {
    const rows = Math.min(before.length, fit), from = stood ?? rows;
    const at = from ? middle - ((from + 1) * ROW_HIGH) / 2 : middle;
    return Math.max(HEAD, Math.min(at, foot - (rows + 1) * ROW_HIGH - LATER - (before.length > fit ? MORE : 0)));
  });
  let laterOpen = $state(false);
  $effect(() => { if (!after.length || homeFocus.shown) laterOpen = false; });
  async function showLater(walk: boolean) {
    laterOpen = walk || !laterOpen;
    if (!walk) return focus();
    await tick();
    afterwards?.focus("first");
  }
  function does(act: Act, row: Row) {
    if (act === "done") void waiting.tick(row);
    else if (act === "focus") {
      void homeFocus.begin({ minutes: homeFocus.minutes!, typed: false, subject: null }, "", row.title);
      focus();
    } else if (act === "delete") void waiting.does(upNext.remove(row));
    else if (act === "open") {
      if (row.reminder?.job_id) acts.job(row.reminder.job_id);
      else if (row.reminder) acts.view(row.view);
      else location.hash = `#calendar/${dayOf(row.at)}`;
    } else void waiting.does(upNext.put(row, act === "today" ? 0 : 1));
  }
  const reads = (text: string) => { const said = entryIn(text, now); return said ? meaningWord(said, now) : ""; };
  function write(row: Row, text: string) {
    const said = entryIn(text, now), plan = said?.plan;
    void waiting.does(upNext.write(row, plan ? { title: plan.title, due: plan.start === null ? plan.day : new Date(wallAt(plan.day, plan.start)).toISOString() } : { title: text }));
  }

  // ----------------------------------------------------------------- modes
  /** The strip of modes: to switch, or to add one. */
  let strip = $state<"switch" | "add" | null>(null);
  export function showModes() { strip = "switch"; }
  /** The mode whose name is being written. */
  let naming = $state<string | null>(null);
  const select = (node: HTMLInputElement) => { node.focus(); node.select(); };
  function name(event: Event & { currentTarget: HTMLInputElement }) {
    const label = modeName(event.currentTarget.value), id = naming;
    naming = null;
    if (label) void saveModes(modes.list.map((mode) => (mode.id === id ? { ...mode, name: label } : mode)));
  }
  function add(from: HomeMode) {
    strip = null;
    const next = addMode(modes.list, from);
    if (next === modes.list) return;
    const { id } = next[next.length - 1];
    void saveModes(next, id);
    if (!from.id) naming = id;
  }
  function drop(gone: HomeMode) {
    const next = removeMode(modes.list, gone.id);
    void saveModes(next, gone.id === modes.mode.id ? next[0].id : modes.mode.id);
  }
</script>

<svelte:window onkeydown={typed} onkeyup={(event) => { if (event.key === " " && hold.state !== "idle") { if (hold.state === "pressed" && homeFocus.shown) void homeFocus.pause(); hold.up(); } }} onfocusin={(event) => { if (pane.active && rests(event.target)) focus(); }} />

<div class="home" bind:this={home} bind:clientHeight={high} bind:clientWidth={across} data-fills-window data-writes style:--dot={`${dot}px`} style:--top={`${top}px`}>
  <h1 class="sr-only">Home</h1>
  <header>
    <nav aria-label="Modes">
      {#each modes.list as item (item.id)}
        {#if item.id === naming}
          <input use:select value={item.name} maxlength={MODE_NAME_MAX} aria-label="This mode's name" onblur={name}
            onkeydown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); else if (event.key === "Escape") naming = null; else return; event.preventDefault(); }} />
        {:else}
          <!-- The one you are in is this page's name. -->
          <button type="button" class="mode choice" aria-current={item.id === modes.mode.id ? "true" : undefined} data-calls-sidebar={item.id === modes.mode.id || undefined}
            onclick={(event) => (item.id === modes.mode.id ? pane.callSidebar(!event.detail) : void useMode(item.id, event.currentTarget))}>{item.name}</button>
        {/if}
      {/each}
      <button type="button" class="icon-button" aria-label="More modes" title="Modes · Ctrl Shift M" onclick={() => (strip = "add")}><Icon name="plus" size={16} /></button>
    </nav>
  </header>

  <div class="room">
    <Sky foot={FEET} />
    {#if homeFocus.shown}<Focus seen={pane.active} aside={awake || gathers || !!(draft.text || asked || done || notice)} />{/if}
    <div class="stand" class:away={awake || !known} inert={awake}>
      {#if before.length}
        <div class="today" class:dim={!free} data-on-art>
          <div class:scrolls={unfolded} style:max-height={unfolded ? `${fit * ROW_HIGH + MORE}px` : undefined}>
            <Rows bind:this={list} rows={shownRows} label="Today" now={upNext.now} {reads} timed={homeFocus.minutes !== null} onact={does} onwrite={write} onleave={focus} />
          </div>
          {#if before.length > shownRows.length}<button type="button" class="more" onclick={() => { unfolded = true; focus(); }}>{before.length - shownRows.length} more</button>{/if}
        </div>
      {/if}
      <Line bind:this={line} bind:text={draft.text} label="Find, write down, plan or ask" steps={before.length ? ROW : SIZES} row={!!before.length} shown={named?.text ?? done?.text ?? begun ?? (awake ? undefined : said)} away={awake || !!done || gathers || named?.gone || (homeFocus.shown && !draft.text && !said)}
        word={meaning && !asked ? meaningWord(meaning, now) : ""} onword={() => { other(); focus(); }} onkeydown={key} />
      {#if free && after.length}
        <div class="after" data-on-art>
          <button type="button" class="more" aria-expanded={laterOpen} onclick={() => void showLater(false)}>{laterWord(after.map((one) => one.row), upNext.now)}</button>
          {#if laterOpen}<Rows bind:this={afterwards} rows={after} label="Later" later now={upNext.now} {reads} onact={does} onwrite={write} onleave={(by) => { if (by > 0) return; if (!by) laterOpen = false; focus(); }} />{/if}
        </div>
      {/if}
      <div class="below">
        {#if done?.plan}<Placed plan={done.plan} onopen={() => { location.hash = `#calendar/${done!.plan!.day}`; }} />
        {:else if done}<p class="kept" role="status" data-on-art><span>{noteTitle(done.text)}</span> Note <span>now</span></p>
        {:else if !awake && blocks.length}<Answer {blocks} onopen={() => acts.view("rika")} />
        {:else if shown.length}<Found bind:this={found} rows={shown} {today} onleave={focus} onpick={(row) => { draft.text = ""; row.run(); }} />{/if}
        {#if (notice || upNext.error) && !awake}<p class="notice" role="alert" data-on-art>{notice || upNext.error}</p>{/if}
      </div>
    </div>

    {#if awake}
      <div class="talk">
        {#if blocks.length}<Answer {blocks} middle onopen={() => acts.view("rika")} />{/if}
        {#if notice}<p class="notice" role="alert" data-on-art>{notice}</p>{/if}
        <Line bind:this={small} bind:text={words} label="Ask Rika" steps={SMALL} shown={named?.text ?? said} middle quiet={!!asked} away={gathers || named?.gone} onkeydown={key} />
      </div>
    {/if}
    <button type="button" class="cat" aria-label="Rika" aria-pressed={awake} title={awake ? "Esc" : "Ctrl R"} onclick={askRika}><Cat awake={awake || waits || heard || rika.streaming} seen={pane.active && !homeFocus.shown} /></button>

    <div class="edges" class:away={!quiet} inert={!quiet} aria-hidden={!quiet || undefined}>
      {#if waiting.ready}
        <div class="left"><JobNews {waiting} onopen={openNews} /></div>
        <div class="beside"><Letters bind:open={lettersOpen} {waiting} onread={(letter) => (reading = letter)} onask={() => acts.view("rika")} /></div>
      {/if}
    </div>
  </div>
  {#if reading}<Letter letter={reading} onsend={() => shut(true)} onclose={() => shut(false)} />{/if}
  {#if gathers}<Voice held={heard} foot={awake ? FEET + CAT_HIGH * dot + 40 : null} ongone={() => (gathers = false)} />{/if}
</div>
{#if strip}<ModeStrip adding={strip === "add"} onuse={(id) => { strip = null; void useMode(id); }} onadd={add} onname={(id) => { strip = null; naming = id; }} onremove={drop} onclose={() => (strip = null)} />{/if}

<style>
  .home {
    position: relative;
    container-type: size;
    overflow: hidden auto;
  }
  /* Where the stars are (Sky.svelte) the ground is plain, and none of them stands beside a word, where it would read as a full
     stop. Black's own dust is for the pages behind glass. */
  :global(:root[data-scheme="dark"]:is([data-theme="kitty"], :not([data-theme-motif]))) .home {
    background: var(--solid-void);
    & :global([data-on-art]) {
      position: relative;
      isolation: isolate;
    }
    & :global([data-on-art])::before,
    & header::before {
      position: absolute;
      inset: -12px;
      z-index: -1;
      background: var(--solid-void);
      box-shadow: 0 0 4px 3px var(--solid-void);
      content: "";
      pointer-events: none;
    }
    /* Row under row: the ground of one is not over the words of the next. */
    & .stand :global([data-on-art])::before {
      inset: 0 -12px;
    }
  }
  header {
    position: absolute;
    top: 16px;
    left: 24px;
    z-index: 3;
    max-width: calc(100% - 48px);
  }
  nav {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .mode {
    height: 32px;
    padding: 0 11px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
    white-space: nowrap;
  }
  .mode:is(:hover, [aria-current="true"]) {
    color: var(--ink);
  }
  :global(:root body) nav input {
    width: 112px;
    height: 32px;
    padding: 0 11px;
    border: 0;
    background: var(--chosen);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  /* The cat lies at the foot of the window, or under what is longer than it. */
  .room {
    position: relative;
    min-height: 100cqh;
    padding: var(--top) 36px calc(64px + 95 * var(--dot));
  }
  .stand {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: start;
    /* A third of the window, whatever stands in it. */
    margin-left: calc(100cqw / 3 - 38px);
    transition: opacity 300ms ease;
  }
  .stand > :global(.line) {
    justify-self: stretch;
  }
  .today {
    max-width: 100%;
    transition: opacity 300ms ease;
  }
  .dim {
    opacity: 0.35;
  }
  .scrolls {
    overflow: hidden auto;
  }
  .more {
    display: block;
    height: 36px;
    padding: 0;
    background: none;
    color: var(--muted);
    font: 400 17px / 36px var(--font-ui);
  }
  .more:hover {
    color: var(--ink);
  }
  .after {
    max-width: 100%;
    margin-top: 4px;
  }
  .edges {
    transition: opacity 300ms ease;
  }
  .away {
    opacity: 0;
  }
  .below {
    margin: 24px 0 0 2px;
  }
  p {
    margin: 0;
    color: var(--ink);
    font: 400 20px / 28px var(--font-ui);
  }
  .kept {
    display: flex;
    gap: 14px;
    align-items: baseline;
    padding: 5px 0;
    animation: come 700ms ease;
  }
  .kept span {
    overflow: hidden;
    color: var(--muted);
    font-size: 17px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .notice {
    padding: 5px 0;
    color: var(--muted);
    font-size: 17px;
    line-height: 24px;
  }
  /* Hers grows upwards from over her head. */
  .talk {
    position: absolute;
    right: 64px;
    bottom: calc(44px + 95 * var(--dot));
    left: 64px;
    display: grid;
    gap: 8px;
    animation: come 500ms ease;
  }
  .talk > :global(.answer),
  .talk .notice {
    justify-self: center;
    max-height: calc(100cqh - 176px - 95 * var(--dot));
    overflow-y: auto;
    /* So much is clear of stars around it. */
    margin: -14px;
    padding: 14px;
  }
  /* As large as she is awake; the sheet she is drawn from has some room around her (catSheet.ts). Her feet are 24 px (FEET) over
     the foot of the page. */
  .cat {
    position: absolute;
    bottom: calc(24px - 2 * var(--dot));
    left: calc(50% - 74.5 * var(--dot));
    width: calc(150 * var(--dot));
    height: calc(95 * var(--dot));
    padding: 0;
    background: none;
  }
  .cat > :global(canvas) {
    position: absolute;
    top: calc(-14 * var(--dot));
    left: calc(-6 * var(--dot));
  }

  /* At the edges, each kind in its own corner: small, and out of the way of the line. */
  .edges > div {
    position: absolute;
  }
  .left {
    bottom: 32px;
    left: 32px;
    max-width: calc(50% - 74.5 * var(--dot) - 60px);
  }
  .beside {
    bottom: 32px;
    left: calc(50% + 74.5 * var(--dot) + 52px);
    max-width: calc(50% - 74.5 * var(--dot) - 88px);
  }
  .edges :global(ul) {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .edges :global(.thing-row) {
    display: flex;
    align-items: center;
    max-width: 100%;
    height: 30px;
    transition: opacity 900ms ease;
  }
  .edges :global(.thing-row.covered) {
    opacity: 0;
  }
  /* Nobody sees it go: it is gone when they come back. */
  .away :global(.thing-row) {
    transition: none;
  }
  .edges :global(button:not(.button)) {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
    max-width: 100%;
    padding: 0;
    background: none;
    color: var(--ink);
    font: 400 15px / 20px var(--font-ui);
    text-align: left;
    white-space: nowrap;
  }
  .edges :global(b) {
    overflow: hidden;
    font-weight: 400;
    text-overflow: ellipsis;
  }
  .edges :global(small) {
    overflow: hidden;
    color: var(--muted);
    font-size: 13px;
    text-overflow: ellipsis;
    transition: color 200ms;
  }
  .edges :global(button:hover small) {
    color: var(--ink);
  }
  @keyframes come {
    from { opacity: 0; }
  }
  /* No corners on a phone: they stand over the cat. */
  @media (max-width: 760px) {
    .room {
      padding: var(--top) 20px calc(130px + 95 * var(--dot));
    }
    .stand {
      margin-left: 0;
    }
    .talk {
      right: 20px;
      left: 20px;
    }
    .edges :is(.left, .beside) {
      left: 20px;
      max-width: calc(100% - 40px);
    }
    .edges .left {
      bottom: calc(84px + 95 * var(--dot));
    }
    .edges .beside {
      bottom: calc(44px + 95 * var(--dot));
    }
  }
</style>
