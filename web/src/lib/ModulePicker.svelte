<script lang="ts">
  import { untrack } from "svelte";
  import type { ModuleId, ModulesState } from "./api";
  import { buildStore } from "./build.svelte";
  import Icon from "./Icon.svelte";
  import { USES, megabytes, moduleLine, moduleObtainable, packsOf, percent, preselect, sameSelection, totalLine, totals, wantedModules, withoutDownload } from "./modulePicker";
  import { moduleStore as store } from "./modulePicker.svelte";
  import "./settingsRows.css";

  /**
   * The one module picker: one row per module with what it is for, the size of a download it
   * still needs and its switch, and one bar once there is something to save or to restart for.
   * Saving downloads what the selection lacks first. `question` is the first run: plain answers
   * preselect modules and only the chosen ones show until "Show all"; `fresh` starts from every
   * module without a download instead of the saved selection.
   */
  let { question = false, fresh = false, overrides = $bindable({}), onsaved }: {
    question?: boolean;
    fresh?: boolean;
    /** The switches the user set, over the starting selection (kept by the owner across remounts). */
    overrides?: Partial<Record<ModuleId, boolean>>;
    onsaved: (state: ModulesState) => void | Promise<void>;
  } = $props();
  const uid = $props.id();

  let answers = $state<string[]>([]);
  let showAll = $state(false);
  let failure = $state("");
  const MODULE_ICONS: Record<string, string> = { applyai: "jobs", resume: "resumes", workspace: "notes", flashcards: "flashcards", math: "math", learnharness: "learnharness", terminal: "terminal", voice: "voice", brain: "brain" };
  const available = $derived(store.modules?.available ?? []);
  const configured = $derived(store.modules?.configured ?? []);
  const base = $derived(fresh ? withoutDownload(available, store.packs) : configured);
  const selection = $derived(preselect(available, store.packs, base, wantedModules(answers), overrides));
  const total = $derived(totals(available, selection, store.packs));
  const dirty = $derived(!!store.modules && !sameSelection(selection, configured));
  // A row the user switched stays in sight even once it is off.
  const rows = $derived(question && !showAll ? available.filter((item) => selection.includes(item.id) || item.id in overrides) : available);

  // The build's modules can change from anywhere (an install, a rollback, an outside editor).
  const buildModules = $derived(buildStore.build.modules.join(","));
  $effect(() => {
    void buildModules;
    untrack(() => { if (!store.busy) void store.load(); });
  });
  $effect(() => untrack(() => void store.loadPacks()));
  // A download started elsewhere (another window, before a reload) still shows its progress.
  $effect(() => {
    if (!store.downloading || store.busy) return;
    const timer = setInterval(() => void store.loadPacks(), 500);
    return () => clearInterval(timer);
  });

  function answer(id: string) {
    const use = USES.find((item) => item.id === id)!;
    answers = answers.includes(id) ? answers.filter((item) => item !== id) : [...answers, id];
    // An answer speaks for its modules again, whatever their switches said.
    overrides = Object.fromEntries(Object.entries(overrides).filter(([module]) => !use.modules.includes(module as ModuleId)));
  }
  async function save() {
    if (!store.modules || store.busy) return;
    failure = "";
    try {
      const saved = dirty || total.downloads.length ? await store.apply(selection) : store.modules;
      if (!fresh) { overrides = {}; answers = []; }
      await onsaved(saved);
    } catch (cause) {
      failure = `Could not save modules: ${(cause as Error).message}`;
    }
  }
</script>

