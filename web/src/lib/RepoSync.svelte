<script lang="ts">
  import { onMount } from "svelte";
  import {
    backupBad, backupNow, backupStatus, connectBackup, disconnectBackup, loadBackup, pauseBackup, type BackupState,
  } from "./reposync";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { words } from "./settings/words";

  /** Settings → Backup, the GitHub copy: a push-only copy of the notes in the owner's private repository. */
  const REPOSITORY = words({ example: "owner/private-repo", can: "a private repository on GitHub" });
  let backup = $state.raw<BackupState | null>(null);
  let lost = $state("");
  const turns = new Turns();
  let now = $state(Date.now());
  /** Bumped by every change so an older poll response never overwrites a newer state. */
  let generation = 0;

  async function refresh() {
    const started = generation;
    try {
      const next = await loadBackup();
      if (started === generation) { backup = next; now = Date.now(); }
    } catch (cause) { if (started === generation && !backup) lost = (cause as Error).message; }
  }
  onMount(() => {
    void refresh();
    const poll = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 3000);
    return () => clearInterval(poll);
  });

  const run = (action: () => Promise<BackupState>) => turns.run("copy", async () => {
    generation += 1;
    backup = await action();
    now = Date.now();
  });
</script>

<section class="set-group" aria-label="GitHub copy">
  {#if backup}
    <Row label="GitHub copy">
      {#if !backup.enabled}<span class="is" role="status">{backup.reason}</span>
      {:else if backup.repo}
        <span class={backupBad(backup) ? "bad" : "is"} role="status">{backupStatus(backup, now).replace(/^./, (first) => first.toLowerCase())}</span>, in <Act label={backup.repo} title="Notes only, unencrypted" href={`https://github.com/${backup.repo}`} />{#if !backup.paused}, <Act label="copy now" name="Copy to GitHub now" disabled={!!turns.busy || backup.running} onact={() => run(backupNow)} />{/if}, <Act label={backup.paused ? "resume" : "pause"} name={`${backup.paused ? "Resume" : "Pause"} the GitHub copy`} onact={() => run(() => pauseBackup(!backup!.paused))} />, <Act label="disconnect" name="Disconnect the GitHub copy" note="What is already on GitHub stays there." onact={() => run(disconnectBackup)} />
      {:else}<Word name="GitHub repository" value="" kind={REPOSITORY} note="Notes go to GitHub unencrypted, so GitHub can read them." adds onchange={(repo) => run(() => connectBackup(repo))} />{/if}
    </Row>
  {/if}
  {#if turns.error || lost}<p class="set-note bad" role="alert">{turns.error || lost}</p>{/if}
</section>
