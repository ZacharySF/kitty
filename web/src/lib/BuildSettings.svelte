<script lang="ts">
  /**
   * Settings → Advanced, the build file: everything about this setup (modules, theme, preferences) in one file to edit,
   * share and go back in. An import shows what it would change before it is installed.
   */
  import { api, ApiError, downloadApi, type Problem, type TaskRecord } from "./api";
  import { buildStore, reloadBuild, setPreferences } from "./build.svelte";
  import { describeValue, type HistoryEntry } from "./buildCore";
  import Act from "./settings/Act.svelte";
  import More from "./settings/More.svelte";
  import Row from "./settings/Row.svelte";
  import Word from "./settings/Word.svelte";
  import { ON_OFF, onOff, words } from "./settings/words";

  type Change = { path: string; before: unknown; after: unknown; restart: boolean; sensitive: boolean };
  type Preview = {
    base: string;
    about: { name: string; author: string; description: string; kitty_version: string };
    changes: Change[];
    restart: boolean;
    warnings: string[];
  };
  type Incoming = { text: string; source: string; preview: Preview | null; problems: Problem[]; error: string };

  const ANY = words({ empties: true }), LINK = words({ example: "https://…", read: (typed) => (/^https:\/\/./i.test(typed) ? typed : null), can: "a link that starts with https" });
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

  async function fromLink(url: string) {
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
  <input bind:this={fileInput} hidden type="file" accept=".json,application/json" aria-label="Import a build file" onchange={fromFile} />
  {#if fileProblems.length}
    <div class="set-note bad" role="alert">
      The build file has an error; the last good build stays applied.
      <ul>{#each fileProblems as problem, index (index)}<li>Line {problem.line}, column {problem.column}: {problem.message}</li>{/each}</ul>
    </div>
  {/if}
  <Row label="Build file" title="Modules, theme and preferences"><Act label="export" name="Export the build file" onact={exportBuild} />, <Act label="edit" name="Open build editor" onact={() => (buildStore.editorOpen = true)} /></Row>
  <Row label="Import a build from"><Act label="a file" name="Import a build from a file" onact={() => fileInput?.click()} /> or from <Word name="Link to a build" value="" kind={LINK} adds onchange={fromLink} /></Row>
  {#if incoming}
    <section class="incoming" aria-label="Build to install">
      <h3><span class="is">{incoming.preview?.about.name || "Unnamed build"}{#if incoming.preview?.about.author} by {incoming.preview.about.author}{/if}</span></h3>
      {#if incoming.preview?.about.description}<p class="set-note">{incoming.preview.about.description}</p>{/if}
      {#if incoming.error}
        <div class="set-note bad" role="alert">
          {incoming.error}
          {#if incoming.problems.length}<ul>{#each incoming.problems as problem, index (index)}<li>Line {problem.line}: {problem.message}</li>{/each}</ul>{/if}
        </div>
      {:else if incoming.preview}
        {#each incoming.preview.warnings as warning, index (index)}<p class="set-note warn">{warning}</p>{/each}
        {#each incoming.preview.changes as change (change.path)}
          <p class="set-note" data-path={change.path}>{change.path} {describeValue(change.path, change.before)} → <span class="is">{describeValue(change.path, change.after)}</span>{#if change.restart || change.sensitive}, <span class="warn">{[change.sensitive && "privacy or cost", change.restart && "needs a restart"].filter(Boolean).join(", ")}</span>{/if}</p>
        {:else}<p class="set-note" role="status">Same as your build; installing changes nothing.</p>{/each}
        {#if sensitive}<Row label="Also apply the privacy and cost changes"><Word value={onOff(acceptSensitive)} kind={ON_OFF} onchange={(next) => (acceptSensitive = next === "on", true)} /></Row>{/if}
      {/if}
      <Row>{#if incoming.preview}<Act label={busy === "install" ? "installing" : "install"} name="Install" disabled={!!busy} onact={install} />,{" "}{/if}<Act label="cancel" onact={() => (incoming = null)} /></Row>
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
</section>
<More>
  <section class="set-group" aria-label="About this build">
    <Row label="Build name"><Word value={buildStore.build.name} kind={ANY} max={80} onchange={(name) => setPreferences({ name })} /></Row>
    <Row label="Author"><Word value={buildStore.build.author} kind={ANY} max={80} onchange={(author) => setPreferences({ author })} /></Row>
    <Row label="Description"><Word value={buildStore.build.description} kind={ANY} onchange={(description) => setPreferences({ description })} /></Row>
  </section>
  <section class="set-group" aria-label="Earlier builds">
    {#if history.length}
      <h2>Earlier builds</h2>
      <ul>
        {#each history as entry, index (entry.id)}
          <li><Row label={when(entry.saved_at)}><span class="is">{entry.valid ? entry.name || entry.reason : "cannot be restored"}</span>{#if entry.valid}, <Act label="roll back" name={index ? `Roll back to the build saved ${when(entry.saved_at)}` : "Roll back to previous build"} disabled={!!busy} onact={() => rollback(index ? entry.id : undefined)} />{/if}</Row></li>
        {/each}
      </ul>
    {:else}<Row label="Earlier builds"><span class="is">none yet</span></Row>{/if}
  </section>
</More>

<style>
  .incoming {
    padding-block: 0.9em;
  }
</style>
