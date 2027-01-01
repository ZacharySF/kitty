<script lang="ts">
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import Carousel from "../ui/Carousel.svelte";
  import { isModeChord, MAX_MODES, readyModes, tells, type HomeMode } from "./modes";
  import { homeModes } from "./modes.svelte";

  /**
   * Ctrl + Shift + M, and + beside the modes: every mode with what Home tells in it, then ready-made ones to add and one
   * without a name yet. It opens on the mode after the one in use, or, to add one, on the first ready-made. One that is
   * removed here can be added again, as it was, until the strip closes.
   */
  let { adding, onuse, onadd, onname, onremove, onclose }: {
    adding: boolean;
    onuse: (id: string) => void;
    onadd: (mode: HomeMode) => void;
    /** Its name is to be written anew. */
    onname: (id: string) => void;
    onremove: (mode: HomeMode) => void;
    onclose: () => void;
  } = $props();
  const list = $derived(homeModes().list);
  let removed = $state.raw<HomeMode[]>([]);
  const items = $derived.by(() => {
    const more = [...removed, ...readyModes([...list, ...removed], activeModules.enabled)];
    if (list.length < MAX_MODES) more.push({ id: "", name: "New mode", cards: ["todo"] });
    return [...list.map((one) => ({ id: one.id, label: one.name, one, more: false })), ...more.map((one) => ({ id: `+${one.id}`, label: one.id ? `Add ${one.name}` : one.name, one, more: true }))]
      .map((item) => ({ ...item, told: tells(item.one, activeModules.enabled) }));
  });
  function opening() {
    if (adding || list.length < 2) return Math.min(list.length, items.length - 1);
    return (list.indexOf(homeModes().mode) + 1) % list.length;
  }
  function remove(item: (typeof items)[number]) {
    if (item.more || list.length < 2) return;
    removed = [item.one, ...removed];
    onremove(item.one);
  }
</script>

<Carousel {items} start={opening()} label="Modes" chord={(event) => (isModeChord(event) ? 1 : 0)} {onclose}
  onpick={(item) => (item.more ? onadd(item.one) : onuse(item.id))} ondelete={remove}>
  {#snippet tool(item)}
    {#if !item.more}<button type="button" class="icon-button" aria-label={`Rename ${item.label}`} title="Rename" onclick={() => onname(item.id)}><Icon name="tool-pen" size={16} /></button>{/if}
    {#if !item.more && list.length > 1}<button type="button" class="icon-button" aria-label={`Remove ${item.label}`} title="Remove · Delete" onclick={() => remove(item)}><Icon name="trash" size={16} /></button>{/if}
  {/snippet}
  {#snippet card(item)}
    <span class="window" class:more={item.more}>
      <i></i>
      {#if item.told.due}<em>What is due</em>{/if}
      {#if item.told.jobs}<em>New jobs</em>{/if}
      {#if item.more}<span class="plus"><Icon name="plus" size={18} /></span>{/if}
    </span>
  {/snippet}
</Carousel>

<style>
  /* Home, small: the caret at its left third, and under it what it tells. */
  .window {
    position: relative;
    display: block;
    padding: 21% 12px 0 33.3%;
    background: var(--solid-void);
    color: var(--muted);
    text-align: left;
  }
  .more {
    border-style: dashed;
  }
  i {
    display: block;
    width: 2px;
    height: 20px;
    margin-bottom: 10px;
    background: var(--ink);
  }
  em {
    display: block;
    font: 400 var(--fs-label) / 1.7 var(--font-ui);
  }
  .plus {
    position: absolute;
    right: 10px;
    bottom: 10px;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-control);
    background: var(--accent);
    color: var(--on-accent);
  }
</style>
