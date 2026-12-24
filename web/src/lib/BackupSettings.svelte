<!-- Settings → Backup: one archive of the whole workspace, previewed and restored into a new
     folder (never this one); the GitHub copy of the notes. -->
<script lang="ts">
  import { onMount } from "svelte";
  import RepoSync from "./RepoSync.svelte";
  import {
    createBackup, loadBackup, previewBackup, restoreBackup, size, stamp,
    type BackupState, type Preview, type Restored,
  } from "./backup";

  let backup = $state<BackupState | null>(null);
  let folder = $state("");
  let archive = $state("");
  let into = $state("");
  let busy = $state<"" | "create" | "preview" | "restore">("");
  let seen = $state<Preview | null>(null);
  let restored = $state<Restored | null>(null);
  let restoring = $state(false);
  let notice = $state("");
  let error = $state("");
  /** The preview belongs to these two fields; editing either asks for a new one. */
  let previewed = $state("");
  const key = $derived(`${archive.trim()}\n${into.trim()}`);
  const current = $derived(seen && previewed === key ? seen : null);

  onMount(async () => {
    try {
      backup = await loadBackup();
      folder = backup.folder;
      if (backup.last) archive = backup.last.path;
    } catch (cause) { error = (cause as Error).message; }
  });

  async function run(kind: typeof busy, action: () => Promise<void>) {
    if (busy) return;
    busy = kind; error = ""; notice = "";
    try { await action(); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = ""; }
  }
  const create = () => run("create", async () => {
    const made = await createBackup(folder);
    if (backup) backup = { ...backup, last: made };
    archive = made.path;
    notice = `Saved ${size(made.bytes)}`;
  });
  const preview = () => run("preview", async () => {
    restored = null;
    seen = await previewBackup(archive, into);
    previewed = key;
  });
  const restore = () => run("restore", async () => {
    restored = await restoreBackup(archive, into);
    seen = null;
  });
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); notice = "Copied"; }
    catch { notice = "Could not copy; select the text instead."; }
  }
</script>

<section class="set-group" aria-label="Backup">
  <div class="set-row">
    <span class="set-label">Last backup</span>
    <span class="set-desc" data-testid="last-backup" title={backup?.last?.path}>
      {#if backup?.last}{stamp(backup.last.created_at)}, {size(backup.last.bytes)}
      {:else if backup}None yet{/if}
    </span>
    <span class="set-end"><button type="button" class="button primary" disabled={!backup || !!busy || !folder.trim()} onclick={create}>{busy === "create" ? "Backing up…" : "Back up now"}</button></span>
  </div>
  <div class="set-row">
    <label class="set-label" for="backup-folder">Folder</label>
    <span class="set-end"><input id="backup-folder" aria-label="Backup folder" autocomplete="off" spellcheck="false" placeholder="~/rika-backups" disabled={!backup || !!busy} bind:value={folder} /></span>
  </div>
  <p class="set-note">Keys and sign-ins are not in a backup.</p>
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error && !restoring}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<section class="set-group" aria-label="Restore">
  <div class="set-row">
    <span class="set-label">Restore a backup</span>
    <span class="set-desc">Into a new folder; this workspace stays as it is</span>
    <span class="set-end"><button type="button" class="button" aria-expanded={restoring} onclick={() => { restoring = !restoring; error = ""; }}>{restoring ? "Close" : "Restore…"}</button></span>
  </div>
  {#if restoring}
    <div class="set-row">
      <label class="set-label" for="restore-file">Backup file</label>
      <span class="set-end"><input id="restore-file" autocomplete="off" spellcheck="false" placeholder="rika-backup.zip" disabled={!!busy} bind:value={archive} /></span>
    </div>
    <div class="set-row">
      <label class="set-label" for="restore-into">Restore into</label>
      <span class="set-end"><input id="restore-into" autocomplete="off" spellcheck="false" placeholder="A new, empty folder" disabled={!!busy} bind:value={into} /></span>
    </div>
    {#if current}
      <div class="result" role="group" aria-label="Restore preview">
        <dl class="counts">
          {#each Object.entries(current.counts) as [label, count] (label)}<div><dt>{label}</dt><dd>{count}</dd></div>{/each}
          <div><dt>Files</dt><dd>{current.files.count} ({size(current.files.bytes)})</dd></div>
        </dl>
        {#each current.warnings as warning (warning)}<p>{warning}</p>{/each}
        {#each current.problems as problem (problem)}<p class="bad" role="alert">{problem}</p>{/each}
      </div>
    {/if}
    {#if restored}
      <div class="result" role="status" aria-label="Restored">
        <p>Restored to <span class="where">{restored.path}</span>. Open it with:</p>
        {#each [restored.open, restored.open_cli] as command (command)}
          <span class="command"><code>{command}</code><button type="button" class="text-button" onclick={() => copy(command)}>Copy</button></span>
        {/each}
      </div>
    {:else}
      <div class="set-row">
        <span class="set-end">
          <button type="button" class={["button", { primary: !current }]} disabled={!!busy || !archive.trim() || !into.trim()} onclick={preview}>{busy === "preview" ? "Checking…" : "Preview"}</button>
          {#if current}<button type="button" class="button primary" disabled={!!busy || !current.can_restore} onclick={restore}>{busy === "restore" ? "Restoring…" : "Restore"}</button>{/if}
        </span>
      </div>
    {/if}
    {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
  {/if}
</section>

<RepoSync />

<style>
  .where {
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .result {
    display: grid;
    gap: 8px;
    margin: 0 calc(-1 * var(--br-panel-p));
    padding: 12px var(--br-panel-p);
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .result p {
    margin: 0;
  }
  .counts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 2px 24px;
    margin: 0;
  }
  .counts div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 3px 0;
  }
  .counts dd {
    margin: 0;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }
  .result .bad {
    color: var(--error);
  }
  .command {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .command code {
    color: var(--ink);
    font-size: var(--fs-label);
    overflow-wrap: anywhere;
  }
</style>
