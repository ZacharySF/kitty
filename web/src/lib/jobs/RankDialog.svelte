<script lang="ts">
  import { api, type TaskRecord } from "../api";
  import { dollars, outcome, type Estimate } from "./rank";
  import { finish } from "./run";

  /** Ranks new jobs against your resumes with AI: how many, the most it may cost, Start. */
  let { demo = false, ondone }: { demo?: boolean; ondone: () => Promise<void> } = $props();
  type Setup = { model: string; cap_usd: number; first_pass: string | null; pending: { batch_id: string; sent: number }[] };
  const uid = $props.id();
  let dialog: HTMLDialogElement;
  let setup = $state<Setup | null>(null);
  let limit = $state(50);
  let cap = $state(1);
  let working = $state("");
  let done = $state("");
  let error = $state("");
  let gone = false;
  $effect(() => () => { gone = true; });

  export async function show() {
    done = error = "";
    dialog.showModal();
    try {
      setup = await api<Setup>("/triage");
      cap = Math.min(cap, setup.cap_usd);
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  async function run(path: string, body: Record<string, unknown>) {
    const { task } = await api<{ task: TaskRecord }>(path, body);
    return (await finish(task, () => gone, "It did not finish."))?.result as Record<string, unknown> | null | undefined;
  }
  async function start(words: string, work: () => Promise<Record<string, unknown> | null | undefined>) {
    if (working) return;
    working = words;
    done = error = "";
    try {
      const result = await work();
      if (gone) return;
      done = outcome(result ?? null);
      await ondone();
    } catch (cause) {
      if (!gone) error = (cause as Error).message;
    } finally {
      working = "";
    }
  }
  /** The price is read first (free), and the run stops at the limit whatever it said. */
  const rank = () => start("Ranking…", async () => {
    if (cap === 0) return run("/triage/run", { confirm: true, mode: "rules" });
    const price = await run("/triage/estimate", { track: null, limit }) as Estimate | null | undefined;
    if (!price?.estimate_id) return price as Record<string, unknown> | null | undefined;
    return run("/triage/run", { confirm: true, mode: "now", estimate_id: price.estimate_id, cap_usd: Math.min(cap, price.cap_usd) });
  });
</script>

<dialog bind:this={dialog} aria-labelledby={`${uid}-title`}>
  <form onsubmit={(event) => {
    event.preventDefault();
    void rank();
  }}>
    <h2 id={`${uid}-title`}>Rank with AI</h2>
    <p>Sends the job texts and your redacted resume to {setup ? [setup.first_pass, setup.model].filter(Boolean).join(", then ") : "the model you chose"}.</p>
    <label>How many jobs<input type="number" min="1" max="1000" required bind:value={limit} disabled={!!working} /></label>
    <label>The most it can cost<span class="money">$<input type="number" min="0" step="any" max={setup?.cap_usd} required bind:value={cap} disabled={!!working} aria-label="The most it can cost, in dollars" /></span></label>
    {#if setup?.pending.length}<button type="button" class="text-button" disabled={demo || !!working} onclick={() => start("Collecting…", () => run("/triage/run", { confirm: true, mode: "collect" }))}>Collect the {setup.pending.reduce((sum, item) => sum + item.sent, 0)} results still waiting</button>{/if}
    {#if error}<p class="error-banner" role="alert">{error}</p>{:else if done}<p role="status">{done}</p>{/if}
    <footer>
      <button type="button" class="button" onclick={() => dialog.close()}>{done ? "Done" : "Cancel"}</button>
      <button class="button primary" disabled={!!working || !setup || (demo && cap > 0)} title={demo && cap > 0 ? "The demo spends nothing" : undefined}>{working || (cap === 0 ? "Start, free rules only" : `Start, up to ${dollars(cap || 0)}`)}</button>
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(440px, calc(100vw - 24px));
  }
  form {
    display: grid;
    gap: 14px;
  }
  h2,
  p {
    margin: 0;
  }
  p {
    color: var(--muted);
    line-height: 1.5;
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  input {
    width: 92px;
  }
  .money {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
