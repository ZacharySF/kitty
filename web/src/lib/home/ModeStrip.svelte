<script lang="ts">
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import Carousel from "../ui/Carousel.svelte";
  import { COLUMNS } from "./board";
  import { isModeChord, MAX_MODES, readyModes, type HomeMode } from "./modes";
  import { homeModes } from "./modes.svelte";
  import { boardOf, piecesOf } from "./pieces";

  /**
   * Ctrl + Shift + M, and + beside the modes: every mode as a small picture of its board, then ready-made ones to add
   * and an empty one. It opens on the mode after the one in use, or, to add one, on the first ready-made. One that is
   * removed here can be added again, as it was, until the strip closes.
   */
  let { adding, onuse, onadd, onremove, onclose }: { adding: boolean; onuse: (id: string) => void; onadd: (mode: HomeMode) => void; onremove: (mode: HomeMode) => void; onclose: () => void } = $props();
  /** How many of a board's rows a picture shows: what a window does before it is scrolled. */
  const ROWS = 40;
  const list = $derived(homeModes().list);
  let removed = $state.raw<HomeMode[]>([]);
  const items = $derived.by(() => {
    const { enabled, views } = activeModules;
    const more = [...removed, ...readyModes([...list, ...removed], enabled)];
    if (list.length < MAX_MODES) more.push({ id: "", name: "New mode", cards: [] });
    return [...list.map((one) => ({ id: one.id, label: one.name, one, more: false })),
      ...more.map((one) => ({ id: `+${one.id}`, label: one.id ? `Add ${one.name}` : one.name, one, more: true }))].map((item) => {
      const pieces = piecesOf(item.one, enabled, views);
      return { ...item, pieces, places: boardOf(pieces, item.one.places) };
    });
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
    {#if !item.more && list.length > 1}<button type="button" class="icon-button" aria-label={`Remove ${item.label}`} title="Remove · Delete" onclick={() => remove(item)}><Icon name="trash" size={16} /></button>{/if}
  {/snippet}
  {#snippet card(item)}
    <span class="window" class:more={item.more}>
      {#each item.places as place, index (place.id)}
        {@const piece = item.pieces[index]}
        {@const tone = piece.kind === "card" ? piece.card.tone : piece.kind === "written" ? piece.tone : null}
        {@const note = piece.kind === "written" && piece.view === "quick-notes"}
        <span class="piece" class:note style:left={`${(place.x / COLUMNS) * 100}%`} style:top={`${(place.y / ROWS) * 100}%`} style:width={`${(place.w / COLUMNS) * 100}%`} style:height={`${(place.h / ROWS) * 100}%`}
          style:--tone={tone && `var(--tile-${tone[0]})`} style:--tone-2={tone && `var(--tile-${tone[1]})`}>
          {#if piece.kind === "ask"}<i></i>{:else}<span>{#if tone && !note}<b class="band"></b>{/if}<em>{piece.label}</em></span>{/if}
        </span>
      {/each}
      {#if item.more}<span class="plus"><Icon name="plus" size={18} /></span>{/if}
    </span>
  {/snippet}
</Carousel>

<style>
  .window {
    position: relative;
    display: block;
    background: var(--solid-void);
  }
  .more {
    border-style: dashed;
  }
  .piece {
    position: absolute;
    display: grid;
    padding: 3px;
  }
  .piece > span {
    display: block;
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: min(6px, var(--r-panel));
    background: var(--solid-panel);
  }
  .note > span {
    border-color: transparent;
    background: color-mix(in srgb, var(--tone) 24%, var(--solid-panel));
  }
  .band {
    display: block;
    height: 12px;
  }
  em {
    display: block;
    padding: 5px 7px;
    overflow: hidden;
    color: var(--ink);
    font: 500 10.5px / 1.2 var(--font-ui);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The question's field. */
  .piece i {
    place-self: center;
    width: min(56%, 100%);
    height: 20px;
    border: 1px solid var(--hairline);
    border-radius: min(6px, var(--r-panel));
    background: var(--solid-panel);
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
