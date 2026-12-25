<script lang="ts">
  import { onMount } from "svelte";
  import { api, type TaskRecord } from "../api";
  import Select, { type SelectOption } from "../ui/Select.svelte";
  import { brain as store, type Brain, type Tier } from "./brain.svelte";

  /**
   * Settings → Rika → Model: what Rika thinks with. omp uses the omp coding agent's own sign-in; OpenRouter uses the
   * key, daily limit and models here. Switching saves at once; the fields save together, and pressing Save is the
   * owner's approval of what they cost.
   */
  let { demo }: { demo: boolean } = $props();
  type Model = { id: string; name: string; prompt_price: string; completion_price: string };
  type Status = {
    configured: boolean; model: string; models: Model[]; max_output_tokens: number; routing: string; daily_budget_usd: number; revision: number;
    /** Rika's models by the size of a request; "" means the one in `rika_tier_defaults`. */
    rika_tiers: Record<Tier, string>; rika_tier_defaults: Record<Tier, string>;
  };
  const TIERS: [Tier, string][] = [["fast", "Quick requests"], ["standard", "Everyday requests"], ["deep", "Hard requests"]];
  const PREFER = [{ value: "latency", label: "Fast start" }, { value: "throughput", label: "Fast writing" }, { value: "price", label: "Low price" }];
  const NONE: Record<Tier, string> = { fast: "", standard: "", deep: "" };
  const uid = $props.id();

  let status = $state<Status | null>(null);
  let key = $state("");
  let draft = $state({ model: "", routing: "latency", max_output_tokens: 2048, daily_budget_usd: 1, tiers: { ...NONE } });
  let ompModels = $state({ ...NONE });
  let busy = $state("");
  let error = $state("");
  const brain = $derived(store.current);
  const saved = $derived(status && { model: status.model, routing: status.routing, max_output_tokens: status.max_output_tokens, daily_budget_usd: status.daily_budget_usd, tiers: status.rika_tiers });
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const changed = $derived(brain?.provider === "omp" ? TIERS.some(([tier]) => ompModels[tier] !== brain.models[tier])
    : !!key || (!!saved && (!same({ ...draft, tiers: null }, { ...saved, tiers: null }) || TIERS.some(([tier]) => draft.tiers[tier] !== saved.tiers[tier]))));
  const price = (value: string) => `$${(Number(value) * 1_000_000).toFixed(2)}`;
  const listed = $derived<SelectOption[]>(status?.models.map((item) => ({ value: item.id, label: item.name, hint: `${price(item.prompt_price)} in, ${price(item.completion_price)} out` })) ?? []);

  /** A tier's choices: its default, the known models, and a saved one the list no longer has. */
  function choices(known: SelectOption[], fallback: string, value: string): SelectOption[] {
    const options = [{ value: "", label: "Default", hint: fallback }, ...known];
    return options.some((item) => item.value === value) ? options : [...options, { value, label: value }];
  }
  function show(next: Status) {
    status = next;
    draft = { model: next.model, routing: next.routing, max_output_tokens: next.max_output_tokens, daily_budget_usd: next.daily_budget_usd, tiers: { ...next.rika_tiers } };
    key = "";
  }
  function discard() {
    if (status) show(status);
    if (brain) ompModels = { ...brain.models };
  }
  async function run(name: string, work: () => Promise<void>) {
    if (busy) return;
    busy = name;
    error = "";
    try { await work(); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = ""; }
  }
  onMount(() => void run("load", async () => {
    const [found] = await Promise.all([store.load(true), api<Status>("/ai/status").then(show)]);
    ompModels = { ...found.models };
    // The names to choose from; without them a model can still be typed.
    if (found.provider === "omp") void store.models().catch(() => {});
  }));
  const think = (provider: string) => run("provider", async () => {
    ompModels = { ...(await store.save({ provider: provider as Brain["provider"] })).models };
    if (provider === "omp") void store.models().catch(() => {});
  });
  const save = () => run("save", async () => {
    if (brain?.provider === "omp") {
      ompModels = { ...(await store.save({ models: ompModels })).models };
      return;
    }
    if (!status) return;
    const { tiers, ...fields } = draft;
    show(await api<Status>("/ai/settings", { revision: status.revision, ...fields, rika_tiers: tiers, ...(key ? { key } : {}), confirmed: true }));
  });
  function removeKey() {
    if (!window.confirm("Remove the OpenRouter key? Rika can't answer with OpenRouter until you add one again.")) return;
    void run("remove", async () => {
      if (status) show(await api<Status>("/ai/settings", { revision: status.revision, remove_key: true, confirmed: true }));
    });
  }
  /** Reads OpenRouter's public list of models and prices; no request is billed. */
  const refreshModels = () => run("models", async () => {
    let { task } = await api<{ task: TaskRecord }>("/ai/models/refresh", { confirmed: true });
    while (task.status === "running") {
      await new Promise((resolve) => setTimeout(resolve, 600));
      task = await api<TaskRecord>(`/tasks/${task.id}`);
    }
    if (task.status === "failed") throw new Error(task.error ?? "The model list could not be loaded");
    // What is being edited stays; only the list is new.
    if (status) status = { ...status, models: (await api<Status>("/ai/status")).models };
  });
