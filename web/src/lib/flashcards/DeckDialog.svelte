<script lang="ts">
  import { api } from "../api";
  import Select from "../ui/Select.svelte";
  import Dialog from "./Dialog.svelte";
  import type { Deck, Settings } from "./types";

  /** A new deck needs only a name; its schedule is folded away until asked for. */
  let { deck, onclose, onsaved }: { deck: Deck | null; onclose: () => void; onsaved: (id: number) => Promise<void> } = $props();
  const DEFAULTS: Settings = {
    new_limit: 20, review_limit: 200, retention: 0.9, learning_steps: [60, 600], relearning_steps: [600], maximum_interval: 36500,
    bury_siblings: true, leech_threshold: 8, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  };
  // The dialog is a draft of the deck as it was when it opened.
  const start = (() => deck)();
  let name = $state(start?.name ?? "");
  let settings = $state<Settings>({ ...DEFAULTS, ...$state.snapshot(start?.settings) });
  let learning = $state(settings.learning_steps.join(", "));
  let relearning = $state(settings.relearning_steps.join(", "));
  let busy = $state(false);
  let error = $state("");
  const seconds = (text: string) => text.split(",").map((item) => item.trim()).filter(Boolean).map(Number);

  async function save() {
    if (busy || !name.trim()) return;
    busy = true;
    error = "";
    try {
      const { deck: saved } = await api<{ deck: { id: number } }>("/flashcards/deck", {
        id: start?.id, revision: start?.revision, name, archived: start?.archived || false,
        settings: { ...settings, learning_steps: seconds(learning), relearning_steps: seconds(relearning) },
      });
      await onsaved(saved.id);
      onclose();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<Dialog title={start ? "Deck settings" : "New deck"} {error} {onclose} onsubmit={save}>
  <!-- svelte-ignore a11y_autofocus (the dialog's one required field) -->
  <label>Name<input bind:value={name} placeholder="Physics, or Physics::Circuits inside it" autocomplete="off" autofocus required /></label>
  <details open={!!start}>
    <summary>Schedule</summary>
    <div class="form-grid">
      <label>New cards a day<input type="number" min="0" max="10000" bind:value={settings.new_limit} /></label>
      <label>Reviews a day<input type="number" min="0" max="10000" bind:value={settings.review_limit} /></label>
      <label>Target recall<input type="number" min="0.7" max="0.99" step="0.01" bind:value={settings.retention} /></label>
      <label>Longest interval (days)<input type="number" min="1" max="36500" bind:value={settings.maximum_interval} /></label>
      <label>Learning steps (seconds)<input bind:value={learning} /></label>
      <label>Relearning steps (seconds)<input bind:value={relearning} /></label>
      <label>Suspend after this many lapses<input type="number" min="1" max="100" bind:value={settings.leech_threshold} /></label>
      <label>Day starts in<Select kind="timezone" label="Time zone" value={settings.timezone} onchange={(zone) => (settings.timezone = zone)} /></label>
    </div>
    <label class="check"><input type="checkbox" bind:checked={settings.bury_siblings} />One card of a note a day</label>
  </details>
  {#snippet actions()}
    <button type="submit" class="button primary" disabled={busy || !name.trim()}>{start ? "Save" : "Create deck"}</button>
  {/snippet}
</Dialog>

<style>
  details .form-grid {
    grid-template-columns: 1fr 1fr;
    align-items: end;
  }
  .check {
    margin-top: 14px;
  }
</style>
