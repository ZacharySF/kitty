<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Select from "../ui/Select.svelte";
  import { GROUPS, change, chosen, type Group } from "./customise";
  import type { MemoryState, Preference } from "./settings/settings";

  /** How Rika answers, kept as preference sentences in her memory, where each can still be edited or forgotten. */
  let preferences = $state<Preference[] | null>(null);
  let error = $state("");
  let busy = $state(false);
  onMount(() => void load());
  async function load() {
    try { preferences = (await api<MemoryState>("/rika/memory")).preferences; error = ""; }
    catch (cause) { error = (cause as Error).message; }
  }
  async function pick(group: Group, id: string) {
    if (!preferences || busy) return;
    const choice = group.choices.find((item) => item.id === id)!;
    const { forget, add } = change(group, choice, preferences);
    busy = true;
    try {
      for (const item of forget) await api(`/rika/preferences/${item.id}/delete`, {});
      if (add) await api("/rika/preferences", { text: add });
    } catch (cause) { error = (cause as Error).message; }
    busy = false;
    await load();
  }
</script>

<section class="set-group" aria-label="How she answers">
  <div class="set-head"><h2>How she answers</h2></div>
  {#each GROUPS as group (group.id)}
    <div class="set-row">
      <span class="set-label">{group.label}</span>
      <span class="set-end">
        <Select label={group.label} kind="segments" disabled={!preferences || busy} value={preferences ? chosen(group, preferences).id : ""}
          options={group.choices.map((choice) => ({ value: choice.id, label: choice.label }))} onchange={(id) => void pick(group, id)} />
      </span>
    </div>
  {/each}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>
