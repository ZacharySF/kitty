<script lang="ts">
  import { Badge, Button } from "@nunera/bracket";
  import TemplatePreview from "./TemplatePreview.svelte";
  import { placeLine, usesLine, type PreviewStyle } from "./templatePick";
  import { TEMPLATE_GROUPS, type Template, type TemplateId } from "./templates";

  /**
   * The gallery's List view: the shown templates' names by group in one listbox (arrows,
   * Home/End and type-ahead choose, Enter uses), one big preview of the chosen one beside it
   * with what it uses and where Rika stands, and its Use button.
   */
  let { templates, selected = $bindable(), suggested = "", style, disabled = false, onuse }: {
    templates: Template[]; selected: TemplateId; suggested?: TemplateId; style: PreviewStyle; disabled?: boolean; onuse: (template: Template) => void;
  } = $props();

  const uid = $props.id();
  let listbox = $state<HTMLElement>();
  /** By group in the library's group order, each group's templates in the order shown. */
  const groups = $derived(TEMPLATE_GROUPS.map((group) => ({ ...group, items: templates.filter((item) => item.group === group.id) })).filter((group) => group.items.length));
  const order = $derived(groups.flatMap((group) => group.items));
  const chosen = $derived(order.find((item) => item.id === selected) ?? order[0]);
  const optionId = (id: TemplateId) => `${uid}-${id}`;

  let typed = "";
  let typedAt = 0;
  function choose(template: Template) {
    selected = template.id;
    queueMicrotask(() => listbox?.querySelector(`#${CSS.escape(optionId(template.id))}`)?.scrollIntoView({ block: "nearest" }));
  }
  function key(event: KeyboardEvent) {
    const index = order.findIndex((item) => item.id === chosen?.id);
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
    if (event.key === "Enter") {
      if (chosen && !disabled) onuse(chosen);
    } else if (event.key in steps) choose(order[Math.max(0, Math.min(order.length - 1, index + steps[event.key]))]);
    else if (event.key === "Home" || event.key === "End") choose(order[event.key === "Home" ? 0 : order.length - 1]);
    else if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      typed = now - typedAt < 600 ? typed + event.key.toLowerCase() : event.key.toLowerCase();
      typedAt = now;
      // A repeated first letter steps through the names that start with it.
      const from = typed.length === 1 ? index + 1 : index;
      const match = [...order.slice(from), ...order.slice(0, from)].find((item) => item.name.toLowerCase().startsWith(typed));
      if (match) choose(match);
    } else return;
    event.preventDefault();
  }
</script>

<div class="split">
  <div class="names" role="listbox" tabindex="0" aria-label="Templates" aria-activedescendant={chosen ? optionId(chosen.id) : undefined}
    bind:this={listbox} onkeydown={key}>
    {#each groups as group (group.id)}
      <div role="group" aria-labelledby={`${uid}-group-${group.id}`}>
        <span class="group-name" id={`${uid}-group-${group.id}`} role="presentation">{group.label}</span>
        {#each group.items as template (template.id)}
          <!-- Options take no focus: the listbox holds it and names the active one. -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
          <div role="option" id={optionId(template.id)} class="option" data-template={template.id} aria-selected={template.id === chosen?.id}
            onclick={() => choose(template)} ondblclick={() => { if (!disabled) onuse(template); }}>{template.name}</div>
        {/each}
      </div>
    {/each}
  </div>
  {#if chosen}
    <div class="big">
      {#if style !== "names"}<TemplatePreview template={chosen} plain={style === "blocks"} />{/if}
      <span class="name">{chosen.name}{#if chosen.id === suggested}<Badge class="suggested" label="Suggested" size="sm" />{/if}</span>
      <span class="about">{chosen.about}</span>
      <span class="about">{usesLine(chosen)}</span>
      <span class="about">{placeLine(chosen)}</span>
      <div class="use"><Button variant="solid" intent="primary" {disabled} onclick={() => onuse(chosen)}>Use {chosen.name}</Button></div>
    </div>
  {/if}
</div>

<style>
  /* One surface: the names and the chosen template side by side, a hairline between them. */
  .split {
    --list-h: min(52dvh, 460px);
    display: grid;
    grid-template-columns: minmax(150px, 220px) minmax(0, 1fr);
    gap: 20px;
    min-width: 0;
  }
  /* The overlays' glass (styles.css) is for a popup listbox; this one sits in the page. */
  :global(:root body) .names[role="listbox"] {
    display: grid;
    align-content: start;
    gap: 1px;
    max-height: var(--list-h);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 2px;
    border: 0;
    border-radius: var(--r-item);
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    animation: none;
  }
  .group-name {
    display: block;
    padding: 10px 8px 4px;
    color: var(--muted);
    font: 600 var(--fs-label) / 1.3 var(--font-ui);
  }
  .names > div:first-child .group-name {
    padding-top: 2px;
  }
  .option {
    display: flex;
    align-items: center;
    min-height: var(--control-h);
    padding: 0 8px;
    border-radius: var(--r-item);
    font-size: var(--fs-control);
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .option:hover {
    background: var(--wash);
  }
  .option[aria-selected="true"] {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    color: var(--ink);
  }
  .names:focus-visible .option[aria-selected="true"] {
    box-shadow: inset 0 0 0 1px var(--ink);
  }
  .big {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
    padding-left: 20px;
    border-left: 1px solid var(--hairline);
  }
  /* As tall as the names leave room for under it (its words and Use), never wider than the pane. */
  .big :global(.preview) {
    --preview-h: max(120px, calc(var(--list-h) - 170px));
    width: min(100%, calc(var(--preview-h) * 1.6));
    margin-bottom: 6px;
    border: 0;
    font-size: 11px;
  }
  .name {
    font: 600 var(--fs-control) / 1.3 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .name :global(.suggested) {
    margin-left: 6px;
    vertical-align: 1px;
  }
  .about {
    color: var(--muted);
    font-size: var(--fs-label);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .use {
    margin-top: 8px;
  }
  @media (max-width: 640px) {
    .split {
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
    }
    :global(:root body) .names[role="listbox"] {
      max-height: 168px;
    }
    .big {
      padding: 14px 0 0;
      border-left: 0;
      border-top: 1px solid var(--hairline);
    }
  }
</style>