<div class="module-picker settings-rows">
  {#if question}
    <div class="uses" role="group" aria-label="What will you use rika! for?">
      {#each USES as use (use.id)}
        <button type="button" class="pill" aria-pressed={answers.includes(use.id)} disabled={store.busy} onclick={() => answer(use.id)}>{use.label}</button>
      {/each}
    </div>
  {/if}
  {#if store.modules}
    <fieldset class="rows" disabled={store.busy}>
      <legend class="sr-only">Modules</legend>
      {#each rows as item (item.id)}
        {@const on = selection.includes(item.id)}
        {@const saved = configured.includes(item.id)}
        {@const locked = !on && !moduleObtainable(item, store.packs)}
        <div class="set-row" data-module={item.id}>
          <label class="set-label" for={`${uid}-${item.id}`}><Icon name={MODULE_ICONS[item.id] ?? "atlas"} size={17} />{item.label}</label>
          <span class="set-desc" id={`${uid}-${item.id}-about`}>{moduleLine(item)}</span>
          <span class="set-end">
            {#if !question && saved !== store.modules.enabled.includes(item.id)}<span class="warn">After restart</span>{/if}
            {#if item.packs.length && !store.packs && store.packsError}<span>Not available</span>{/if}
            {#each packsOf(item, store.packs) as pack (pack.id)}
              {#if pack.state === "downloading" && pack.progress}
                {@const done = percent(pack.progress)}
                <span class="meter" role="progressbar" aria-label={`${pack.label} download`} aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={done} aria-valuetext={`${megabytes(pack.progress.received)} of ${megabytes(pack.progress.total)}`} style:--share={done / 100}><i></i></span>
                <output>{done}%</output>
              {:else if pack.state === "available" || pack.state === "outdated"}
                <span class="size">{megabytes(pack.size)}</span>
              {:else if pack.state === "unavailable"}
                <span>Not available</span>
              {:else if pack.state === "installed" && !question && !on && !saved}
                <button type="button" class="text-button" aria-label={`Remove ${pack.label} download`} onclick={() => store.remove(pack.id)}>Remove download</button>
              {/if}
            {/each}
            <button type="button" class="set-switch" role="switch" id={`${uid}-${item.id}`} aria-checked={on} aria-label={item.label}
              aria-describedby={`${uid}-${item.id}-about`} disabled={locked}
              title={locked ? (store.packs?.index.error ?? `${item.label}'s download is not available`) : undefined}
              onclick={() => (overrides = { ...overrides, [item.id]: !on })}><i></i></button>
          </span>
        </div>
      {/each}
    </fieldset>
    {#if question && (showAll || rows.length < available.length)}
      <button type="button" class="text-button more" aria-expanded={showAll} onclick={() => (showAll = !showAll)}>{showAll ? "Show only chosen" : `Show all ${available.length} modules`}</button>
    {/if}
    {#if failure}<p class="set-note bad" role="alert">{failure}</p>{/if}
    {#if store.packsError}<p class="set-note bad" role="alert">{store.packsError}</p>
    {:else if store.packs?.index.error && available.some((item) => packsOf(item, store.packs).some((pack) => pack.state !== "built-in" && pack.state !== "installed"))}
      <p class="set-note" role="status">Downloads: {store.packs.index.error}.</p>
    {/if}
    {#if store.modules.error}<p class="set-note bad" role="alert">Saved selection unreadable ({store.modules.error}). Saving replaces it.</p>{/if}
    {#if question || dirty || total.downloads.length || store.busy || store.progress}
      <div class="set-row bar">
        <span class="total" role="status">
          {#if store.progress}Downloading {megabytes(store.progress.received)} of {megabytes(store.progress.total)}
          {:else if store.busy}Saving…
          {:else}{totalLine(total) || (question ? "" : "Applies after a restart")}{/if}
        </span>
        <span class="set-end">
          {#if question}
            <button type="button" class="button primary" disabled={store.busy} onclick={save}>Continue</button>
          {:else}
            {#if dirty}<button type="button" class="button" disabled={store.busy} onclick={() => (overrides = {})}>Discard</button>{/if}
            <button type="button" class="button primary" disabled={store.busy} onclick={save}>Save</button>
          {/if}
        </span>
      </div>
    {:else if store.modules.restart_required}
      <div class="set-row bar" role="status">
        <span>{store.restarting ? "Restarting…" : "Restart rika! to finish"}</span>
        {#if store.desktop && !store.restarting}<span class="set-end"><button type="button" class="button primary" onclick={() => store.restart()}>Restart now</button></span>{/if}
      </div>
    {/if}
  {:else if !store.error}<p class="set-note" role="status">Loading modules…</p>{/if}
  {#if store.error}<p class="set-note bad" role="alert">{store.error}</p>{/if}
</div>

<style>
  .module-picker {
    display: grid;
    min-width: 0;
  }
  .uses {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 14px;
  }
  /* An answer not chosen is still a control: a hairline outline, no fill. */
  :global(:root body) .uses .pill {
    background: transparent;
  }
  :global(:root body) .uses .pill[aria-pressed="true"] {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--solid-void, #141414);
  }
  .set-label {
    cursor: pointer;
  }
  .size,
  .total,
  output {
    font-variant-numeric: tabular-nums;
  }
  .meter {
    width: 96px;
  }
  .more {
    justify-self: start;
    margin-top: 6px;
  }
  .total {
    min-width: 0;
    color: var(--muted);
  }
</style>
