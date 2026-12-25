<script lang="ts">
  import { api } from "./api";
  import { popOutQuickNote } from "./quickNotes";
  import { ternBlockState, ternPaneLabel, ternPanes, ternTarget, type TernStatus } from "./terminal";
  import Select from "./ui/Select.svelte";

  /**
   * The panes of rika!'s own Tern session, a row each: pressing one shows it in Tern's window, Capture keeps its text
   * as a quick note, and one command line runs in the pane you choose. `tern` is the page's status (it polls); every
   * action hands the status it answers back through `onstatus`.
   */
  let { tern, onstatus }: { tern: TernStatus; onstatus: (next: TernStatus) => void } = $props();
  let busy = $state(false);
  let note = $state("");
  let failed = $state(false);
  let savedNote = $state<number | null>(null);
  let command = $state("");
  let chosen = $state<number | null>(null);
  const panes = $derived(ternPanes(tern));
  const target = $derived(ternTarget(panes, chosen));

  async function act(run: () => Promise<string>) {
    if (busy) return;
    busy = true;
    savedNote = null;
    try {
      note = await run();
      failed = false;
    } catch (cause) {
      note = (cause as Error).message;
      failed = true;
    } finally {
      busy = false;
    }
  }
  const update = (path: string, body: object, done: string) => act(async () => {
    onstatus(await api<TernStatus>(`/terminal/tern/${path}`, body));
    return done;
  });
  const addPane = () => act(async () => {
    const before = new Set(panes.map((pane) => pane.id));
    const next = await api<TernStatus>("/terminal/tern/new", {});
    onstatus(next);
    // The new pane is where the next command goes.
    chosen = ternPanes(next).find((pane) => !before.has(pane.id))?.id ?? chosen;
    return "";
  });
  async function runCommand(event: SubmitEvent) {
    event.preventDefault();
    if (!target || !command.trim()) return;
    await update("run", { block: target.id, text: command }, `Ran in ${ternPaneLabel(target)}.`);
    if (!failed) command = "";
  }
  const capture = (id: number) => act(async () => {
    const saved = await api<{ note_id: number; truncated: boolean }>("/terminal/tern/capture", { block: id });
    savedNote = saved.note_id;
    return `Saved to a quick note${saved.truncated ? ", its newest output only" : ""}.`;
  });
</script>

<section aria-label="Tern panes">
  <header>
    <h2>Panes</h2>
    <button type="button" class="button" disabled={busy} onclick={addPane}>New pane</button>
  </header>
  {#if panes.length}
    <ul class="row-list" aria-label="Panes">
      {#each panes as pane (pane.id)}
        {@const label = ternPaneLabel(pane)}
        {@const live = ternBlockState(pane)}
        <li>
          <button type="button" class="open" disabled={busy} aria-label={`Show ${label} in Tern`} title={pane.cwd}
            onclick={() => update("focus", { block: pane.id }, `Showing ${label} in Tern.`)}><i data-state={live.state}></i><span class="name">{label}</span></button>
          {#if tern.quick_notes}<button type="button" class="text-button capture" disabled={busy} aria-label={`Capture ${label} to a quick note`} onclick={() => capture(pane.id)}>Capture</button>{/if}
          <span class="state">{live.label}</span>
        </li>
      {/each}
    </ul>
    <form onsubmit={runCommand}>
      <Select label="Pane" kind="list" value={String(target?.id ?? "")} options={panes.map((pane) => ({ value: String(pane.id), label: ternPaneLabel(pane), hint: pane.exited === null ? undefined : "exited" }))}
        onchange={(value) => (chosen = Number(value))} />
      <input type="text" aria-label="Command" placeholder="Run a command" spellcheck="false" autocomplete="off" maxlength="4096" bind:value={command} />
      <button class="button" disabled={busy || !command.trim() || !target || target.exited !== null}>Run</button>
    </form>
  {:else}<p class="none">No panes yet.</p>{/if}
  {#if note}
    <p class="note" class:failed role={failed ? "alert" : "status"}>{note}
      {#if savedNote !== null}<button type="button" class="text-button" onclick={() => popOutQuickNote(savedNote!)}>Open note</button>{/if}</p>
  {/if}
</section>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 22px var(--page-x) 8px;
    border-bottom: 1px solid var(--hairline);
  }
  h2 {
    margin: 0;
  }
  .open {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 12px;
    min-width: 0;
    padding: 0;
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  /* The whole row shows the pane; Capture stands above it. */
  .open::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  i {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: min(2px, var(--r-panel));
    background: var(--subtle);
  }
  i[data-state="working"] {
    background: var(--accent);
  }
  i[data-state="exited"] {
    background: none;
    border: 1px solid var(--subtle);
  }
  .state {
    flex: none;
    min-width: 64px;
    color: var(--subtle);
    font-size: var(--fs-label);
    text-align: right;
  }
  .capture {
    position: relative;
    opacity: 0;
  }
  li:hover .capture,
  .capture:focus-visible {
    opacity: 1;
  }
  @media (hover: none) {
    .capture {
      opacity: 1;
    }
  }
  form {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px var(--page-x);
  }
  input {
    flex: 1;
    min-width: 0;
  }
  form .button {
    flex: none;
  }
  .none,
  .note {
    margin: 0;
    padding: 12px var(--page-x);
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .note .text-button {
    min-height: 0;
    margin-left: 8px;
  }
  .failed {
    color: var(--error);
  }
  form :global(.select-trigger) {
    max-width: 240px;
  }
  @media (max-width: 760px) {
    form :global(.select-trigger) {
      width: 120px;
    }
  }
</style>
