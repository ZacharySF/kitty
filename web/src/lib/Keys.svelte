<script lang="ts">
  import OverflowMenu, { type OverflowItem } from "./ui/OverflowMenu.svelte";
  import StatusDot from "./ui/StatusDot.svelte";
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import { backendLabel, keyName, loadKeys, moveKey, removeKey, setKey, type KeyStatus, type KeysState } from "./keys";

  let keysState = $state<KeysState | null>(null);
  let error = $state("");
  let notice = $state("");
  let busy = $state(false);
  /** The key whose value field is open, or "+" for a new custom key. */
  let editing = $state<string | null>(null);
  let value = $state("");
  let newName = $state("");

  async function refresh() {
    try { keysState = await loadKeys(); error = ""; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => { void refresh(); });

  async function run(action: () => Promise<KeysState>, done: string) {
    if (busy) return;
    busy = true; error = ""; notice = "";
    try { keysState = await action(); notice = done; }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  function open(name: string) { editing = name; value = ""; newName = ""; notice = ""; }
  function close() { editing = null; value = ""; newName = ""; }
  async function save() {
    const name = editing === "+" ? keyName(newName) : editing;
    if (!name) { error = "Key names use A-Z, 0-9 and _ and start with a letter"; return; }
    const secret = value;
    value = "";  // the value leaves the page once and is not kept
    await run(() => setKey(name, secret), `${name} saved. Its value is never shown again.`);
    if (!error) close();
  }
  function remove(key: KeyStatus) {
    if (!window.confirm(`Remove ${key.name}? Programs that use it stop working until you set it again.`)) return;
    void run(() => removeKey(key.name), `${key.name} removed.`);
  }
  const uid = $props.id();
  function more(key: KeyStatus): OverflowItem[] {
    return [
      ...(keysState?.keyring && key.in_file
        ? [{ label: "Move to keyring", disabled: busy, onselect: () => void run(() => moveKey(key.name), `${key.name} moved to the OS keyring.`) }]
        : []),
      ...(key.backend === "keyring" || key.backend === "file" || key.in_file ? [{ label: "Remove", danger: true, disabled: busy, onselect: () => remove(key) }] : []),
    ];
  }
  const stored = (key: KeyStatus) => (key.set ? backendLabel(key.backend).replace(/^./, (first) => first.toUpperCase()) : "Not set");
</script>

{#snippet entry(label: string)}
  <label class="set-label" for={`${uid}-value`}>{label}</label>
  <input id={`${uid}-value`} type="password" autocomplete="off" spellcheck="false" bind:value={value} />
  <span class="set-end">
    <Button size="sm" variant="ghost" onclick={close}>Cancel</Button>
    <Button size="sm" intent="primary" type="submit" disabled={busy || !value.trim() || (editing === "+" && !keyName(newName))}>Save</Button>
  </span>
{/snippet}

<Panel title="Keys" aria-label="Keys">
  {#if keysState}
    {@const count = keysState.account_passwords?.count ?? 0}
    <ul class="rows">
      {#each keysState.keys as key (key.name)}
        {@const items = more(key)}
        <li class="set-row" data-key={key.name}>
          <span class="set-label" title={`kitty keys run +${key.name} -- your-command starts it with ${key.env} set`}>{key.label}</span>
          {#if key.error}<span class="set-desc bad">{key.error}</span>
          {:else}<span class="set-desc" title={key.backend === "env" ? "Remove it from .env yourself; a key saved here takes precedence." : undefined}>{stored(key)}</span>{/if}
          <span class="set-end">
            <Button size="sm" disabled={busy} onclick={() => open(key.name)}>{key.set ? "Replace" : "Set"}</Button>
            {#if items.length}<OverflowMenu label={`More actions for ${key.label}`} items={items} />{/if}
          </span>
        </li>
        {#if editing === key.name}
          <li><form class="set-row" onsubmit={(event) => { event.preventDefault(); void save(); }}>{@render entry("New value")}</form></li>
        {/if}
      {/each}
      {#if editing === "+"}
        <li><form onsubmit={(event) => { event.preventDefault(); void save(); }}>
          <div class="set-row">
            <label class="set-label" for={`${uid}-name`}>Name</label>
            <input id={`${uid}-name`} autocomplete="off" spellcheck="false" placeholder="MY_TOOL_KEY" bind:value={newName} />
          </div>
          <div class="set-row">{@render entry("Value")}</div>
        </form></li>
      {/if}
      <li class="set-row">
        <span class="set-label">Stored in</span>
        <span class="set-desc">
          {#if keysState.keyring}{keysState.keyring_label}
          {:else}Owner-only file <StatusDot state="unsaved" detail="No OS keyring is available: keys live in an owner-only file under .private/" />{/if}
        </span>
        {#if editing !== "+"}<span class="set-end"><Button size="sm" disabled={busy} onclick={() => open("+")}>Add a key</Button></span>{/if}
      </li>
      {#if count}
        <li class="set-row" data-account-passwords={count}>
          <span class="set-label">Account passwords</span>
          <span class="set-desc" title="Generated per employer, never read from the environment">{count}</span>
          <span class="set-end"><a href="#settings/apply-accounts">Employer accounts</a></span>
        </li>
      {/if}
    </ul>
    {#each keysState.warnings ?? [] as warning (warning)}
      <p class="set-note bad" role="alert" data-warning="account-passwords">{warning}</p>
    {/each}
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</Panel>

<style>
  ul.rows { list-style: none; }
  .set-row { flex-wrap: wrap; }
  .bad { color: var(--error); }
  input { flex: 1; min-width: 10rem; height: var(--control-h); font: inherit; padding: 0 8px; }
</style>
