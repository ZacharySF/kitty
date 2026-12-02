<script lang="ts">
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import OverflowMenu from "./ui/OverflowMenu.svelte";
  import {
    backupBad, backupNow, backupStatus, connectBackup, disconnectBackup, loadBackup, pauseBackup, type BackupState,
  } from "./reposync";

  let backup = $state<BackupState | null>(null);
  let error = $state("");
  let busy = $state(false);
  let draft = $state("");
  let now = $state(Date.now());
  /** Bumped by every change so an older poll response never overwrites a newer state. */
  let generation = 0;

  async function refresh() {
    const started = generation;
    try {
      const next = await loadBackup();
      if (started === generation) { backup = next; now = Date.now(); }
    } catch (cause) { if (started === generation && !backup) error = (cause as Error).message; }
  }
  onMount(() => {
    void refresh();
    const poll = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 3000);
    return () => clearInterval(poll);
  });

  async function run(action: () => Promise<BackupState>) {
    if (busy) return;
    busy = true; error = "";
    generation += 1;
    try { backup = await action(); now = Date.now(); draft = ""; }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  function disconnect() {
    if (!backup?.repo) return;
    if (!window.confirm(`Stop backing up to ${backup.repo}? What is already on GitHub stays there.`)) return;
    void run(disconnectBackup);
  }
</script>

<Panel title="GitHub backup" aria-label="GitHub backup">
  {#if backup && !backup.enabled}
    <p class="set-note" role="status">{backup.reason}</p>
  {:else if backup?.repo}
    <div class="rows">
      <div class="set-row" title="Notes only, stored on GitHub unencrypted. No restore from it yet.">
        <span class="set-label">{backup.repo}</span>
        <span class={["set-desc", { bad: backupBad(backup) }]} role="status">{backupStatus(backup, now)}</span>
        <span class="set-end">
          {#if !backup.paused}<Button size="sm" disabled={busy || backup.running} aria-label="Back up to GitHub now" onclick={() => run(backupNow)}>Sync now</Button>{/if}
          <OverflowMenu label="More GitHub backup actions" items={[
            { label: backup.paused ? "Resume" : "Pause", disabled: busy, onselect: () => void run(() => pauseBackup(!backup!.paused)) },
            { label: "Disconnect", danger: true, disabled: busy, onselect: disconnect },
          ]} />
        </span>
      </div>
    </div>
  {:else if backup}
    <p class="set-note warn">Notes go to GitHub unencrypted, so GitHub can read them.</p>
    <form class="rows" onsubmit={(event) => { event.preventDefault(); void run(() => connectBackup(draft)); }}>
      <div class="set-row">
        <label class="set-label" for="github-repo" title="It must be private; rika! checks before every push, using this computer's git sign-in.">Repository</label>
        <input id="github-repo" aria-label="GitHub repository" autocomplete="off" spellcheck="false" placeholder="owner/name" disabled={busy} bind:value={draft} />
        <span class="set-end"><Button size="sm" intent="primary" type="submit" disabled={busy || !draft.trim()}>{busy ? "Checking…" : "Connect"}</Button></span>
      </div>
    </form>
  {/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</Panel>

<style>
  .set-row { flex-wrap: wrap; }
  .set-note.warn { margin: 0; }
  input { flex: 1; min-width: 10rem; }
  .bad { color: var(--error); }
</style>
