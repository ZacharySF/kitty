<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "@nunera/bracket";
  import Select from "../ui/Select.svelte";
  import TemplatePreview from "./TemplatePreview.svelte";
  import { PICK_GROUPS, PICK_SIDES, PICK_STARTS, answersFor, pickTemplate, placeLine, seated, type PickAnswers, type PreviewStyle } from "./templatePick";
  import type { Template, TemplateGroup } from "./templates";

  /**
   * The gallery's Help me pick view: three quick questions, then the one template they point
   * to (templatePick.ts scores it) with Use and See others. Top and Floating move Rika there
   * in the pick. The answers start from Rika's suggestion, so the first answer shown is that
   * template.
   */
  let { templates, suggested, style, disabled = false, onuse, onothers }: {
    templates: Template[]; suggested: Template; style: PreviewStyle; disabled?: boolean;
    onuse: (template: Template) => void; onothers: (group: TemplateGroup) => void;
  } = $props();

  const start = untrack(() => answersFor(suggested));
  let does = $state<string>(start.does);
  let side = $state<string>(start.side);
  let opens = $state<string>(start.start);
  const picked = $derived(pickTemplate({ does, side, start: opens } as PickAnswers, templates));
  const answer = $derived(picked && seated(picked, side as PickAnswers["side"]));
</script>

<div class="quiz">
  <div class="questions">
    <span class="question">What do you mostly do?</span>
    <Select kind="list" label="What do you mostly do?" bind:value={does} options={PICK_GROUPS.map((group) => ({ value: group.id, label: group.label }))} />
    <span class="question">Where should Rika sit?</span>
    <Select kind="list" label="Where should Rika sit?" bind:value={side} options={PICK_SIDES.map((item) => ({ value: item.id, label: item.label }))} />
    <span class="question">Open on</span>
    <Select kind="segments" label="Open on" bind:value={opens} options={PICK_STARTS.map((item) => ({ value: item.id, label: item.label }))} />
  </div>
  <div class="answer" aria-live="polite">
    {#if answer}
      {#if style !== "names"}<span class="picture"><TemplatePreview template={answer} plain={style === "blocks"} /></span>{/if}
      <span class="words"><span class="name">{answer.name}</span><span class="about">{answer.about}</span><span class="about">{placeLine(answer)}</span></span>
    {:else}
      <span class="about">No templates match the search.</span>
    {/if}
  </div>
  <div class="actions">
    {#if answer}<Button variant="solid" intent="primary" {disabled} onclick={() => onuse(answer)}>Use {answer.name}</Button>{/if}
    <Button variant="ghost" onclick={() => onothers(does as TemplateGroup)}>See others</Button>
  </div>
</div>

<style>
  .quiz {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  .questions {
    display: grid;
    grid-template-columns: auto auto;
    justify-content: start;
    align-items: center;
    gap: 10px 20px;
  }
  .question {
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .answer {
    display: grid;
    grid-template-columns: minmax(0, 240px) minmax(0, 1fr);
    align-items: center;
    gap: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--hairline);
  }
  .answer:not(:has(.picture)) {
    grid-template-columns: minmax(0, 1fr);
  }
  .words {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .name {
    font: 600 var(--fs-control) / 1.3 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .about {
    color: var(--muted);
    font-size: var(--fs-label);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  @media (max-width: 640px) {
    .questions {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }
    .question:not(:first-child) {
      margin-top: 6px;
    }
    .answer {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
