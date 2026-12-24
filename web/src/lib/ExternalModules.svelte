<script lang="ts">
  import { api, type ExternalModule, type ModulesState, type TaskRecord } from "./api";
  import { parseRepository } from "./externalModules";
  import { moduleStore } from "./modulePicker.svelte";

  /**
   * Settings → Modules, add-on part: modules installed from a GitHub repository's latest
   * release. Installing, updating and removing are saved at once and apply after restart.
   */
  let { modules, onstate }: {
    modules: ModulesState;
    /** A newer saved state from the backend. */
    onstate: (next: ModulesState) => Promise<void> | void;
  } = $props();
  const uid = $props.id();

  /** What a status other than active says, and whether it is a failure. */
  const STATUS: Partial<Record<ExternalModule["status"], { label: string; tone: "warn" | "bad" }>> = {
    "restart-to-install": { label: "Restart to install", tone: "warn" },
    "restart-to-update": { label: "Restart to update", tone: "warn" },
    "restart-to-remove": { label: "Restart to remove", tone: "warn" },
    failed: { label: "Could not start", tone: "bad" },
  };
  const installed = $derived(modules.external?.installed ?? []);

  /** One operation at a time: "add", "check", or "update:<id>" / "remove:<id>". */
  let busy = $state<string | null>(null);
  let repository = $state("");
  let invalid = $state("");
  let addError = $state("");
  let notice = $state("");
  let updates = $state<Record<string, string>>({});
  let checkErrors = $state<Record<string, string>>({});
  let checked = $state(false);
  let checkError = $state("");
  let rowErrors = $state<Record<string, string>>({});

  /** Waits for a background task; a failure's message is a plain sentence shown as is. */
  async function finish<T>(start: Promise<{ task: TaskRecord }>): Promise<T> {
    let task = (await start).task;
    while (task.status === "running") {
      await new Promise((resolve) => setTimeout(resolve, 400));
      task = await api<TaskRecord>(`/tasks/${task.id}`);
    }
    if (task.status === "failed") throw new Error(task.error || "Something went wrong. Please try again.");
    return task.result as T;
  }
  const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

  async function add(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    notice = "";
    addError = "";
    const repo = parseRepository(repository);
    if (!repo) {
      invalid = "Enter the repository as owner/repo, for example octo-org/rika-demo.";
      return;
    }
    invalid = "";
    busy = "add";
    moduleStore.addon = repo;
    const before = new Set(installed.map((item) => item.id));
    try {
      const next = await finish<ModulesState>(api("/external-modules/install", { repo }));
      await onstate(next);
      const added = next.external.installed.find((item) => !before.has(item.id)) ?? next.external.installed.find((item) => item.repo === repo);
      notice = added ? `Added ${added.name} ${added.version}.` : "";
      repository = "";
    } catch (cause) {
      addError = message(cause);
    } finally {
      busy = null;
      moduleStore.addon = "";
    }
  }
  async function check() {
    if (busy) return;
    busy = "check";
    checkError = "";
    notice = "";
    try {
      const result = await finish<{ updates?: Record<string, string>; errors?: Record<string, string> }>(api("/external-modules/check", {}));
      updates = result.updates ?? {};
      checkErrors = result.errors ?? {};
      checked = true;
    } catch (cause) {
      checkError = message(cause);
    } finally {
      busy = null;
    }
  }
  async function update(item: ExternalModule) {
    if (busy) return;
    busy = `update:${item.id}`;
    moduleStore.addon = item.name;
    rowErrors = { ...rowErrors, [item.id]: "" };
    try {
      await onstate(await finish<ModulesState>(api("/external-modules/update", { id: item.id })));
      const rest = { ...updates };
      delete rest[item.id];
      updates = rest;
    } catch (cause) {
      rowErrors = { ...rowErrors, [item.id]: message(cause) };
    } finally {
      busy = null;
      moduleStore.addon = "";
    }
  }
  async function remove(item: ExternalModule) {
    if (busy || !window.confirm(`Remove ${item.name}?`)) return;
    busy = `remove:${item.id}`;
    rowErrors = { ...rowErrors, [item.id]: "" };
    try {
      await onstate(await api<ModulesState>("/external-modules/remove", { id: item.id }));
    } catch (cause) {
      rowErrors = { ...rowErrors, [item.id]: message(cause) };
    } finally {
      busy = null;
    }
  }
  /** A newer release than the installed one, found by the last check. */
  const newer = (item: ExternalModule) => (updates[item.id] && updates[item.id] !== item.version ? updates[item.id] : null);
  const upToDate = $derived(checked && !installed.some((item) => newer(item)) && !Object.keys(checkErrors).length);
