<script lang="ts">
  import { Badge, Button, Panel } from "@nunera/bracket";
  import { api, type ExternalModule, type ModulesState, type TaskRecord } from "./api";
  import { parseRepository } from "./externalModules";
  import { moduleStore } from "./modulePicker.svelte";
  import OverflowMenu from "./ui/OverflowMenu.svelte";

  /**
   * Settings → Modules, add-on part: modules installed from a GitHub repository's latest
   * release. Installing, updating and removing are saved at once and apply after restart.
   */
  let { modules, onstate, onkeys }: {
    modules: ModulesState;
    /** A newer saved state from the backend. */
    onstate: (next: ModulesState) => Promise<void> | void;
    /** Opens Settings → Keys. */
    onkeys: () => void;
  } = $props();
  const uid = $props.id();

  const STATUS: Record<ExternalModule["status"], { label: string; intent: "success" | "warning" | "danger" }> = {
    active: { label: "Active", intent: "success" },
    "restart-to-install": { label: "Restart to install", intent: "warning" },
    "restart-to-update": { label: "Restart to update", intent: "warning" },
    "restart-to-remove": { label: "Restart to remove", intent: "warning" },
    failed: { label: "Could not start", intent: "danger" },
  };
  const installed = $derived(modules.external?.installed ?? []);
  const tokenSet = $derived(!!modules.external?.token.configured);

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

<Panel title="Add-on modules" aria-label="Add-on modules" class="addons">
  {#snippet actions()}
    <span class="head-actions">
      <OverflowMenu label="More add-on actions" items={[
        { label: busy === "check" ? "Checking for updates…" : "Check for updates", onselect: check, disabled: !installed.length || !!busy },
        { label: tokenSet ? "Change GitHub token" : "Add GitHub token", onselect: onkeys },
      ]} />
    </span>
  {/snippet}
  {#if installed.length}
    <ul class="installed" aria-label="Installed add-on modules">
      {#each installed as item (item.id)}
        {@const status = STATUS[item.status]}
        {@const latest = newer(item)}
        <li class="module" data-module={item.id}>
          <div class="head">
            <a class="name" href={`https://github.com/${item.repo}`} target="_blank" rel="noopener noreferrer"
              title={[item.repo, item.license && `License: ${item.license}`].filter(Boolean).join(", ")}>{item.name}</a>
            <span class="version" title={item.sha256 ? `SHA-256 ${item.sha256}` : undefined}>{item.version}</span>
            {#if item.status !== "active"}<Badge label={status.label} intent={status.intent} size="sm" />{/if}
            <span class="actions">
              {#if latest && item.status !== "restart-to-remove"}
                <Button size="sm" intent="primary" disabled={!!busy} title={`${item.version} to ${latest}`} onclick={() => update(item)}>Update to {latest}</Button>
              {/if}
              {#if item.status !== "restart-to-remove"}
                <Button size="sm" variant="ghost" intent="danger" disabled={!!busy} onclick={() => remove(item)}>{busy === `remove:${item.id}` ? "Removing…" : "Remove"}</Button>
              {/if}
            </span>
          </div>
          {#if item.error}<p class="problem" role="alert">{item.error}</p>{/if}
          {#if checkErrors[item.id]}<p class="problem" role="alert">Could not check for updates: {checkErrors[item.id]}</p>{/if}
          {#if rowErrors[item.id]}<p class="problem" role="alert">{rowErrors[item.id]}</p>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if upToDate}<p class="muted" role="status">Up to date.</p>{/if}
  {#if checkError}<p class="problem" role="alert">{checkError}</p>{/if}

  <p class="muted" id={`${uid}-trust`}>Add only modules you trust: they can access your workspace.</p>
  <form class="add" onsubmit={add} novalidate>
    <label for={`${uid}-repo`}>GitHub repository</label>
    <input id={`${uid}-repo`} type="text" placeholder="owner/repo" autocomplete="off" spellcheck="false"
      bind:value={repository} disabled={busy === "add"} aria-invalid={invalid ? "true" : undefined}
      aria-describedby={invalid ? `${uid}-repo-invalid` : `${uid}-trust`}
      oninput={() => { invalid = ""; addError = ""; }} />
    <Button type="submit" size="sm" intent="primary" disabled={!!busy || !repository.trim()}>Add</Button>
  </form>
  {#if invalid}<p class="problem" id={`${uid}-repo-invalid`} role="alert">{invalid}</p>{/if}
  {#if addError}<p class="problem" role="alert">{addError}</p>{/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
</Panel>

<style>
  :global(.br-panel.addons) { margin-top: 16px; }
  .head-actions { display: inline-flex; align-items: center; margin-left: auto; padding: 3px; }
  .muted, .problem { margin: 6px 0 0; font-size: 12px; line-height: 1.5; }
  .muted { color: var(--muted); }
  .problem { color: var(--error); }
  .installed { display: grid; margin: 0; padding: 0; list-style: none; }
  .module { padding: 6px 0; border-bottom: 1px solid var(--hairline); font-size: 13px; }
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: var(--control-h); }
  .name { color: var(--ink); font-weight: 500; text-decoration: none; }
  .name:hover { text-decoration: underline; }
  .version { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .actions { margin-left: auto; display: inline-flex; gap: 8px; }
  .add { display: flex; align-items: center; gap: 12px; min-height: 44px; }
  .add label { flex-shrink: 0; min-width: 130px; color: var(--ink); font-weight: 500; font-size: 13px; }
  .add input { flex: 1; min-width: 0; }
</style>
