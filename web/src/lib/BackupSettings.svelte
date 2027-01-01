<!-- Settings → Backup: one archive of the whole workspace, previewed and restored into a new
     folder (never this one); the GitHub copy of the notes. -->
<script lang="ts">
  import { onMount } from "svelte";
  import {
    createBackup, loadBackup, previewBackup, restoreBackup, size, stamp,
    type BackupState, type Preview, type Restored,
  } from "./backup";
  import RepoSync from "./RepoSync.svelte";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import Word from "./settings/Word.svelte";
  import { words } from "./settings/words";

  const FOLDER = words({ example: "~/rika-backups", can: "a folder" }), FILE = words({ example: "rika-backup.zip", can: "a backup file" }), INTO = words({ example: "a new, empty folder", can: "a new, empty folder" });
  let backup = $state<BackupState | null>(null);
  let folder = $state("");
  let archive = $state("");
  let into = $state("");
  let busy = $state<"" | "create" | "preview" | "restore">("");
  let seen = $state<Preview | null>(null);
  let restored = $state<Restored | null>(null);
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
    notice = `Saved ${size(made.bytes)}, without keys and sign-ins`;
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
  const counted = (of: Preview) => [...Object.entries(of.counts).map(([label, count]) => `${label.toLowerCase()} ${count}`), `files ${of.files.count} (${size(of.files.bytes)})`].join(", ");
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); notice = "Copied"; }
    catch { notice = "Could not copy; select the text instead."; }
  }
</script>

{#if backup}
  <section class="set-group" aria-label="Backup">
    <Row label="Last backup"><span class="is" data-testid="last-backup" title={backup.last?.path}>{backup.last ? `${stamp(backup.last.created_at)}, ${size(backup.last.bytes)}` : "none yet"}</span>, <Act label={busy === "create" ? "backing up" : "back up now"} name="Back up now" title="Keys and sign-ins are not in a backup" disabled={!!busy || !folder.trim()} onact={create} /></Row>
    <Row label="Folder"><Word name="Backup folder" value={folder} kind={FOLDER} onchange={(next) => (folder = next)} /></Row>
    {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  </section>
  <section class="set-group" aria-label="Restore">
    <Row label="Restore a backup">from <Word name="Backup file" value={archive} kind={FILE} onchange={(next) => (archive = next)} /> into <Word name="Restore into" value={into} kind={INTO} onchange={(next) => (into = next)} />, <Act label={busy === "preview" ? "looking" : "preview"} name="Preview" disabled={!!busy || !archive.trim() || !into.trim()} onact={preview} />{#if current}, <Act label={busy === "restore" ? "restoring" : "restore"} name="Restore" disabled={!!busy || !current.can_restore} onact={restore} />{/if}</Row>
    {#if current}
      <div role="group" aria-label="Restore preview">
        <p class="set-note">{counted(current)}</p>
        {#each current.warnings as warning (warning)}<p class="set-note">{warning}</p>{/each}
        {#each current.problems as problem (problem)}<p class="set-note bad" role="alert">{problem}</p>{/each}
      </div>
    {/if}
    {#if restored}
      <div role="status" aria-label="Restored">
        <p class="set-note">Restored to <span class="is">{restored.path}</span>. Open it with:</p>
        {#each [restored.open, restored.open_cli] as command (command)}<p class="set-note"><code class="is">{command}</code>, <Act label="copy" name={`Copy ${command}`} onact={() => copy(command)} /></p>{/each}
      </div>
    {/if}
  </section>
{/if}
{#if error}<p class="set-note bad" role="alert">{error}</p>{/if}

<RepoSync />

<style>
  code {
    overflow-wrap: anywhere;
  }
</style>
