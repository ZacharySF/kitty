<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { openApi } from "../api";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import { usePageMenu, useWorkspaceContext } from "../workspaceContext.svelte";
  import Add from "./Add.svelte";
  import { ask, pdfPath, tell } from "./api";
  import { found, wordsOf, type Words } from "./asked";
  import Begin from "./Begin.svelte";
  import { bits, inHead, isLine } from "./bits";
  import { Desk, type Against, type Panel } from "./desk.svelte";
  import Files from "./Files.svelte";
  import Format from "./Format.svelte";
  import { wanted } from "./handoff.svelte";
  import History from "./History.svelte";
  import Job from "./Job.svelte";
  import Paper from "./Paper.svelte";
  import Review from "./Review.svelte";
  import Sheets from "./Sheets.svelte";
  import type { Matched } from "./types";

  /**
   * The Resumes page (docs/resume-module-design.md): the open resume alone, white on black, as it prints. A press writes on
   * it; Escape steps back to the whole sheet and from there to every resume. Everything else is in its one menu.
   */
  let { alone = false }: { /** In a window of its own, without Rika. */ alone?: boolean } = $props();
  const pane = useWorkspaceContext();
  const desk = new Desk();
  let width = $state(0);
  let height = $state(0);
  let sheets = $state<Sheets>();
  let naming = $state<string | null>(null);
  let facts = $state(false);
  let paper = $state.raw<ReturnType<Sheets["printed"]>>(null);

  onMount(() => {
    void desk.begin();
    return () => desk.end();
  });
  export const hasUnsavedChanges = (): boolean => desk.busy;

  const versions = $derived(desk.start?.versions ?? []);
  const whole = $derived(!desk.sel && !desk.every && !desk.panel && !desk.light && !paper);
  /** What opens beside the sheet takes this much of the page; on a narrow one all of it. */
  const beside = $derived(desk.panel ? (width > 980 ? 520 : width) : 0);
  const NAMES: Record<Panel, string> = { review: "Review", add: "Add to the page", format: "Format", files: "Files", history: "History" };

  /* ---- a job ---- */

  const against = $derived.by((): Extract<Against, { kind: "job" | "posting" }> | null => {
    const made = desk.start?.copies[desk.id];
    const one = desk.against[desk.id] ?? (made && { kind: "job" as const, job: made });
    return one?.kind === "job" || one?.kind === "posting" ? one : null;
  });
  let asked = $state.raw<Words | null>(null);
  /** The words came on one after the other once; from then on they are simply lit. */
  let warm = $state(false);
  const job = $derived(against && JSON.stringify(against));
  $effect(() => {
    void job;
    asked = null;
    warm = false;
  });
  $effect(() => {
    const { id, lit, mark } = desk;
    const one = against;
    if (!lit || !one || !mark) return;
    let old = false;
    const timer = setTimeout(() => {
      const answer = one.kind === "job" ? ask<Matched>("match", { id, job: one.job.id }) : tell<Matched>("match", { id, posting: one.text });
      answer.then(({ lines }) => {
        if (!old) asked = wordsOf(lines, one.kind === "posting" ? one.without : []);
      }, (error) => { if (!old) desk.warn(error); });
    }, untrack(() => asked) ? 300 : 0);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  });
  const marks = $derived.by(() => {
    if (!desk.lit || !asked || !desk.own || desk.sel || desk.every) return null;
    const places = found(bits(desk.own.doc), asked.there);
    return warm ? new Map([...places].map(([bit, all]) => [bit, all.map(([from, to]): [number, number, number] => [from, to, 0])])) : places;
  });
  const lights = $derived([...(marks?.values() ?? [])].flat().length);
  $effect(() => {
    if (!marks || warm) return;
    const timer = setTimeout(() => (warm = true), 800 + (lights + (asked?.missing.length ?? 0)) * 90);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!pane.active || !wanted.now || !desk.start) return;
    const one = wanted.now;
    wanted.now = null;
    untrack(() => {
      if (!versions.length) return;
      desk.every = false;
      desk.panel = null;
      if ("job" in one) void desk.tailor(one.job);
      else void desk.open(one.id);
    });
  });

  /* ---- the menu ---- */

  function open(panel: Panel): void {
    desk.every = desk.light = false;
    desk.panel = desk.panel === panel ? null : panel;
  }
  /** After something from the menu, writing goes on where it was. */
  const on = (then: () => void) => () => {
    then();
    void tick().then(() => document.querySelector<HTMLElement>("[data-open]")?.focus({ preventScroll: true }));
  };
  function watch(): void {
    desk.select(null);
    desk.every = false;
    desk.panel = null;
    desk.light = true;
  }
  async function print(): Promise<void> {
    await desk.leave();
    desk.every = desk.light = false;
    desk.panel = null;
    paper = sheets?.printed() ?? null;
    if (paper) await desk.save();
  }
  const menu = $derived.by((): OverflowItem[] => {
    if (!versions.length || !desk.doc) return [];
    const { piece } = desk;
    const what = !piece ? "" : isLine(piece) ? "line" : inHead(piece) || piece.kind === "section" ? "part" : "line";
    return [
      ...(piece ? [
        { label: `Move this ${what} up`, kbd: "Alt ↑", onselect: on(() => desk.shift(-1)) },
        { label: `Move this ${what} down`, kbd: "Alt ↓", onselect: on(() => desk.shift(1)) },
        { label: `Take this ${what} off`, kbd: "Alt ⌫", onselect: on(() => desk.drop()) },
        ...(piece.line ? [{ label: facts ? "Hide what it rests on" : "What it rests on", onselect: on(() => (facts = !facts)) }] : []),
        { separator: true as const },
      ] : []),
      { label: "Undo", kbd: "Ctrl Z", icon: "undo", disabled: !desk.undoable, onselect: on(() => void desk.undo()) },
      { label: "Redo", kbd: "Ctrl Shift Z", icon: "redo", disabled: !desk.redoable, onselect: on(() => void desk.redo()) },
      { label: "Add to the page", icon: "plus", onselect: () => open("add") },
      { separator: true as const },
      ...(versions.length > 1 && !desk.every ? [{ label: "All resumes", kbd: "Esc", onselect: () => { desk.select(null); desk.panel = null; desk.every = true; } }] : []),
      ...(against ? [{ label: desk.lit ? "Put the job's words out" : "Light what the job asks for", onselect: () => { desk.select(null); desk.every = false; desk.panel = null; desk.lit = !desk.lit; } }] : []),
      { label: "Seven seconds", kbd: "Space", onselect: watch },
      { label: "Review", onselect: () => open("review") },
      { label: "Format", onselect: () => open("format") },
      { label: "Files", onselect: () => open("files") },
      { label: "History", onselect: () => open("history") },
      { separator: true as const },
      { label: "Export", kbd: "Ctrl S", onselect: () => void desk.save() },
      { label: "Print", kbd: "Ctrl P", onselect: () => void print() },
      ...(desk.standing[desk.id]?.saved ? [{ label: "Open the PDF", onselect: () => void openApi(pdfPath(desk.id)).catch((error) => desk.warn(error)) }] : []),
      { separator: true as const },
      { label: "Duplicate", onselect: () => (naming = "") },
      ...(versions.length > 1 ? [{ label: "Delete this resume", danger: true, onselect: () => void desk.remove() }] : []),
    ];
  });
  usePageMenu(() => menu);
  // Rika hears which resume is open only once she may read them.
  useFocus(() => (desk.doc && desk.start?.rika ? { kind: "resume", id: desk.id, title: desk.doc.title, detail: desk.doc.about } : null));

  /** The menu's button shows while the pointer moves, and goes again. */
  let awake = $state(false);
  let sleep: ReturnType<typeof setTimeout>;
  function wake(): void {
    awake = true;
    clearTimeout(sleep);
    sleep = setTimeout(() => (awake = false), 2200);
  }

  async function copy(event: SubmitEvent) {
    event.preventDefault();
    if (naming?.trim() && (await desk.copy(naming.trim()))) naming = null;
  }

  /* ---- keys ---- */

  const writes = (target: EventTarget | null) => target instanceof Element && target.matches("input, textarea, select, [contenteditable]");
  const busy = () => !pane.active || !desk.doc || document.querySelector("dialog[open], :popover-open") !== null;
  /** Any key puts the light out, and the paper away. */
  function first(event: KeyboardEvent) {
    if (!pane.active || (!desk.light && !paper) || ["Control", "Shift", "Alt", "Meta"].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    desk.light = false;
    paper = null;
  }
  function key(event: KeyboardEvent) {
    if (event.defaultPrevented || busy()) return;
    const name = event.key.toLowerCase();
    const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey;
    const act = (then: () => void) => {
      event.preventDefault();
      then();
    };
    if (ctrl && name === "s") return act(() => void desk.save());
    if (ctrl && name === "p") return act(() => void print());
    if (writes(event.target)) return;
    if (ctrl && name === "z") return act(() => void (event.shiftKey ? desk.redo() : desk.undo()));
    if (ctrl || event.altKey) return;
    if (event.key === "Escape") {
      return act(() => {
        if (desk.sel) desk.select(null);
        else if (desk.panel) desk.panel = null;
        else if (desk.every) desk.every = false;
        else if (desk.lit && against) desk.lit = false;
        else sheets?.stepBack();
      });
    }
    if (!whole || (event.target as HTMLElement).closest?.("button, a, [role='menu']")) return;
    if (event.key === " ") act(watch);
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") act(() => sheets?.begin(event.key === "ArrowUp"));
  }
  /** A posting pasted on the sheet is what the resume is held against. */
  function paste(event: ClipboardEvent) {
    if (busy() || !whole || writes(event.target)) return;
    const text = event.clipboardData?.getData("text/plain").trim() ?? "";
    if (text.length < 160 && text.split("\n").length < 3) return;
    event.preventDefault();
    const now = desk.against[desk.id];
    desk.holdAgainst({ kind: "posting", text, before: now?.kind === "posting" ? now.before : now });
    desk.lit = true;
  }
</script>

<svelte:window onkeydowncapture={first} onkeydown={key} onpaste={paste} />

<!-- svelte-ignore a11y_no_static_element_interactions (moving the pointer only shows the menu's button, which the keyboard reaches by itself) -->
<div class="resumes" data-fills-window bind:clientWidth={width} bind:clientHeight={height} onpointermove={wake}>
  <h1 class="sr-only">Resumes</h1>
  {#if !desk.start}
    {#if desk.broken}<p class="broken" role="alert">{desk.broken}</p>{:else}<Loader kind="view" label="Opening your resumes" />{/if}
  {:else if !versions.length}<div class="begin"><Begin {desk} /></div>
  {:else}
    {#if desk.doc || desk.every}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (any key does the same) -->
      <div class="room" style:width={`${width - (beside < width ? beside : 0)}px`} onclick={() => (desk.light = false)}>
        {#if width}<Sheets bind:this={sheets} {desk} width={width - (beside < width ? beside : 0)} {height} {marks} {facts} />{/if}
        {#if marks && asked?.missing.length && whole}<Job {desk} missing={asked.missing} before={lights} left={Math.min((sheets?.edge() ?? 0) + 48, width - 240)} top={height * 0.282} />{/if}
      </div>
    {/if}
    {#if desk.broken}<p class="broken" role="alert">{desk.broken}</p>{:else if desk.undrawn}<p class="broken" role="alert">{desk.undrawn}</p>{/if}
    {#if paper}<Paper page={paper.sheet.page} laid={paper.laid} tops={paper.tops} faces={paper.faces} spot={paper.spot} onclose={() => (paper = null)} />{/if}
    {#if desk.panel && desk.doc}
      <aside aria-label={NAMES[desk.panel]} style:width={`${beside}px`}>
        <header><h2>{NAMES[desk.panel]}</h2><button type="button" class="icon-button" aria-label="Close" title="Esc" onclick={() => (desk.panel = null)}><Icon name="close" size={16} /></button></header>
        {#key `${desk.id} ${desk.panel}`}
          {#if desk.panel === "review"}<Review {desk} doc={desk.doc} {alone} />
          {:else if desk.panel === "files"}<Files {desk} doc={desk.doc} {alone} />
          {:else if desk.panel === "history"}<History {desk} />
          {:else if desk.panel === "format"}<Format {desk} doc={desk.doc} />
          {:else}<Add {desk} doc={desk.doc} />{/if}
        {/key}
      </aside>
    {/if}
    {#if !paper}<div class="menu" class:awake={awake && !desk.light} style:right={`${beside + 12}px`}><OverflowMenu items={menu} label="What you can do" /></div>{/if}
  {/if}
  {#if naming !== null}
    <form class="note" onsubmit={copy}>
      <!-- svelte-ignore a11y_autofocus (opened by the person to type in it) -->
      <input type="text" autofocus aria-label="Name of the copy" placeholder="Name of the copy" bind:value={naming} onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); naming = null; } }} />
      <button type="submit" disabled={!naming.trim()}>Duplicate</button>
    </form>
  {:else if desk.note}
    <div class="note" role={desk.note.kind === "warn" ? "alert" : "status"}>
      <p>{desk.note.text}</p>
      {#if desk.note.act}<button type="button" onclick={() => { const act = desk.note?.act; desk.note = null; act?.then(); }}>{desk.note.act.said}</button>{/if}
      <button type="button" aria-label="Close" onclick={() => (desk.note = null)}><Icon name="close" size={14} /></button>
    </div>
  {/if}
</div>

<style>
  /* The sheet is black and its words are white in every look; what opens beside it has the look's own colours. */
  .resumes {
    position: relative;
    height: 100%;
    overflow: hidden;
    background: #000;
    font-size: calc(var(--fs-control) + 1px);
    line-height: 1.5;
  }
  .room {
    position: absolute;
    inset: 0 auto 0 0;
  }
  .begin {
    height: 100%;
    overflow: auto;
    background: var(--solid-panel);
  }
  .broken {
    position: relative;
    max-width: 640px;
    margin: 0 auto;
    padding: 32px 24px;
    color: #ffb4a8;
  }
  .menu {
    position: absolute;
    top: 12px;
    opacity: 0;
    color: #86868b;
    transition: opacity 0.25s;
  }
  .menu:is(.awake, :focus-within, :hover) {
    opacity: 1;
  }
  .menu > :global(.icon-button) {
    background: none;
    color: inherit;
  }
  .menu > :global(.icon-button:is(:hover, [aria-expanded="true"])) {
    color: #f5f5f7;
  }
  aside {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 2;
    overflow: hidden auto;
    background: var(--solid-panel);
    color: var(--ink);
  }
  aside header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 8px 20px;
    background: var(--solid-panel);
  }
  aside h2 {
    margin: 0;
    font-size: calc(var(--fs-control) + 4px);
    font-weight: 650;
  }
  .note {
    position: absolute;
    left: 50%;
    bottom: 18px;
    z-index: 9;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: min(640px, 100% - 24px);
    padding: 6px 6px 6px 16px;
    translate: -50% 0;
    border: 1px solid #2c2c2e;
    border-radius: 12px;
    background: #161617;
    color: #f5f5f7;
  }
  .note p {
    margin: 0 8px 0 0;
    overflow-wrap: anywhere;
  }
  .note button {
    display: flex;
    align-items: center;
    min-height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    background: #2c2c2e;
    color: inherit;
    white-space: nowrap;
  }
  .note button:hover {
    background: #3a3a3e;
  }
  .note button[aria-label] {
    padding: 0 8px;
    background: none;
  }
  .note input {
    width: 220px;
    border: 0;
    outline: 0;
    background: none;
    box-shadow: none;
    color: inherit;
  }

  /* What the parts beside the sheet share. */
  .resumes :global(.quiet) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 9px;
    border-radius: var(--r-item);
    background: none;
    color: var(--muted);
    font-size: var(--fs-control);
    white-space: nowrap;
  }
  .resumes :global(.quiet:is(:hover, [aria-expanded="true"], [aria-pressed="true"])) {
    color: var(--ink);
  }
</style>
