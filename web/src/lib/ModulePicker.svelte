<script lang="ts">
  import { untrack } from "svelte";
  import type { ModuleId, ModulesState } from "./api";
  import { buildStore } from "./build.svelte";
  import { USES, megabytes, moduleLine, moduleObtainable, packsOf, percent, preselect, sameSelection, totalLine, totals, wantedModules, withoutDownload } from "./modulePicker";
  import { moduleStore as store } from "./modulePicker.svelte";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { ON_OFF, onOff } from "./settings/words";
  import "./settingsRows.css";

  /**
   * The one module picker: one line per module, on or off. In Settings a change is made at once: what it lacks is
   * downloaded, then it is saved, and a restart finishes it. `question` is the first run: plain answers preselect modules,
   * only the chosen ones show until "Show all", and Continue saves them together; `fresh` starts from every module without
   * a download instead of the saved selection.
   */
  let { question = false, fresh = false, overrides = $bindable({}), onsaved }: {
    question?: boolean;
    fresh?: boolean;
    /** The switches the user set, over the starting selection (kept by the owner across remounts). */
    overrides?: Partial<Record<ModuleId, boolean>>;
    onsaved: (state: ModulesState) => void | Promise<void>;
  } = $props();
  const turns = new Turns();
  let answers = $state<string[]>([]);
  let showAll = $state(false);
  let failure = $state("");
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
  /** In Settings: this one on or off, the others as they are. */
  const turn = (id: ModuleId, on: boolean) => turns.run(id, async () => {
    try { await onsaved(await store.apply(preselect(available, store.packs, configured, [], { [id]: on }))); }
    catch (cause) { throw new Error(`Could not save modules: ${(cause as Error).message}`); }
  });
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

<div class={["module-picker settings-rows", { question }]}>
  {#if question}
    <div class="uses" role="group" aria-label="What will you use rika! for?">
      {#each USES as use (use.id)}
        <button type="button" class="pill" aria-pressed={answers.includes(use.id)} disabled={store.busy} onclick={() => answer(use.id)}>{use.label}</button>
      {/each}
    </div>
  {/if}
  {#if store.modules}
    <div class="set-group" role="group" aria-label="Modules">
      {#each rows as item (item.id)}
        {@const on = question ? selection.includes(item.id) : configured.includes(item.id)}
        {@const locked = !on && !moduleObtainable(item, store.packs)}
        <Row label={item.label} data-module={item.id}>
          <Word value={onOff(on)} kind={ON_OFF} disabled={locked || (question && store.busy)} title={locked ? (store.packs?.index.error ?? `${item.label}'s download is not available`) : moduleLine(item)}
            note={(next) => (next === "on" && !question ? `${moduleLine(item)}.` : "")}
            onchange={(next) => (question ? (overrides = { ...overrides, [item.id]: next === "on" }, true) : turn(item.id, next === "on"))} />{#if !question && on !== store.modules.enabled.includes(item.id)}, <span class="warn">after a restart</span>{/if}{#if item.packs.length && !store.packs && store.packsError}, <span class="is">not available</span>{/if}{#each packsOf(item, store.packs) as pack (pack.id)}{#if pack.state === "downloading" && pack.progress}, <span class="is" role="progressbar" aria-label={`${pack.label} download`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(pack.progress)} aria-valuetext={`${megabytes(pack.progress.received)} of ${megabytes(pack.progress.total)}`}>{percent(pack.progress)}%</span>{:else if pack.state === "available" || pack.state === "outdated"}, <span class="is">{megabytes(pack.size)}</span>{:else if pack.state === "unavailable"}, <span class="is">not available</span>{:else if pack.state === "installed" && !question && !on}, <Act label="remove download" name={`Remove ${pack.label} download`} onact={() => store.remove(pack.id)} />{/if}{/each}{#if question}<span class="line">{moduleLine(item)}</span>{/if}
        </Row>
      {/each}
      {#if question && (showAll || rows.length < available.length)}
        <Row><Act label={showAll ? "only the chosen" : `all ${available.length} modules`} name={showAll ? "Show only chosen" : `Show all ${available.length} modules`} expanded={showAll} onact={() => (showAll = !showAll)} /></Row>
      {/if}
    </div>
    {#if failure || turns.error}<p class="set-note bad" role="alert">{failure || turns.error}</p>{/if}
    {#if store.packsError}<p class="set-note bad" role="alert">{store.packsError}</p>
    {:else if store.packs?.index.error && available.some((item) => packsOf(item, store.packs).some((pack) => pack.state !== "built-in" && pack.state !== "installed"))}
      <p class="set-note" role="status">Downloads: {store.packs.index.error}.</p>
    {/if}
    {#if store.modules.error}<p class="set-note bad" role="alert">Saved selection unreadable ({store.modules.error}). Saving replaces it.</p>{/if}
    {#if question}
      <div class="go">
        <span class="total" role="status">{#if store.progress}Downloading {megabytes(store.progress.received)} of {megabytes(store.progress.total)}{:else if store.busy}Saving…{:else}{totalLine(total)}{/if}</span>
        <button type="button" class="button primary" disabled={store.busy} onclick={save}>Continue</button>
      </div>
    {:else if store.modules.restart_required && !store.busy}
      <div role="status"><Row label={store.restarting ? "Restarting…" : "Restart rika! to finish"}>{#if store.desktop && !store.restarting}<Act label="restart now" onact={() => store.restart()} />{/if}</Row></div>
    {/if}
  {/if}
  {#if store.error}<p class="set-note bad" role="alert">{store.error}</p>{/if}
</div>

<style>
  /* In the setup guide's small window. */
  .question {
    font-size: 17px;
    line-height: 32px;
    gap: 14px;
  }
  .uses {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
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
  .line {
    margin-left: 0.9em;
    font-size: var(--fs-control);
  }
  .go {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .total {
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
  }
</style>
