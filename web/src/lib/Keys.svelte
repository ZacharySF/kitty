<script lang="ts">
  import { onMount } from "svelte";
  import { backendLabel, keyName, loadKeys, moveKey, removeKey, setKey, type KeyStatus, type KeysState } from "./keys";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { words } from "./settings/words";

  /** Settings → Keys: one line per key. A key is written into its word, sent once and never shown again: then it is "set". */
  let keysState = $state.raw<KeysState | null>(null);
  /** What the new key is called, before it has a value. */
  let naming = $state("");
  const turns = new Turns();
  const KEY = words({ secret: true, example: "paste it", can: "a key" });
  const NAME = words({ example: "MY_TOOL_KEY", empties: true, read: (typed) => keyName(typed) || null, can: "A to Z, 0 to 9 and _, a letter first" });
  const kept = $derived(keysState?.keyring ? "" : "This computer has no keyring: it stays in a file only you can read.");
  onMount(() => void turns.run("load", async () => { keysState = await loadKeys(); }));
  const run = (action: () => Promise<KeysState>) => turns.run("key", async () => { keysState = await action(); });
  async function add(value: string) {
    if (await run(() => setKey(naming, value))) naming = "";
  }
  /** A key read from .env is removed there, by hand. */
  const removable = (key: KeyStatus) => key.backend === "keyring" || key.backend === "file" || key.in_file;
  const where = (key: KeyStatus) => (key.backend === "env" ? "In .env: remove it there yourself; a key written here takes precedence." : key.set ? `In the ${backendLabel(key.backend)}` : undefined);
</script>

<section class="set-group" aria-label="Keys">
  {#if keysState}
    <ul>
      {#each keysState.keys as key (key.name)}
        <li data-key={key.name}>
          <Row label={key.label} title={where(key)}>
            <Word value={key.set ? "set" : ""} kind={KEY} note={kept} title={where(key)} onchange={(value) => run(() => setKey(key.name, value))} />{#if keysState.keyring && key.in_file}, <Act label="move to the keyring" name={`Move ${key.label} to the keyring`} onact={() => run(() => moveKey(key.name))} />{/if}{#if removable(key)}, <Act label="remove" name={`Remove ${key.label}`} note="What uses it stops working until it is set again." onact={() => run(() => removeKey(key.name))} />{/if}{#if key.error}, <span class="bad">{key.error}</span>{/if}
          </Row>
        </li>
      {/each}
    </ul>
    <Row label="Another key" title="For your own tools"><Word name="Name of another key" value={naming} kind={NAME} title="For your own tools" adds onchange={(name) => (naming = name)} />{#if naming}{" "}is <Word name={naming} value="" kind={KEY} note={kept} start onchange={add} />{/if}</Row>
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>
{#each keysState?.warnings ?? [] as warning (warning)}<p class="set-note warn" role="alert" data-warning="account-passwords">{warning}</p>{/each}
