<script lang="ts">
  import Popover from "../ui/Popover.svelte";
  import Select from "../ui/Select.svelte";
  import type { HomeLook } from "./layout";
  import type { TileSystem } from "./looks/tiles/index";

  /**
   * Edit mode's Layout popover (home's bar): the tile system every widget shares (Look, while the
   * Widget looks module is on), how far apart the widgets stand, how a widget without a colour is
   * framed, how round the corners are, and Reset home. Every pick shows at once; Done saves,
   * Cancel and Undo take it back. Where Rika stands is the bar's own control.
   */
  let { look, tiles = [], onlook, onreset }: {
    look: HomeLook;
    /** The tile systems to pick from; none hides Look. */
    tiles?: readonly TileSystem[];
    onlook: (change: Partial<HomeLook>) => void;
    onreset: () => void;
  } = $props();

  let open = $state(false);
</script>

<Popover bind:open label="Layout" placement="top-start">
  {#snippet trigger(props)}
    <button type="button" class="pill" {...props}>Layout</button>
  {/snippet}
  <div class="layout">
    <div class="rows">
      {#if tiles.length}
        <span class="name" aria-hidden="true">Look</span>
        <Select label="Look" kind="list" value={look.tile} onchange={(value) => onlook({ tile: value })}
          options={tiles.map((tile) => ({ value: tile.id, label: tile.label }))} />
      {/if}
      <span class="name" aria-hidden="true">Spacing</span>
      <Select label="Spacing" kind="segments" value={look.density} onchange={(value) => onlook({ density: value as HomeLook["density"] })}
        options={[{ value: "compact", label: "Compact" }, { value: "comfortable", label: "Comfortable" }, { value: "spacious", label: "Spacious" }]} />
      <span class="name" aria-hidden="true">Frames</span>
      <Select label="Frames" kind="segments" value={look.frame} onchange={(value) => onlook({ frame: value as HomeLook["frame"] })}
        options={[{ value: "open", label: "Open" }, { value: "panel", label: "Panels" }, { value: "outline", label: "Outline" }]} />
      <span class="name" aria-hidden="true">Corners</span>
      <Select label="Corners" kind="segments" value={look.corners} onchange={(value) => onlook({ corners: value as HomeLook["corners"] })}
        options={[{ value: "square", label: "Square" }, { value: "rounded", label: "Rounded" }, { value: "round", label: "Round" }]} />
    </div>
    <div class="foot">
      <button type="button" class="text-button" title="The home a new workspace starts with; Undo brings yours back" onclick={onreset}>Reset home</button>
    </div>
  </div>
</Popover>

<style>
  .layout {
    padding: 14px 16px 10px;
  }
  .rows {
    display: grid;
    grid-template-columns: auto auto;
    align-items: center;
    gap: 10px 14px;
  }
  .name {
    color: var(--ink);
    font: 600 var(--fs-control) var(--font-ui);
    white-space: nowrap;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    margin-top: 12px;
    padding-top: 8px;
    border-top: 1px solid var(--hairline);
  }
  @media (max-width: 599.98px) {
    .rows {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }
  }
</style>
