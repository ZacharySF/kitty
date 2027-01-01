<script lang="ts">
  import { onMount } from "svelte";
  import { api, type TaskRecord } from "../api";
  import Act from "../settings/Act.svelte";
  import More from "../settings/More.svelte";
  import Row from "../settings/Row.svelte";
  import { Turns } from "../settings/turns.svelte";
  import Word from "../settings/Word.svelte";
  import { amount, choices, whole, words, type Choice } from "../settings/words";
  import { brain as store, type Brain, type Tier } from "./brain.svelte";
  import { shortModelLabel } from "./models";

  /**
   * Settings → Rika → Model: what Rika thinks with. omp uses the omp coding agent's own sign-in; OpenRouter uses the
   * key, limit and models here. Each change is saved as it is made, and making it is the owner's approval of what it costs,
   * which is said while it is made.
   */
  let { demo }: { demo: boolean } = $props();
  type Model = { id: string; name: string; prompt_price: string; completion_price: string };
  type Status = {
    configured: boolean; model: string; models: Model[]; max_output_tokens: number; routing: string; daily_budget_usd: number; revision: number;
    /** Rika's models by the size of a request; "" means the one in `rika_tier_defaults`. */
    rika_tiers: Record<Tier, string>; rika_tier_defaults: Record<Tier, string>;
  };
  const TIERS: [Tier, string][] = [["fast", "Quick requests"], ["standard", "Everyday requests"], ["deep", "Hard requests"]];
  const PROVIDER = choices<Brain["provider"]>([{ value: "omp", label: "omp" }, { value: "openrouter", label: "OpenRouter" }]);
  const PREFER = choices([{ value: "latency", label: "a fast start" }, { value: "throughput", label: "fast writing" }, { value: "price", label: "a low price", also: "cheap" }]);
  const KEY = words({ secret: true, example: "sk-or-…", can: "a key from OpenRouter" });
  const LIMIT = amount(0, 100), LONGEST = whole(128, 8192, "token");
  const BILLS = "OpenRouter bills every request up to the limit.";

  let status = $state.raw<Status | null>(null);
  const turns = new Turns();
  const brain = $derived(store.current);
  const named = (id: string) => shortModelLabel(status?.models.find((model) => model.id === id)?.name ?? id.slice(id.lastIndexOf("/") + 1));
  const listed = $derived<Choice[]>(status?.models.map(({ id, name }) => ({ value: id, label: shortModelLabel(name), also: id })) ?? []);
  const MAIN = $derived(choices(listed));
  const byDefault: Choice = { value: "", label: "default" };
  const TIER = $derived(choices([byDefault, ...listed]));
  // A model omp has and its list does not can still be named.
  const OMP = $derived(choices([byDefault, ...(store.catalog?.provider === "omp" ? store.catalog.models.map(({ id, label }) => ({ value: id, label, also: id })) : [])], (typed) => typed));
  function price(id: string) {
    const model = status?.models.find((one) => one.id === id), cost = (value: string) => `$${(Number(value) * 1_000_000).toFixed(2)}`;
    return model ? `OpenRouter bills ${cost(model.prompt_price)} in, ${cost(model.completion_price)} out per million tokens.` : BILLS;
  }

  onMount(() => void turns.run("load", async () => {
    const [found, now] = await Promise.all([store.load(true), api<Status>("/ai/status")]);
    status = now;
    // The names to choose from; without them a model can still be typed.
    if (found.provider === "omp") void store.models().catch(() => {});
  }));
  const think = (provider: Brain["provider"]) => turns.run("provider", async () => {
    await store.save({ provider });
    if (provider === "omp") void store.models().catch(() => {});
  });
  const send = (fields: Record<string, unknown>) => turns.run("save", async () => {
    status = await api<Status>("/ai/settings", { revision: status!.revision, ...fields, confirmed: true });
  });
  const pick = (tier: Tier, id: string) => turns.run("save", () => store.save({ models: { ...store.current!.models, [tier]: id } }));
  /** Reads OpenRouter's public list of models and prices; no request is billed. */
  const refreshModels = () => turns.run("models", async () => {
    let { task } = await api<{ task: TaskRecord }>("/ai/models/refresh", { confirmed: true });
    while (task.status === "running") {
      await new Promise((resolve) => setTimeout(resolve, 600));
      task = await api<TaskRecord>(`/tasks/${task.id}`);
    }
    if (task.status === "failed") throw new Error(task.error ?? "The model list could not be loaded");
    status = await api<Status>("/ai/status");
  });
</script>

<section class="set-group" aria-label="Model">
  {#if brain}<Row label="Thinks with"><Word value={brain.provider} kind={PROVIDER} note={(next) => (next === "openrouter" ? BILLS : "")} onchange={think} /></Row>{/if}
  {#if brain?.provider === "omp" && !brain.omp_installed}<p class="set-note bad" role="alert">omp is not installed on this computer, so Rika can't answer yet.</p>{/if}
  {#if brain?.provider === "openrouter" && status}
    <Row label="Key">
      <Word name="OpenRouter key" value={status.configured ? "set" : ""} kind={KEY} note={BILLS} onchange={(key) => send({ key })} />{#if status.configured}, <Act label="remove" name="Remove OpenRouter key" note="Rika can't answer with OpenRouter until you add one again." onact={() => void send({ remove_key: true })} />{/if}
    </Row>
    <Row label="Limit"><Word name="Daily limit" value={status.daily_budget_usd} kind={LIMIT} note={BILLS} onchange={(next) => send({ daily_budget_usd: next })} /> a day</Row>
    <Row label="Main model">
      {#if listed.length}<Word value={status.model} kind={MAIN} note={price} onchange={(model) => send({ model })} />
      {:else}<span class="is">{status.model ? named(status.model) : "none yet"}</span>, <Act label={turns.busy === "models" ? "loading the list" : "load the list"} disabled={!!turns.busy || demo} onact={refreshModels} />{/if}
    </Row>
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>
<More>
  {#if brain?.provider === "omp"}
    <section class="set-group" aria-label="Models by request">
      {#each TIERS as [tier, label] (tier)}
        <Row {label}><Word value={brain.models[tier]} kind={OMP} onchange={(id) => pick(tier, id)} />{#if !brain.models[tier]}, <span class="is">{named(brain.defaults[tier])}</span>{/if}</Row>
      {/each}
    </section>
  {:else if brain && status}
    <section class="set-group" aria-label="Models by request">
      {#each TIERS as [tier, label] (tier)}
        <Row {label}><Word value={status.rika_tiers[tier]} kind={TIER} note={(next) => price(next || status!.rika_tier_defaults[tier])} onchange={(id) => send({ rika_tiers: { [tier]: id } })} />{#if !status.rika_tiers[tier]}, <span class="is">{named(status.rika_tier_defaults[tier])}</span>{/if}</Row>
      {/each}
      <Row label="Prefer"><Word value={status.routing} kind={PREFER} onchange={(routing) => send({ routing })} /></Row>
      <Row label="Longest answer"><Word value={status.max_output_tokens} kind={LONGEST} note={BILLS} onchange={(next) => send({ max_output_tokens: next })} /></Row>
      {#if listed.length}<Row label="Models and prices"><Act label={turns.busy === "models" ? "updating the list" : "update the list"} disabled={!!turns.busy || demo} onact={refreshModels} /></Row>{/if}
    </section>
  {/if}
</More>