</script>

<section class="set-group" aria-label="Add-ons">
  <div class="set-head">
    <h2>Add-ons</h2>
    {#if installed.length}
      <span class="set-end">
        {#if upToDate}<span role="status">Up to date</span>{/if}
        <button type="button" class="button" disabled={!!busy} onclick={check}>{busy === "check" ? "Checking…" : "Check for updates"}</button>
      </span>
    {/if}
  </div>
  {#if checkError}<p class="set-note bad" role="alert">{checkError}</p>{/if}
  {#if installed.length}
    <ul class="rows" aria-label="Installed add-ons">
      {#each installed as item (item.id)}
        {@const status = STATUS[item.status]}
        {@const latest = newer(item)}
        <li data-module={item.id}>
          <div class="set-row">
            <a class="set-label" href={`https://github.com/${item.repo}`} target="_blank" rel="noopener noreferrer"
              title={[item.repo, item.license && `License: ${item.license}`].filter(Boolean).join(", ")}>{item.name}</a>
            <span class="set-desc" title={item.sha256 ? `SHA-256 ${item.sha256}` : undefined}>{item.version}</span>
            <span class="set-end">
              {#if status}<span class={status.tone}>{status.label}</span>{/if}
              {#if item.status !== "restart-to-remove"}
                {#if latest}<button type="button" class="button" disabled={!!busy} onclick={() => update(item)}>Update to {latest}</button>{/if}
                <button type="button" class="text-button" disabled={!!busy} aria-label={`Remove ${item.name}`} onclick={() => remove(item)}>{busy === `remove:${item.id}` ? "Removing…" : "Remove"}</button>
              {/if}
            </span>
          </div>
          {#if item.error}<p class="set-note bad" role="alert">{item.error}</p>{/if}
          {#if checkErrors[item.id]}<p class="set-note bad" role="alert">Could not check for updates: {checkErrors[item.id]}</p>{/if}
          {#if rowErrors[item.id]}<p class="set-note bad" role="alert">{rowErrors[item.id]}</p>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  <form class="set-row" onsubmit={add} novalidate>
    <label class="set-label" for={`${uid}-repo`}>Add from GitHub</label>
    <span class="set-end">
      <input id={`${uid}-repo`} type="text" placeholder="owner/repo" autocomplete="off" spellcheck="false"
        bind:value={repository} disabled={busy === "add"} aria-invalid={invalid ? "true" : undefined}
        aria-describedby={invalid ? `${uid}-repo-invalid ${uid}-trust` : `${uid}-trust`}
        oninput={() => { invalid = ""; addError = ""; }} />
      <button type="submit" class="button" disabled={!!busy || !repository.trim()}>Add</button>
    </span>
  </form>
  {#if invalid}<p class="set-note bad" id={`${uid}-repo-invalid`} role="alert">{invalid}</p>{/if}
  {#if addError}<p class="set-note bad" role="alert">{addError}</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  <p class="set-note" id={`${uid}-trust`}>Add only what you trust: an add-on can read your workspace.</p>
</section>

<style>
  a.set-label {
    text-decoration: none;
  }
  a.set-label:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
</style>
