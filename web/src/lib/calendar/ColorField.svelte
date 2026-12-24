<script lang="ts">
  import Select from "../ui/Select.svelte";
  import { PALETTE, cssColor, isSlot, subjectOf, type Subject } from "./palette";

  /**
   * Study subject plus colour for a calendar or an event. A linked subject (its own, or `inherited` from the
   * event's calendar) sets the colour, so there is none to pick; otherwise a row of the theme's colours.
   */
  let { subjects, subject = $bindable(), color = $bindable(), inherited = null }: {
    subjects: Subject[];
    subject: number | null | undefined;
    color: string | null | undefined;
    /** Events only: the calendar's paint, offered as the "Calendar colour" default. */
    inherited?: { color: string; subject: Subject | null; name: string } | null;
  } = $props();
  const own = $derived(subjectOf({ subject_id: subject }, subjects));
  const linked = $derived(own ?? inherited?.subject ?? null);
</script>

{#snippet swatch(value: string, name: string, checked: boolean, pick: () => void)}
  <button type="button" role="radio" class="swatch" style:--sw={value} aria-checked={checked} aria-label={name} title={name} onclick={pick}></button>
{/snippet}

{#if subjects.length}
  <div class="field"><span>Subject</span>
    <Select label="Study subject" kind="list" value={own ? String(own.id) : ""}
      onchange={(value) => (subject = value ? Number(value) : null)}
      options={[{ value: "", label: inherited?.subject ? `${inherited.subject.name}, from ${inherited.name}` : "No subject", color: inherited?.subject?.color },
        ...subjects.map((item) => ({ value: String(item.id), label: item.name, color: item.color }))]} />
  </div>
{/if}
{#if !linked}
  <div class="field"><span>Colour</span>
    <div class="swatches" role="radiogroup" aria-label="Colour">
      {#if inherited}{@render swatch(inherited.color, "Calendar colour", !color, () => (color = null))}<i></i>{/if}
      {#each PALETTE as slot, index (slot)}
        {@render swatch(cssColor(slot), `Theme colour ${index + 1}`, color === slot, () => (color = slot))}
      {/each}
      {#if color && !isSlot(color)}{@render swatch(color, `Custom colour ${color}`, true, () => {})}{/if}
    </div>
  </div>
{/if}

<style>
  .field {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .field :global(.select-trigger) {
    width: 100%;
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
  }
  /* A 30px target around the colour's square. */
  .swatch {
    display: grid;
    place-items: center;
    width: var(--control-h);
    height: var(--control-h);
    padding: 0;
    border-radius: var(--r-control);
    background: none;
  }
  .swatch::before {
    content: "";
    width: 18px;
    height: 18px;
    border-radius: min(5px, var(--r-panel));
    background: var(--sw);
  }
  .swatch:hover {
    background: var(--wash);
  }
  .swatch[aria-checked="true"] {
    box-shadow: inset 0 0 0 1.5px var(--ink);
  }
  /* The calendar's own colour stands apart from the picks. */
  i {
    width: 1px;
    height: 18px;
    margin: 0 6px;
    background: var(--hairline);
  }
</style>
