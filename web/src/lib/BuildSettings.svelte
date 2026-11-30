<script lang="ts">
  /**
   * Settings → Build (Q8): the build's name, export, import from a file or an https
   * link with a diff before installing, rollback, and the build editor.
   */
  import { Badge, Button, Panel } from "@nunera/bracket";
  import { api, ApiError, downloadApi, type Problem, type TaskRecord } from "./api";
  import { buildStore, reloadBuild, setPreferences } from "./build.svelte";
  import { describeValue, type HistoryEntry } from "./buildCore";
  import OverflowMenu from "./ui/OverflowMenu.svelte";

  type Change = { path: string; before: unknown; after: unknown; restart: boolean; sensitive: boolean };
  type Preview = {
    base: string;
    about: { name: string; author: string; description: string; kitty_version: string };
    changes: Change[];
    restart: boolean;
    warnings: string[];
  };
  type Incoming = { text: string; source: string; preview: Preview | null; problems: Problem[]; error: string };

  let url = $state("");
  /** The import-from-link row, opened from ⋯. */
  let linkOpen = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let busy = $state("");
  let error = $state("");
  let notice = $state("");
  let incoming = $state<Incoming | null>(null);
  let acceptSensitive = $state(false);
  let restartPrompt = $state(false);
  let held = $state.raw<Change[]>([]);
  let history = $state.raw<HistoryEntry[]>(buildStore.history);

  const sensitive = $derived(incoming?.preview?.changes.some((change) => change.sensitive) ?? false);
  const fileProblems = $derived(buildStore.invalid ? buildStore.problems : []);

  // Every saved build (install, rollback) adds to the history; refresh it when the file changes.
  $effect(() => {
    void buildStore.revision;
    let cancelled = false;
    api<{ history: HistoryEntry[] }>("/build/history")
      .then((data) => { if (!cancelled) history = data.history; })
      .catch(() => { /* The list stays as it was. */ });
    return () => { cancelled = true; };
  });

  async function about(field: "name" | "author" | "description", value: string) {
    if (value === buildStore.build[field]) return;
    if (await setPreferences({ [field]: value })) notice = "Saved.";
  }

  async function preview(text: string, source: string) {
    incoming = { text, source, preview: null, problems: [], error: "" };
    acceptSensitive = false;
    held = [];
    restartPrompt = false;
    notice = "";
    let answer: Partial<Incoming>;
    try {
      answer = { preview: await api<Preview>("/build/preview", { text }) };
    } catch (cause) {
      answer = { error: (cause as Error).message, problems: cause instanceof ApiError ? cause.problems : [] };
    }
    // Cancelled, or another build chosen meanwhile.
    if (incoming?.text === text) incoming = { ...incoming, ...answer };
  }

  async function fromFile(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    error = "";
    try {
      await preview(await file.text(), file.name);
    } catch (cause) {
      error = `Could not read ${file.name}: ${(cause as Error).message}`;
    }
  }

  async function fromLink(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = "fetch";
    error = "";
    try {
      let task = (await api<{ task: TaskRecord }>("/build/fetch", { url })).task;
      while (task.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 400));
        task = await api<TaskRecord>(`/tasks/${task.id}`);
      }
      if (task.status === "failed") throw new Error(task.error || "Could not fetch that build");
      const result = task.result as { text: string; source: string };
      await preview(result.text, result.source);
      linkOpen = false;
      url = "";
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }

  async function install() {
    if (!incoming?.preview || busy) return;
    busy = "install";
    error = "";
    try {
      const result = await api<{ ok: boolean; restart: boolean; held: Change[] }>("/build/install", {
        text: incoming.text, base: incoming.preview.base, accept_sensitive: acceptSensitive, source: incoming.source,
      });
      held = result.held;
      restartPrompt = result.restart;
      incoming = null;
      notice = "Installed. Your previous build is in History.";
      await reloadBuild();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }

  async function rollback(id?: string) {
    if (busy) return;
    busy = "rollback";
    error = "";
    try {
      await api("/build/rollback", id ? { id } : {});
      notice = "Rolled back.";
      held = [];
      await reloadBuild();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }

  const when = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
  };
  function exportBuild() {
    downloadApi("/build/export", "kitty-build.json").catch((cause: Error) => (error = cause.message));
  }
</script>

<Panel title="Build" aria-label="Build settings">
  {#snippet actions()}
    <span class="head-actions">
      <Button size="sm" onclick={() => (buildStore.editorOpen = true)} title="Edit config/build.json: modules, theme tokens, custom CSS">Open build editor</Button>
      <OverflowMenu label="More build actions" items={[
        { label: "Export build", icon: "download", onselect: exportBuild },
        { label: "Import from file…", onselect: () => fileInput?.click() },
        { label: "Import from link…", onselect: () => (linkOpen = true) },
      ]} />
    </span>
  {/snippet}
  <input bind:this={fileInput} class="sr-only" type="file" accept=".json,application/json" aria-label="Import a build file" tabindex="-1" onchange={fromFile} />
  {#if fileProblems.length}
    <div class="problem" role="alert">
      <strong>The build file has an error; the last good build stays applied.</strong>
      <ul>{#each fileProblems as problem, index (index)}<li>Line {problem.line}, column {problem.column}: {problem.message}</li>{/each}</ul>
    </div>
  {/if}
  <div class="rows">
    <div class="set-row">
      <label class="set-label" for="build-name">Name</label>
      <input id="build-name" class="field" value={buildStore.build.name} maxlength="80" onchange={(event) => void about("name", event.currentTarget.value)} />
    </div>
    <div class="set-row">
      <label class="set-label" for="build-author">Author</label>
      <input id="build-author" class="field" value={buildStore.build.author} maxlength="80" onchange={(event) => void about("author", event.currentTarget.value)} />
    </div>
    <div class="set-row">
      <label class="set-label" for="build-description">Description</label>
      <textarea id="build-description" class="field" rows="2" value={buildStore.build.description} onchange={(event) => void about("description", event.currentTarget.value)}></textarea>
    </div>
    {#if linkOpen}
      <form class="set-row" onsubmit={fromLink}>
        <label class="set-label" for="build-link">Import from link</label>
        <!-- svelte-ignore a11y_autofocus -->
        <input id="build-link" class="field" type="url" placeholder="https://…/kitty-build.json" pattern="https://.*" bind:value={url} required autofocus />
        <span class="set-end">
          <Button size="sm" type="submit" disabled={!!busy || !url}>{busy === "fetch" ? "Fetching…" : "Preview"}</Button>
          <Button size="sm" variant="ghost" type="button" onclick={() => { linkOpen = false; url = ""; }}>Cancel</Button>
        </span>
      </form>
    {/if}
  </div>

  {#if incoming}
    <section class="incoming" aria-label="Build to install">
      <h3 title={incoming.preview?.about.description || undefined}>{incoming.preview?.about.name || "Unnamed build"}{#if incoming.preview?.about.author} by {incoming.preview.about.author}{/if}</h3>
      {#if incoming.error}
        <div class="problem" role="alert">
          <strong>{incoming.error}</strong>
          {#if incoming.problems.length}<ul>{#each incoming.problems as problem, index (index)}<li>Line {problem.line}: {problem.message}</li>{/each}</ul>{/if}
        </div>
      {:else if !incoming.preview}
        <p class="muted" role="status">Comparing with your build…</p>
      {:else}
        {#each incoming.preview.warnings as warning, index (index)}<p class="muted">{warning}</p>{/each}
        {#if incoming.preview.changes.length}
          <table class="diff">
            <thead><tr><th scope="col">Setting</th><th scope="col">Now → after install</th><th scope="col"><span class="sr-only">Notes</span></th></tr></thead>
            <tbody>
              {#each incoming.preview.changes as change (change.path)}
                <tr data-path={change.path}>
                  <th scope="row"><code>{change.path}</code></th>
                  <td><span class="before">{describeValue(change.path, change.before)}</span> → <span class="after">{describeValue(change.path, change.after)}</span></td>
                  <td class="badges">
                    {#if change.restart}<Badge label="Restart" intent="warning" size="sm" />{/if}
                    {#if change.sensitive}<Badge label="Privacy / cost" intent="danger" size="sm" />{/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="muted" role="status">Same as your build; installing changes nothing.</p>
        {/if}
        {#if sensitive}
          <label class="check" title="Unticked, changes marked Privacy / cost stay as they are"><input type="checkbox" bind:checked={acceptSensitive} />Also apply privacy and cost changes</label>
        {/if}
        <div class="links">
          <Button intent="primary" size="sm" disabled={!!busy} onclick={install}>{busy === "install" ? "Installing…" : "Install"}</Button>
          <Button size="sm" variant="ghost" onclick={() => (incoming = null)}>Cancel</Button>
        </div>
      {/if}
    </section>
  {/if}

  {#if restartPrompt}
    <p class="restart" role="status">This build changes modules. They apply after you restart kitty.</p>
  {/if}
  {#if held.length}
    <div class="muted" role="status">Kept as they were (privacy or cost):
      <ul>{#each held as change (change.path)}<li><code>{change.path}</code>: stays {describeValue(change.path, change.before)}</li>{/each}</ul>
    </div>
  {/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}

  <section class="history" aria-label="History">
    <div class="history-head">
      <h3>History</h3>
      <Button size="sm" disabled={!history.length || !!busy} onclick={() => rollback()}>Roll back to previous build</Button>
    </div>
    {#if history.length}
      <ol>
        {#each history as entry (entry.id)}
          <li title={[entry.reason || "saved", entry.source].filter(Boolean).join(", ")}>
            <span><strong>{entry.name || "Unnamed build"}</strong> <span class="muted">{when(entry.saved_at)}{#if !entry.valid}, cannot be restored{/if}</span></span>
            <Button size="sm" variant="ghost" disabled={!entry.valid || !!busy} aria-label={`Roll back to the build saved ${when(entry.saved_at)}`} onclick={() => rollback(entry.id)}>Roll back</Button>
          </li>
        {/each}
      </ol>
    {:else}
      <p class="muted">No earlier builds yet.</p>
    {/if}
  </section>
</Panel>

<style>
  .head-actions { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; padding: 3px; }
  .muted { color: var(--muted); font-size: 12px; margin: 6px 0; }
  .field { flex: 1; min-width: 0; }
  textarea.field { resize: vertical; }
  .links { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; }
  .incoming, .history { margin: 0 calc(-1 * var(--br-panel-p)); padding: 10px var(--br-panel-p); border-top: 1px solid var(--hairline); }
  h3 { margin: 0; font-size: var(--fs-label); font-weight: 600; }
  .diff { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 12px; }
  .diff th, .diff td { padding: 4px 6px; border-bottom: 1px solid var(--hairline); text-align: left; vertical-align: top; }
  .diff .before { color: var(--muted); }
  .badges { white-space: nowrap; }
  .check { display: flex; align-items: center; gap: 8px; margin: 8px 0; font-size: 13px; }
  .problem { margin: 8px 0; color: var(--error); font-size: 13px; }
  .problem ul { margin: 4px 0 0; padding-left: 1.2rem; }
  .restart { margin: 8px 0; color: var(--warning); font-size: 13px; }
  .history-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: var(--control-h); }
  .history ol { display: grid; margin: 6px 0 0; padding: 0; list-style: none; }
  .history li { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 36px; border-top: 1px solid var(--hairline); font-size: 13px; }
  .history li:first-child { border-top: 0; }
  .history li .muted { margin: 0 0 0 8px; }
</style>
