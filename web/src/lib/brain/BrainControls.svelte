<script lang="ts">
  import Icon from "../Icon.svelte";
  import Select from "../ui/Select.svelte";
  import type { BrainGroup } from "./brainLayout";
  import { BRAIN_GROUPINGS, BRAIN_LABELS, BRAIN_LAYOUTS, type BrainView } from "./brainSettings";

  /** The Brain's View panel, down the stage's right side: how it is laid out, grouped, named, turned and coloured. */
  let { id, view, reducedMotion, colours, swatches, picked, onrecolour, onchange, onreset, onclose }: {
    id: string;
    view: BrainView;
    reducedMotion: boolean;
    /** The legend's groups, whose colours can be changed. */
    colours: BrainGroup[];
    /** Theme colours offered in the picker. */
    swatches: string[];
    /** Group keys the user has recoloured. */
    picked: Record<string, string>;
    onrecolour: (key: string, hex: string | null) => void;
    onchange: (next: BrainView) => void;
    onreset: () => void;
    onclose: () => void;
  } = $props();

  /** The group whose colour picker is open. */
  let editing = $state<string | null>(null);
  const set = (patch: Partial<BrainView>) => onchange({ ...view, ...patch });
</script>

{#snippet choices<T extends string>(label: string, options: { id: T; label: string }[], value: T, choose: (id: T) => void)}
  <div class="choice">
    <span>{label}</span>
    <Select {label} kind="segments" {value} options={options.map((option) => ({ value: option.id, label: option.label }))} onchange={(next) => choose(next as T)} />
  </div>
{/snippet}

<aside {id} class="brain-view" aria-label="Brain view">
  <header>
    <h2>View</h2>
    <button type="button" class="icon-button" aria-label="Close" onclick={onclose}><Icon name="close" size={15} /></button>
  </header>
  {@render choices("Layout", BRAIN_LAYOUTS, view.layout, (layout) => set({ layout }))}
  {@render choices("Group by", BRAIN_GROUPINGS, view.groupBy, (groupBy) => set({ groupBy }))}
  {@render choices("Labels", BRAIN_LABELS, view.labels, (labels) => set({ labels }))}
  <label class="choice">
    <span>Turning</span>
    <input type="checkbox" checked={view.turning && !reducedMotion} disabled={reducedMotion} title={reducedMotion ? "Your system asks for reduced motion" : undefined}
      onchange={(event) => set({ turning: event.currentTarget.checked })} />
  </label>
  <h3>Colours</h3>
  <ul aria-label="Colours">
    {#each colours as group (group.key)}
      <li>
        <button type="button" class="colour" aria-label={`Colour of ${group.label}`} aria-expanded={editing === group.key} onclick={() => (editing = editing === group.key ? null : group.key)}><i
          style:background={group.hex}></i><span>{group.label}</span></button>
        {#if editing === group.key}
          <div class="picker" role="group" aria-label={`Pick a colour for ${group.label}`}>
            {#each swatches as swatch}
              <button type="button" aria-label={swatch} aria-pressed={group.hex === swatch} style:background={swatch} onclick={() => onrecolour(group.key, swatch)}></button>
            {/each}
            <input type="color" aria-label="Another colour" title="Another colour" value={group.hex} oninput={(event) => onrecolour(group.key, event.currentTarget.value)} />
            {#if picked[group.key]}<button type="button" class="text-button" onclick={() => onrecolour(group.key, null)}>Use the theme's</button>{/if}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
  <button type="button" class="button reset" onclick={() => { editing = null; onreset(); }}>Reset</button>
</aside>

<style>
  .brain-view {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 5;
    display: flex;
    flex-direction: column;
    width: 312px;
    padding: 10px 18px 18px;
    overflow-y: auto;
    border-left: 1px solid var(--hairline);
    background: var(--solid-panel);
    font-size: var(--fs-control);
  }
  .brain-view > * {
    flex: none;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-right: -8px;
  }
  h2,
  h3 {
    margin: 0;
  }
  h3 {
    padding: 18px 0 6px;
  }
  .choice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 46px;
    border-bottom: 1px solid var(--hairline);
  }
  .choice span {
    white-space: nowrap;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .colour {
    display: flex;
    align-items: center;
    gap: 10px;
    width: calc(100% + 16px);
    min-height: 30px;
    margin-inline: -8px;
    padding: 0 8px;
    border-radius: var(--r-item);
    background: none;
    color: var(--muted);
    text-align: left;
  }
  .colour:is(:hover, [aria-expanded="true"]) {
    background: var(--wash);
    color: var(--ink);
  }
  .colour i {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: min(3px, var(--r-panel));
  }
  .colour span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 0 12px 20px;
  }
  .picker > :is(button:not(.text-button), input) {
    width: 30px;
    height: 30px;
    padding: 0;
    border: 1px solid var(--hairline);
    border-radius: var(--r-chip);
    cursor: pointer;
  }
  .picker input {
    background: none;
  }
  .picker button[aria-pressed="true"] {
    outline: 2px solid var(--ink);
    outline-offset: 1px;
  }
  .picker .text-button {
    flex-basis: 100%;
  }
  .reset {
    align-self: start;
    margin-top: 18px;
  }
  /* On a phone it comes up from the foot, and the Brain moves above it (BrainStage). */
  @media (max-width: 760px) {
    .brain-view {
      inset: auto 0 0;
      width: auto;
      height: 58%;
      border-top: 1px solid var(--hairline);
      border-left: 0;
    }
  }
</style>
