<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { openApi } from "../api";
  import Icon from "../Icon.svelte";
  import Loader from "../Loader.svelte";
  import PageActions from "../PageActions.svelte";
  import { useFocus } from "../rika/focus.svelte";
  import Select from "../ui/Select.svelte";
  import { usePageList, usePageMenu, usePageTabs, useWorkspaceContext } from "../workspaceContext.svelte";
  import { pdfPath } from "./api";
  import Begin from "./Begin.svelte";
  import BoardTab from "./BoardTab.svelte";
  import { Desk, type Tab } from "./desk.svelte";
  import FilesTab from "./FilesTab.svelte";
  import { wanted } from "./handoff.svelte";
  import HistoryTab from "./HistoryTab.svelte";
  import LinesTab from "./LinesTab.svelte";
  import { trouble } from "./parts";
  import ReviewTab from "./ReviewTab.svelte";
  import Stage from "./Stage.svelte";

  /**
   * The Resumes page (docs/resume-module-design.md): the resumes on the left, what the open one says in the middle, and
   * the page as it will print on the right. Every change is written at once and can be undone.
   */
  let { alone = false }: { /** In a window of its own, without Rika. */ alone?: boolean } = $props();
  const pane = useWorkspaceContext();
  const desk = new Desk();
  let root = $state<HTMLElement>();
  let naming = $state<string | null>(null);

  onMount(() => {
    void desk.begin();
    return () => desk.end();
  });
  export const hasUnsavedChanges = (): boolean => desk.busy;

  const versions = $derived(desk.start?.versions ?? []);
  const errors = $derived(desk.found.filter((one) => one.level === "error").length);
  const shared = $derived(versions.length > 1 && Boolean(desk.doc?.base));
  const TABS = $derived<{ id: Tab; label: string }[]>([
    { id: "lines", label: "Lines" }, { id: "review", label: errors ? `Review ${errors}` : "Review" },
    ...(shared ? [{ id: "board" as const, label: "All lines" }] : []), { id: "files", label: "Files" },
  ]);
  function turn(tab: Tab) {
    desk.select(null);
    desk.tab = tab;
  }
  usePageList(() => (!desk.start || versions.length ? { label: "resumes" } : null));
  usePageTabs(() => (versions.length ? { label: "Resumes", items: TABS, current: desk.tab, select: (id) => turn(id as Tab) } : null));
  usePageMenu(() => (versions.length ? [
    { label: "History", checked: desk.tab === "history", onselect: () => turn("history") },
    ...(versions.length > 1 ? [{ separator: true as const }, { label: "Delete this resume", danger: true, onselect: () => void desk.remove() }] : []),
  ] : []));
  // Rika hears which resume is open only once she may read them.
  useFocus(() => (desk.doc && desk.start?.rika ? { kind: "resume", id: desk.id, title: desk.doc.title, detail: desk.doc.about } : null));

  $effect(() => {
    if (!pane.active || !wanted.now || !desk.start) return;
    const one = wanted.now;
    wanted.now = null;
    untrack(() => {
      if (!versions.length) return;
      if ("job" in one) void desk.tailor(one.job);
      else void desk.open(one.id);
    });
  });

  async function copy(event: SubmitEvent) {
    event.preventDefault();
    if (naming?.trim() && (await desk.copy(naming.trim()))) naming = null;
  }

  function key(event: KeyboardEvent) {
    if (!pane.active || !desk.doc || event.defaultPrevented || document.querySelector("dialog[open]")) return;
    const target = event.target as HTMLElement;
    const name = event.key.toLowerCase();
    const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey;
    const act = (then: () => void) => {
      event.preventDefault();
      then();
    };
    if (ctrl && name === "s") return act(() => void desk.save());
    if (target.matches?.("input, textarea, select, [contenteditable='true']")) return;
    if (ctrl && name === "z") return act(() => void (event.shiftKey ? desk.redo() : desk.undo()));
    if (ctrl || event.altKey) return;
    if (event.key === "Escape" && desk.sel) return act(() => desk.select(null));
    const lines = [...(root?.querySelectorAll<HTMLElement>(".work .say") ?? [])];
    const at = lines.indexOf(document.activeElement as HTMLElement);
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && lines.length && (at >= 0 || target === document.body || target.contains(root!))) {
      act(() => lines[at < 0 ? 0 : Math.max(0, Math.min(lines.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))].focus());
    } else if (event.key === " " && at >= 0) {
      const box = lines[at].closest("[data-line]")?.querySelector<HTMLElement>("input[type='checkbox']");
      if (box) act(() => box.click());
    }
  }
  /** A click beside the lines finishes the open one. */
  function beside(event: MouseEvent) {
    if (desk.sel && !(event.target as HTMLElement).closest("button, input, textarea, label, a, .open, [popover]")) desk.select(null);
  }
