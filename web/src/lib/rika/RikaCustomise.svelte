<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Row from "../settings/Row.svelte";
  import { Turns } from "../settings/turns.svelte";
  import Word from "../settings/Word.svelte";
  import { choices } from "../settings/words";
  import { GROUPS, change, chosen, type Group } from "./customise";
  import type { MemoryState, Preference } from "./settings/settings";

  /** How Rika answers, kept as preference sentences in her memory, where each can still be edited or forgotten. */
  const KINDS = GROUPS.map((group) => choices(group.choices.map(({ id, label }) => ({ value: id, label: label.toLowerCase() }))));
  let preferences = $state.raw<Preference[] | null>(null);
  const turns = new Turns();
  const load = async () => { preferences = (await api<MemoryState>("/rika/memory")).preferences; };
  onMount(() => void turns.run("load", load));
  const pick = (group: Group, id: string) => turns.run("save", async () => {
    const { forget, add } = change(group, group.choices.find((item) => item.id === id)!, preferences!);
    try {
      for (const item of forget) await api(`/rika/preferences/${item.id}/delete`, {});
      if (add) await api("/rika/preferences", { text: add });
    } finally { await load(); }
  });
</script>

<section class="set-group" aria-label="How she answers">
  {#if preferences}
    {#each GROUPS as group, at (group.id)}
      <Row label={group.label}><Word value={chosen(group, preferences).id} kind={KINDS[at]} onchange={(id) => pick(group, id)} /></Row>
    {/each}
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>