</script>

<section class="set-group" aria-label="Model">
  <div class="set-head"><h2>Model</h2></div>
  <div class="set-row">
    <span class="set-label">Thinks with</span>
    <span class="set-end"><Select label="Thinks with" kind="segments" value={brain?.provider ?? ""} disabled={!brain || !!busy}
      options={[{ value: "omp", label: "omp" }, { value: "openrouter", label: "OpenRouter" }]} onchange={(provider) => void think(provider)} /></span>
  </div>
  {#if brain?.provider === "omp" && !brain.omp_installed}<p class="set-note bad" role="alert">omp is not installed on this computer, so Rika can't answer yet.</p>{/if}
  <form onsubmit={(event) => { event.preventDefault(); void save(); }}>
    {#if brain?.provider === "omp"}
      <details class="set-more">
        <summary>More</summary>
        {#each TIERS as [tier, label] (tier)}
          <div class="set-row">
            <span class="set-label">{label}</span>
            <span class="set-end"><Select {label} kind="search" bind:value={ompModels[tier]} createLabel={(name) => `Use “${name}”`} oncreate={(name) => { if (name) ompModels[tier] = name; }}
              options={choices(store.catalog?.provider === "omp" ? store.catalog.models.map((item) => ({ value: item.id, label: item.label })) : [], brain.defaults[tier], ompModels[tier])} /></span>
          </div>
        {/each}
      </details>
    {:else if brain && status}
      <div class="set-row">
        <label class="set-label" for={`${uid}-key`}>Key</label>
        <span class="set-end">
          <input id={`${uid}-key`} type="password" autocomplete="new-password" bind:value={key} placeholder={status.configured ? "Saved, paste to replace" : "Paste your OpenRouter key"} />
          {#if status.configured}<button type="button" class="text-button" disabled={!!busy} aria-label="Remove OpenRouter key" onclick={removeKey}>Remove</button>{/if}
        </span>
      </div>
      <div class="set-row">
        <label class="set-label" for={`${uid}-limit`}>Daily limit</label>
        <span class="set-end">$<input id={`${uid}-limit`} type="number" min={0} max={100} step="0.1" required bind:value={draft.daily_budget_usd} /></span>
      </div>
      <div class="set-row">
        <span class="set-label">Main model</span>
        <span class="set-end">
          {#if listed.length}<Select label="Main model" kind="search" bind:value={draft.model} options={listed} placeholder="Choose a model" />
          {:else}<button type="button" class="button" disabled={!!busy || demo} onclick={refreshModels}>{busy === "models" ? "Loading…" : "Load the list"}</button>{/if}
        </span>
      </div>
      <p class="set-note">OpenRouter bills every request up to the daily limit, even one that fails.</p>
      <details class="set-more">
        <summary>More</summary>
        <div class="set-row">
          <span class="set-label">Prefer</span>
          <span class="set-end"><Select label="Prefer" kind="segments" bind:value={draft.routing} options={PREFER} /></span>
        </div>
        <div class="set-row">
          <label class="set-label" for={`${uid}-longest`}>Longest answer</label>
          <span class="set-end"><input id={`${uid}-longest`} type="number" min={128} max={8192} step={128} required bind:value={draft.max_output_tokens} />tokens</span>
        </div>
        {#each TIERS as [tier, label] (tier)}
          <div class="set-row">
            <span class="set-label">{label}</span>
            <span class="set-end"><Select {label} kind="search" bind:value={draft.tiers[tier]} options={choices(listed, status.rika_tier_defaults[tier], draft.tiers[tier])} /></span>
          </div>
        {/each}
        {#if listed.length}
          <div class="set-row">
            <span class="set-label">Models and prices</span>
            <span class="set-end"><button type="button" class="button" disabled={!!busy || demo} onclick={refreshModels}>{busy === "models" ? "Loading…" : "Update list"}</button></span>
          </div>
        {/if}
      </details>
    {/if}
    {#if changed}
      <div class="set-row">
        <span class="set-end">
          <button type="button" class="button" disabled={!!busy} onclick={discard}>Discard</button>
          <button type="submit" class="button primary" disabled={!!busy}>{busy === "save" ? "Saving…" : "Save"}</button>
        </span>
      </div>
    {/if}
  </form>
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>
