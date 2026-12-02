<script lang="ts">
  import { Badge } from "@nunera/bracket";
  import { buildStore, setPreferences } from "../build.svelte";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import Select from "../ui/Select.svelte";
  import TemplateCarousel from "./TemplateCarousel.svelte";
  import TemplateList from "./TemplateList.svelte";
  import TemplatePreview from "./TemplatePreview.svelte";
  import { GALLERY_VIEWS, PREVIEW_STYLES, featuredTemplates, searchTemplates, type GalleryView } from "./templatePick";
  import TemplateQuiz from "./TemplateQuiz.svelte";
  import { TEMPLATES, TEMPLATE_GROUPS, templatesIn, type Template, type TemplateGroup, type TemplateId } from "./templates";

  /**
   * The template library, in four views the build remembers (`ui.home.template_view`): a Grid
   * of preview cards (one radio group with a roving tab stop: arrows choose, Enter or a double
   * click uses), a List of names beside one big preview, a Carousel, or Help me pick's three
   * questions. A search field and the group pills (Featured among them) narrow every view;
   * Escape in the field clears it. ⋯ sets how a template is drawn (`ui.home.template_preview`).
   * The owner's primary button uses `selected`; the `suggested` template is marked, and leads
   * under All.
   */
  let { selected = $bindable(), suggested = "", disabled = false, onuse }: {
    selected: TemplateId; suggested?: TemplateId; disabled?: boolean; onuse: (template: Template) => void;
  } = $props();

  type Filter = "all" | "featured" | TemplateGroup;
  const uid = $props.id();
  let group = $state<Filter>("all");
  let query = $state("");
  let grid = $state<HTMLElement>();
  const view = $derived(buildStore.build.ui.home.template_view);
  const style = $derived(buildStore.build.ui.home.template_preview);
  const lead = $derived(TEMPLATES.find((item) => item.id === suggested));

  function listOf(id: Filter, search: string): Template[] {
    const base = id === "featured" ? featuredTemplates() : id !== "all" ? templatesIn(id)
      : lead ? [lead, ...TEMPLATES.filter((item) => item !== lead)] : TEMPLATES;
    return searchTemplates(base, search);
  }
  const list = $derived(listOf(group, query));
  /** The card Tab lands on: the chosen one when it is shown, else the first. */
  const stop = $derived(list.some((item) => item.id === selected) ? selected : list[0]?.id);

  /** Keeps the choice among the shown templates, so the owner's Use names one you can see. */
  function narrow(id: Filter, search: string) {
    group = id;
    query = search;
    const shown = listOf(id, search);
    if (shown.length && !shown.some((item) => item.id === selected)) selected = shown[0].id;
  }
  function searchKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || !query) return;
    // Clearing the search is all Escape does here; the dialog stays open.
    event.preventDefault();
    event.stopPropagation();
    narrow(group, "");
  }
  const show = (next: GalleryView) => void setPreferences({ ui: { home: { template_view: next } } });
  /** Help me pick's See others: the grid, on the answered group. */
  function others(topic: TemplateGroup) {
    narrow(topic, query);
    show("grid");
  }

  function move(event: KeyboardEvent) {
    const index = list.findIndex((item) => item.id === (event.target as HTMLElement).dataset.template);
    if (index < 0) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!disabled) onuse(list[index]);
      return;
    }
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 1;
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    else if (event.key in steps) next = Math.max(0, Math.min(list.length - 1, index + steps[event.key]));
    else return;
    event.preventDefault();
    selected = list[next].id;
    grid?.querySelector<HTMLElement>(`[data-template="${list[next].id}"]`)?.focus();
  }
</script>

