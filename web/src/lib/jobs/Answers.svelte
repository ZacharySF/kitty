<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Select from "../ui/Select.svelte";
  import type { Asked } from "./apply";

  /** The questions a form still asks, answered on its card. An answer is kept for every other form that asks the same. */
  let { questions, ondone }: { questions: Asked[]; ondone: () => Promise<void> } = $props();
  const uid = $props.id();
  let answers = $state<Record<string, string>>({});
  let busy = $state(false);
  let error = $state("");
  let form: HTMLFormElement;
  const written = $derived(questions.filter((item) => answers[item.text]?.trim()));
  onMount(() => form.querySelector<HTMLElement>("textarea, button")?.focus());

  async function save() {
    if (busy || !written.length) return;
    busy = true;
    error = "";
    try {
      let { version } = await api<{ version: string }>("/profile/config?section=answers");
      for (const item of written) ({ version } = await api<{ version: string }>("/profile/answer", { question: item.text, answer: answers[item.text].trim(), version, confirm: true }));
      await ondone();
    } catch (cause) {
      error = (cause as Error).message;
      await ondone();
    } finally {
      busy = false;
    }
  }
</script>

<form bind:this={form} onsubmit={(event) => {
  event.preventDefault();
  void save();
}}>
  {#each questions as item (item.text)}
    <div class="question">
      <label for={`${uid}-${item.id}`}>{item.text}</label>
      {#if item.choices.length}<Select id={`${uid}-${item.id}`} label={item.text} kind="list" placeholder="Choose…" options={item.choices.map((value) => ({ value, label: value }))} bind:value={() => answers[item.text] ?? "", (value) => (answers[item.text] = value)} />
      {:else}<textarea id={`${uid}-${item.id}`} rows="1" maxlength="10000" bind:value={() => answers[item.text] ?? "", (value) => (answers[item.text] = value)}></textarea>{/if}
    </div>
  {/each}
  {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
  <button class="button big" disabled={busy || !written.length}>{busy ? "Saving…" : written.length > 1 ? `Save ${written.length} answers` : "Save answer"}</button>
</form>

<style>
  form,
  .question {
    display: grid;
    justify-items: start;
    gap: 14px;
  }
  .question {
    gap: 7px;
    width: 100%;
  }
  label {
    font-size: 15px;
    font-weight: 500;
    line-height: 1.4;
  }
  textarea {
    width: 100%;
    min-height: 40px;
    field-sizing: content;
    resize: vertical;
  }
  p {
    margin: 0;
  }
</style>