</script>

<svelte:window onkeydown={key} />

{#if versions.length}
  <PageActions>
    <button type="button" class="icon-button" aria-label="Undo" title="Undo · Ctrl Z" disabled={!desk.undoable} onclick={() => void desk.undo()}><Icon name="undo" size={16} /></button>
    <button type="button" class="icon-button" aria-label="Redo" title="Redo · Ctrl Shift Z" disabled={!desk.redoable} onclick={() => void desk.redo()}><Icon name="redo" size={16} /></button>
    {#if desk.unsaved.length}<button type="button" class="button primary" title="Ctrl S" onclick={() => void desk.save()}>Export <span class="what">{desk.unsaved.length > 1 ? `${desk.unsaved.length} PDFs` : "PDF"}</span></button>
    {:else}<button type="button" class="button" title="Every PDF is up to date" onclick={() => void openApi(pdfPath(desk.id)).catch((error) => desk.warn(error))}>Open PDF</button>{/if}
  </PageActions>
{/if}

<div class="resumes" data-fills-window bind:this={root}>
  {#if !desk.start}
    {#if desk.broken}<p class="broken" role="alert">{desk.broken}</p>{:else}<Loader kind="view" label="Opening your resumes" />{/if}
  {:else if !versions.length}<Begin {desk} />
  {:else}
    <div class="desk" class:wide={desk.tab === "board"} class:last={desk.tab === "review"}>
      <nav class="list" aria-label="Resumes">
        {#each versions as one (one.id)}
          <button type="button" class="choice" aria-current={one.id === desk.id} title={one.about || undefined} onclick={() => void desk.open(one.id)}><span>{one.title}</span><small>{trouble(desk.standing[one.id])}</small></button>
        {/each}
        {#if naming === null}<button type="button" class="new choice" title="Starts as a copy of the open one" onclick={() => (naming = "")}><Icon name="plus" size={14} />Duplicate</button>
        {:else}
          <form onsubmit={copy}>
            <!-- svelte-ignore a11y_autofocus (opened by the person to type in it) -->
            <input type="text" autofocus aria-label="Name of the copy" placeholder="Name" bind:value={naming} onkeydown={(event) => { if (event.key === "Escape") { event.stopPropagation(); naming = null; } }} />
          </form>
        {/if}
      </nav>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (Escape does the same) -->
      <div class="work" onclick={beside}>
        <div class="pick"><Select label="Resume" kind="list" value={desk.id} options={versions.map((one) => ({ value: one.id, label: one.title, hint: trouble(desk.standing[one.id]) || undefined }))} onchange={(id) => void desk.open(id)} /></div>
        {#key `${desk.id} ${desk.tab}`}
          <div class="scroll">
            {#if desk.tab === "board"}<BoardTab {desk} />
            {:else if desk.tab === "files"}<FilesTab {desk} {alone} />
            {:else if desk.tab === "history"}<HistoryTab {desk} />
            {:else if !desk.doc}{#if desk.broken}<p class="broken" role="alert">{desk.broken}</p>{/if}
            {:else if desk.tab === "review"}<ReviewTab {desk} doc={desk.doc} {alone} />
            {:else}<LinesTab {desk} doc={desk.doc} />{/if}
          </div>
        {/key}
      </div>
      {#if desk.doc && desk.tab !== "board"}<Stage {desk} doc={desk.doc} />{/if}
    </div>
  {/if}
  {#if desk.note}
    <div class="note" class:warn={desk.note.kind === "warn"} role={desk.note.kind === "warn" ? "alert" : "status"}>
      <p>{desk.note.text}</p>
      {#if desk.note.act}<button type="button" class="button" onclick={() => { const act = desk.note?.act; desk.note = null; act?.then(); }}>{desk.note.act.said}</button>{/if}
      <button type="button" class="icon-button" aria-label="Close" onclick={() => (desk.note = null)}><Icon name="close" size={15} /></button>
    </div>
  {/if}
</div>

<style>
  .resumes {
    position: relative;
    container: resumes / size;
    font-size: calc(var(--fs-control) + 1px);
    line-height: 1.5;
  }
  /* The resumes, the lines, the page: the page takes what its height allows, never more than half. */
  .desk {
    display: grid;
    grid-template-columns: 188px minmax(0, 1fr) min(50cqw, calc((100cqh - 60px) * 0.7727 + 32px));
    height: 100cqh;
  }
  .desk.wide {
    grid-template-columns: 188px minmax(0, 1fr);
  }
  .list {
    display: grid;
    align-content: start;
    gap: 2px;
    min-height: 0;
    padding: 12px 8px;
    overflow: hidden auto;
    border-right: 1px solid var(--hairline);
  }
  .list > button {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-radius: min(10px, var(--r-card));
    background: none;
    color: var(--muted);
    font-weight: 550;
    line-height: 1.3;
    text-align: start;
  }
  .list > button:hover {
    color: var(--ink);
  }
  .list small {
    flex: none;
    color: var(--warning);
    font-size: var(--fs-label);
    font-weight: 400;
  }
  .list > .new {
    align-items: center;
    justify-content: start;
    font-weight: 400;
  }
  .list form {
    padding: 4px;
  }
  .list input {
    width: 100%;
  }
  .work {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: hidden auto;
  }
  .pick {
    display: none;
    padding: 12px 14px 0;
  }
  .broken {
    margin: 0;
    padding: 32px 24px;
    color: var(--warning);
  }
  .note {
    position: absolute;
    left: 50%;
    bottom: 18px;
    z-index: 9;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: min(640px, 100% - 24px);
    padding: 6px 6px 6px 16px;
    translate: -50% 0;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card);
    background: var(--solid-raised, var(--surface-raised));
    box-shadow: var(--overlay-shadow);
  }
  .note.warn {
    border-color: color-mix(in srgb, var(--warning) 45%, transparent);
  }
  .note p {
    margin: 0;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  /* What the parts of this page share. A part of the resume (a line, a heading, a row of skills) is tinted under the
     pointer and a soft card while it is open. Every one starts its words at the same edge. */
  .resumes :global(.part) {
    margin-inline: 10px;
    padding-inline: 14px 10px;
    border-radius: min(10px, var(--r-card));
  }
  .resumes :global(.part:hover) {
    background: color-mix(in srgb, var(--ink) 4%, transparent);
  }
  .resumes :global(.part.open) {
    margin-block: 4px;
    padding-block: 10px;
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .resumes :global(.say) {
    width: 100%;
    padding: 4px 0;
    background: none;
    color: inherit;
    text-align: start;
    overflow-wrap: anywhere;
    cursor: text;
  }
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
  .resumes :global(.grip) {
    position: absolute;
    display: grid;
    left: -12px;
    top: 3px;
    place-items: center;
    width: 14px;
    height: 24px;
    padding: 0;
    background: none;
    color: var(--subtle);
    opacity: 0;
    cursor: grab;
    touch-action: none;
  }
  .resumes :global(.grip::after) {
    content: "";
    position: absolute;
    inset: -2px -8px -2px -4px;
  }
  .resumes :global(.grip:focus-visible) {
    opacity: 1;
  }
  .resumes :global(.menu) {
    display: grid;
    min-width: 180px;
    max-width: min(420px, 80vw);
    max-height: 320px;
    overflow: auto;
  }
  .resumes :global(.menu button) {
    padding: 8px 9px;
    border-radius: var(--r-item);
    background: none;
    text-align: start;
  }
  .resumes :global(.menu b) {
    font-weight: 600;
  }
  /* The share of simulated recruiters who read a part. */
  .resumes :global(.seen) {
    padding-top: 5px;
    color: var(--muted);
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
  }
  .button:has(.what) {
    gap: 0.28em;
  }
  @media (max-width: 760px) {
    .what {
      display: none;
    }
  }
  @media (pointer: coarse) {
    .resumes :global(.grip) {
      opacity: 1;
    }
  }
  @container resumes (max-width: 1080px) {
    .desk {
      grid-template-columns: minmax(0, 1fr) min(50cqw, calc((100cqh - 60px) * 0.7727 + 32px));
    }
    .desk.wide {
      grid-template-columns: minmax(0, 1fr);
    }
    .list {
      display: none;
    }
    .pick {
      display: block;
    }
  }
  @container resumes (max-width: 700px) {
    .desk,
    .desk.wide {
      display: flex;
      flex-direction: column;
      overflow: hidden auto;
    }
    .work {
      display: contents;
    }
    .pick {
      order: -2;
    }
    .scroll {
      flex: none;
      overflow: visible;
    }
    .desk > :global(.stage) {
      flex: none;
      order: -1;
      height: calc(100cqw * 1.3 + 40px);
      border-left: 0;
      border-bottom: 1px solid var(--hairline);
    }
    /* The numbers come first where one column holds everything. */
    .desk.last > :global(.stage) {
      order: 1;
      border-bottom: 0;
      border-top: 1px solid var(--hairline);
    }
  }
</style>