<div class="gallery">
  <div class="bar">
    <input type="search" class="search" aria-label="Search templates" placeholder="Search templates" autocomplete="off" spellcheck="false"
      value={query} oninput={(event) => narrow(group, event.currentTarget.value)} onkeydown={searchKey} />
    <Select kind="segments" label="Template view" value={view} options={GALLERY_VIEWS.map((item) => ({ value: item.id, label: item.label }))}
      onchange={(next) => show(next as GalleryView)} />
    <OverflowMenu label="Preview style" items={PREVIEW_STYLES.map((item) => ({
      label: item.label, checked: item.id === style, onselect: () => void setPreferences({ ui: { home: { template_preview: item.id } } }),
    }))} />
  </div>
  {#if view !== "pick"}
    <div class="groups" role="group" aria-label="Template groups">
      <button type="button" class="pill" aria-pressed={group === "all"} onclick={() => narrow("all", query)}>All</button>
      <button type="button" class="pill" aria-pressed={group === "featured"} onclick={() => narrow("featured", query)}>Featured</button>
      {#each TEMPLATE_GROUPS as item (item.id)}
        <button type="button" class="pill" aria-pressed={group === item.id} onclick={() => narrow(item.id, query)}>{item.label}</button>
      {/each}
    </div>
  {/if}
  {#if view === "pick"}
    {#key lead}
      <TemplateQuiz templates={searchTemplates(TEMPLATES, query)} suggested={lead ?? TEMPLATES[0]} {style} {disabled} {onuse} onothers={others} />
    {/key}
  {:else if !list.length}
    <p class="empty" role="status">No templates match “{query.trim()}”.</p>
  {:else if view === "list"}
    <TemplateList templates={list} bind:selected {suggested} {style} {disabled} {onuse} />
  {:else if view === "carousel"}
    <TemplateCarousel templates={list} bind:selected {suggested} {style} {disabled} {onuse} />
  {:else}
    <!-- Each radio is a focus stop (roving tabindex); the group only routes the arrow keys. -->
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="grid" class:names={style === "names"} role="radiogroup" aria-label="Templates" bind:this={grid} onkeydown={move}>
      {#each list as template (template.id)}
        <button type="button" role="radio" class="card" data-template={template.id} aria-checked={template.id === selected}
          tabindex={template.id === stop ? 0 : -1} aria-labelledby={`${uid}-${template.id}`} aria-describedby={`${uid}-${template.id}-about`}
          onclick={() => (selected = template.id)} ondblclick={() => { if (!disabled) onuse(template); }}>
          {#if style !== "names"}<TemplatePreview {template} plain={style === "blocks"} />{/if}
          <span class="name" id={`${uid}-${template.id}`}>{template.name}</span>
          <span class="about" id={`${uid}-${template.id}-about`}>{template.about}{#if template.id === suggested}<Badge class="suggested" label="Suggested" size="sm" />{/if}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .gallery {
    display: grid;
    gap: 12px;
    min-width: 0;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .search {
    flex: 1 1 180px;
    min-width: 0;
  }
  .groups {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  /* The module question's pills: a hairline outline, filled when pressed. */
  :global(:root body) .groups .pill {
    border: 1px solid var(--border);
    background: transparent;
  }
  :global(:root body) .groups .pill[aria-pressed="true"] {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--solid-void, #141414);
  }
  .empty {
    margin: 0;
    padding: 18px 0;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 140px), 1fr));
    align-content: start;
    gap: 14px 12px;
    max-height: min(52dvh, 520px);
    overflow-y: auto;
    overscroll-behavior: contain;
    /* Room for the focus ring inside the scroller. */
    padding: 4px;
    margin: -4px;
  }
  /* Names only: no picture, so more fit a row; the chosen one is outlined instead. */
  .grid.names {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
    gap: 6px 12px;
  }
  .card {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: var(--r-item);
    background: none;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .names .card {
    gap: 2px;
    padding: 8px 10px;
  }
  .names .card:hover {
    background: var(--wash);
  }
  .names .card[aria-checked="true"] {
    box-shadow: inset 0 0 0 1px var(--ink);
  }
  .card :global(.preview) {
    margin-bottom: 2px;
  }
  .card:hover :global(.preview) {
    border-color: var(--border);
  }
  .card[aria-checked="true"] :global(.preview) {
    border-color: var(--ink);
    box-shadow: 0 0 0 1px var(--ink);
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
  .about :global(.suggested) {
    margin-left: 6px;
    vertical-align: 1px;
  }
</style>
