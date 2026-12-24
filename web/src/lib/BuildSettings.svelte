<script lang="ts">
  /**
   * Settings → Advanced, the build file: everything about this setup (modules, theme, preferences) in one file to edit,
   * share and go back in. An import shows what it would change before it is installed.
   */
  import { api, ApiError, downloadApi, type Problem, type TaskRecord } from "./api";
  import { buildStore, reloadBuild, setPreferences } from "./build.svelte";
  import { describeValue, type HistoryEntry } from "./buildCore";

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
  /** The import-from-link row. */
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
    downloadApi("/build/export", "rika-build.json").catch((cause: Error) => (error = cause.message));
  }
</script>

<section class="set-group" aria-label="Build file">
  <div class="set-head"><h2>Build file</h2></div>
  <input bind:this={fileInput} hidden type="file" accept=".json,application/json" aria-label="Import a build file" onchange={fromFile} />
  {#if fileProblems.length}
    <div class="set-note bad" role="alert">
      The build file has an error; the last good build stays applied.
      <ul>{#each fileProblems as problem, index (index)}<li>Line {problem.line}, column {problem.column}: {problem.message}</li>{/each}</ul>
    </div>
  {/if}
  <div class="set-row">
    <span class="set-label">Your setup</span>
    <span class="set-desc">Modules, theme and preferences</span>
    <span class="set-end">
      <button type="button" class="text-button" onclick={exportBuild}>Export</button>
      <button type="button" class="button" aria-label="Open build editor" onclick={() => (buildStore.editorOpen = true)}>Edit</button>
    </span>
  </div>
  <div class="set-row">
    <span class="set-label">Import</span>
    <span class="set-desc">Shows what changes first</span>
    <span class="set-end">
      <button type="button" class="text-button" aria-expanded={linkOpen} onclick={() => (linkOpen = !linkOpen)}>From a link</button>
      <button type="button" class="button" onclick={() => fileInput?.click()}>Choose a file</button>
    </span>
  </div>
  {#if linkOpen}
    <form class="set-row" onsubmit={fromLink}>
      <label class="set-label" for="build-link">Link</label>
      <span class="set-end">
        <input id="build-link" type="url" placeholder="https://" pattern="https://.*" bind:value={url} required {@attach (field) => field.focus()} />
        <button type="submit" class="button primary" disabled={!!busy || !url}>{busy === "fetch" ? "Fetching…" : "Preview"}</button>
      </span>
    </form>
  {/if}

  {#if incoming}
    <section class="incoming" aria-label="Build to install">
      <h3>{incoming.preview?.about.name || "Unnamed build"}{#if incoming.preview?.about.author} by {incoming.preview.about.author}{/if}</h3>
      {#if incoming.preview?.about.description}<p>{incoming.preview.about.description}</p>{/if}
      {#if incoming.error}
        <div class="bad" role="alert">
          {incoming.error}
          {#if incoming.problems.length}<ul>{#each incoming.problems as problem, index (index)}<li>Line {problem.line}: {problem.message}</li>{/each}</ul>{/if}
        </div>
      {:else if !incoming.preview}
        <p role="status">Comparing with your build…</p>
      {:else}
        {#each incoming.preview.warnings as warning, index (index)}<p class="warn">{warning}</p>{/each}
        {#if incoming.preview.changes.length}
          <dl>
            {#each incoming.preview.changes as change (change.path)}
              <div data-path={change.path}>
                <dt>{change.path}</dt>
                <dd>{describeValue(change.path, change.before)} → <b>{describeValue(change.path, change.after)}</b></dd>
                {#if change.restart || change.sensitive}<dd class="warn">{[change.sensitive && "Privacy or cost", change.restart && "Needs a restart"].filter(Boolean).join(", ")}</dd>{/if}
              </div>
            {/each}
          </dl>
        {:else}
          <p role="status">Same as your build; installing changes nothing.</p>
        {/if}
        {#if sensitive}<label class="check"><input type="checkbox" bind:checked={acceptSensitive} />Also apply the privacy and cost changes</label>{/if}
      {/if}
      <div class="acts">
        <button type="button" class="button" onclick={() => (incoming = null)}>Cancel</button>
        {#if incoming.preview}<button type="button" class="button primary" disabled={!!busy} onclick={install}>{busy === "install" ? "Installing…" : "Install"}</button>{/if}
      </div>
    </section>
  {/if}
  {#if restartPrompt}<p class="set-note warn" role="status">This build changes modules. They apply after you restart rika!.</p>{/if}
  {#if held.length}
    <div class="set-note" role="status">Kept as they were (privacy or cost):
      <ul>{#each held as change (change.path)}<li>{change.path} stays {describeValue(change.path, change.before)}</li>{/each}</ul>
    </div>
  {/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}

  <details class="set-more">
    <summary>More</summary>
    <div class="set-row">
      <label class="set-label" for="build-name">Name</label>
      <span class="set-end"><input id="build-name" value={buildStore.build.name} maxlength="80" onchange={(event) => void about("name", event.currentTarget.value)} /></span>
    </div>
    <div class="set-row">
      <label class="set-label" for="build-author">Author</label>
      <span class="set-end"><input id="build-author" value={buildStore.build.author} maxlength="80" onchange={(event) => void about("author", event.currentTarget.value)} /></span>
    </div>
    <div class="set-row">
      <label class="set-label" for="build-description">Description</label>
      <span class="set-end"><input id="build-description" value={buildStore.build.description} onchange={(event) => void about("description", event.currentTarget.value)} /></span>
    </div>
    <ul class="rows" aria-label="Earlier builds">
      {#each history as entry, index (entry.id)}
        <li class="set-row">
          <span class="set-label">{when(entry.saved_at)}</span>
          <span class="set-desc">{entry.valid ? entry.name || entry.reason : "Cannot be restored"}</span>
          <span class="set-end"><button type="button" class="text-button" disabled={!entry.valid || !!busy} aria-label={index ? `Roll back to the build saved ${when(entry.saved_at)}` : "Roll back to previous build"} onclick={() => rollback(index ? entry.id : undefined)}>Roll back</button></span>
        </li>
      {:else}<li class="set-row"><span class="set-desc">No earlier builds yet.</span></li>{/each}
    </ul>
  </details>
</section>

<style>
  ul:not(.rows) {
    margin: 4px 0 0;
    padding-left: 1.2rem;
  }
  .incoming {
    display: grid;
    gap: 8px;
    margin: 0 calc(-1 * var(--br-panel-p));
    padding: 12px var(--br-panel-p);
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .incoming h3 {
    margin: 0;
    color: var(--ink);
  }
  .incoming p,
  dl,
  dd {
    margin: 0;
  }
  dl > div {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    padding: 7px 0;
    border-top: 1px solid var(--hairline);
    overflow-wrap: anywhere;
  }
  dt {
    min-width: 190px;
    color: var(--ink);
  }
  dd b {
    color: var(--ink);
    font-weight: 500;
  }
  dd.warn {
    margin-left: auto;
  }
  .warn {
    color: var(--warning);
  }
  .bad {
    color: var(--error);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--ink);
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
