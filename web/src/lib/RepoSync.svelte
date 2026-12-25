<script lang="ts">
  import { onMount } from "svelte";
  import OverflowMenu from "./ui/OverflowMenu.svelte";
  import {
    backupBad, backupNow, backupStatus, connectBackup, disconnectBackup, loadBackup, pauseBackup, type BackupState,
  } from "./reposync";

  /** Settings → Backup, the GitHub copy: a push-only copy of the notes in the owner's private repository. */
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

<section class="set-group" aria-label="GitHub copy">
  {#if backup && !backup.enabled}
    <div class="set-row"><span class="set-label">GitHub copy</span><span class="set-desc" role="status">{backup.reason}</span></div>
  {:else if backup?.repo}
    <div class="set-row">
      <span class="set-label">GitHub copy</span>
      <span class={["set-desc", { bad: backupBad(backup) }]} role="status">{backupStatus(backup, now)}</span>
      <span class="set-end">
        {#if !backup.paused}<button type="button" class="button" disabled={busy || backup.running} aria-label="Copy to GitHub now" onclick={() => run(backupNow)}>Copy now</button>{/if}
        <OverflowMenu label="More GitHub copy actions" items={[
          { label: backup.paused ? "Resume" : "Pause", disabled: busy, onselect: () => void run(() => pauseBackup(!backup!.paused)) },
          { label: "Disconnect", danger: true, disabled: busy, onselect: disconnect },
        ]} />
      </span>
    </div>
    <p class="set-note">Notes only, unencrypted, in <a href={`https://github.com/${backup.repo}`} target="_blank" rel="noopener noreferrer">{backup.repo}</a>.</p>
  {:else if backup}
    <form class="set-row" onsubmit={(event) => { event.preventDefault(); void run(() => connectBackup(draft)); }}>
      <label class="set-label" for="github-repo">GitHub copy</label>
      <span class="set-end">
        <input id="github-repo" aria-label="GitHub repository" autocomplete="off" spellcheck="false" placeholder="owner/private-repo" disabled={busy} bind:value={draft} />
        <button type="submit" class="button" disabled={busy || !draft.trim()}>{busy ? "Checking…" : "Connect"}</button>
      </span>
    </form>
    <p class="set-note warn">Notes go to GitHub unencrypted, so GitHub can read them.</p>
  {/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<style>
  a {
    color: inherit;
  }
</style>
