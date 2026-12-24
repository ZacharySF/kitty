<script lang="ts">
  import { onMount } from "svelte";
  import { backendLabel, keyName, loadKeys, moveKey, removeKey, setKey, type KeyStatus, type KeysState } from "./keys";

  /** Settings → Keys: one row per key with where it is kept. A value is sent once and never shown again. */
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
  /** A key read from .env is removed there, by hand. */
  const removable = (key: KeyStatus) => key.backend === "keyring" || key.backend === "file" || key.in_file;
  const stored = (key: KeyStatus) => (key.set ? backendLabel(key.backend).replace(/^./, (first) => first.toUpperCase()) : "Not set");
</script>

{#snippet entry(label: string)}
  <label class="set-label" for={`${uid}-value`}>{label}</label>
  <span class="set-end">
    <input id={`${uid}-value`} type="password" autocomplete="off" spellcheck="false" {@attach (field) => { if (editing !== "+") field.focus(); }} bind:value={value} />
    <button type="button" class="button" onclick={close}>Cancel</button>
    <button type="submit" class="button primary" disabled={busy || !value.trim() || (editing === "+" && !keyName(newName))}>Save</button>
  </span>
{/snippet}

<section class="set-group" aria-label="Keys">
  {#if keysState}
    <ul class="rows">
      {#each keysState.keys as key (key.name)}
        <li data-key={key.name}>
          <div class="set-row">
            <span class="set-label">{key.label}</span>
            {#if key.error}<span class="set-desc bad">{key.error}</span>
            {:else}<span class="set-desc" title={key.backend === "env" ? "Remove it from .env yourself; a key saved here takes precedence." : undefined}>{stored(key)}</span>{/if}
            <span class="set-end">
              {#if keysState.keyring && key.in_file}<button type="button" class="text-button" disabled={busy} onclick={() => void run(() => moveKey(key.name), `${key.name} moved to your keyring.`)}>Move to keyring</button>{/if}
              {#if removable(key)}<button type="button" class="text-button" disabled={busy} aria-label={`Remove ${key.label}`} onclick={() => remove(key)}>Remove</button>{/if}
              <button type="button" class="button" disabled={busy} aria-label={`${key.set ? "Replace" : "Set"} ${key.label}`} onclick={() => open(key.name)}>{key.set ? "Replace" : "Set"}</button>
            </span>
          </div>
          {#if editing === key.name}
            <form class="set-row" onsubmit={(event) => { event.preventDefault(); void save(); }}>{@render entry(key.set ? "New value" : "Value")}</form>
          {/if}
        </li>
      {/each}
      <li>
        {#if editing === "+"}
          <form onsubmit={(event) => { event.preventDefault(); void save(); }}>
            <div class="set-row">
              <label class="set-label" for={`${uid}-name`}>Name</label>
              <span class="set-end"><input id={`${uid}-name`} autocomplete="off" spellcheck="false" {@attach (field) => field.focus()} placeholder="MY_TOOL_KEY" bind:value={newName} /></span>
            </div>
            <div class="set-row">{@render entry("Value")}</div>
          </form>
        {:else}
          <div class="set-row">
            <span class="set-label">Another key</span>
            <span class="set-desc">For your own tools</span>
            <span class="set-end"><button type="button" class="button" disabled={busy} onclick={() => open("+")}>Add a key</button></span>
          </div>
        {/if}
      </li>
    </ul>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>
{#if keysState && !keysState.keyring}<p class="set-note">This computer has no system keyring, so keys stay in a file only you can read.</p>{/if}
{#each keysState?.warnings ?? [] as warning (warning)}<p class="set-note warn" role="alert" data-warning="account-passwords">{warning}</p>{/each}
