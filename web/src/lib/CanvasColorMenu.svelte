<script lang="ts" module>
  /** The fixed canvas palette : stored colours are literal hex so drawings never change. */
  export const CANVAS_COLORS = [
    { name: "Paper", value: "#f4f1fa" }, { name: "Graphite", value: "#25212d" },
    { name: "Lavender", value: "#beafea" }, { name: "Violet", value: "#9a7ddd" },
    { name: "Blue", value: "#88b8ef" }, { name: "Teal", value: "#80c5c0" },
    { name: "Sage", value: "#a9c5aa" }, { name: "Yellow", value: "#fff2a8" },
    { name: "Peach", value: "#d9b28c" }, { name: "Orange", value: "#eda478" },
    { name: "Rose", value: "#e99eb4" }, { name: "Red", value: "#ef858f" },
  ];
  const RECENT_KEY = "kitty.ink.recent";
  const RECENT_COUNT = 5;
  const hex = /^#[0-9a-f]{6}$/i;
  // Until five colours have been picked, the row is topped up from the palette.
  const STARTERS = ["#f4f1fa", "#beafea", "#88b8ef", "#80c5c0", "#e99eb4"];
  function saved(): string[] {
    try {
      const value = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && hex.test(item)).map(item => item.toLowerCase()) : [];
    } catch {
      return [];
    }
  }
  // One recents list for every picker (ink, fill, card), persisted across sessions.
  let recent = $state<string[]>(saved());
  function remember(color: string) {
    recent = [color, ...recent.filter(item => item !== color)].slice(0, RECENT_COUNT);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* optional preference */ }
  }
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";

  /**
   * A row of swatches with the last five colours used; + opens all twelve
   * named colours and a hex field. `placement` says where the palette opens.
   */
  let { label, value = $bindable("#f4f1fa"), placement = "up" }: { label: string; value?: string; placement?: "up" | "down" | "inline" } = $props();
  let open = $state(false), plus = $state<HTMLButtonElement>(), root = $state<HTMLDivElement>();
  const row = $derived([...new Set([...recent, ...STARTERS])].slice(0, RECENT_COUNT));
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const nameOf = (color: string) => CANVAS_COLORS.find(item => same(item.value, color))?.name ?? color;
  function pick(color: string) {
    if (!hex.test(color)) return;
    value = color.toLowerCase();
    remember(value);
    close();
  }
  function close() {
    if (!open) return;
    open = false;
    plus?.focus();
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
</script>

<svelte:window onpointerdown={event => { if (open && event.target instanceof Node && !root?.contains(event.target)) open = false; }} />
<div class="color-row" class:inline={placement === "inline"} bind:this={root} role="group" aria-label={`${label} colours`}>
  {#each row as color (color)}
    <button type="button" class="dot" style:--dot={color} aria-label={`${label}: ${nameOf(color)}`} aria-pressed={same(value, color)} title={nameOf(color)} onclick={() => value = color}></button>
  {/each}
  <button bind:this={plus} type="button" class="dot plus" aria-label={`All ${label.toLowerCase()} colours`} aria-expanded={open} title="All colours" onclick={() => open = !open} onkeydown={escape}><Icon name="plus" size={13}/></button>
  {#if open}
    <div class={`palette ${placement}`} role="dialog" tabindex="-1" aria-label={`${label} palette`} onkeydown={escape}>
      <div class="named">
        {#each CANVAS_COLORS as color (color.value)}
          <button type="button" aria-label={`${label}: ${color.name}`} aria-pressed={same(value, color.value)} onclick={() => pick(color.value)}><span class="dot" style:--dot={color.value}></span><small>{color.name}</small></button>
        {/each}
      </div>
      <label class="hex">Hex<input aria-label={`${label} hex`} type="text" value={value} maxlength="7" spellcheck="false" onchange={event => pick(event.currentTarget.value.trim())}/></label>
    </div>
  {/if}
</div>

<style>
  .color-row { position: relative; display: flex; align-items: center; gap: 1px; }
  .color-row.inline { flex-wrap: wrap; padding: 0 5px; }
  .dot { display: grid; flex: none; place-items: center; width: 26px; height: 30px; padding: 0; background: none; color: var(--muted); }
  .dot:not(.plus)::before { content: ""; width: 16px; height: 16px; border-radius: var(--r-chip); background: var(--dot); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 20%, transparent); }
  .dot[aria-pressed="true"]::before { outline: 1.5px solid var(--ink); outline-offset: 2px; }
  .dot.plus:is(:hover, [aria-expanded="true"]) { color: var(--ink); }
  .palette { left: 50%; z-index: 6; display: grid; gap: 8px; width: 264px; }
  :global(:root body) .palette { position: absolute; padding: 10px; background: var(--solid-panel); }
  .palette.up { bottom: calc(100% + 12px); transform: translateX(-50%); }
  .palette.down { top: calc(100% + 8px); right: 0; left: auto; }
  :global(:root body) .palette.inline { position: static; flex-basis: 100%; width: 100%; padding: 6px 0 0; border: 0; border-radius: 0; background: none; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }
  .named { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px; }
  .named button { display: grid; justify-items: center; padding: 2px 0 6px; border-radius: var(--r-item); background: none; color: var(--muted); }
  .named button:is(:hover, [aria-pressed="true"]) { background: var(--wash); color: var(--ink); }
  .named small { font-size: var(--fs-chrome); }
  .hex { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--muted); font-size: var(--fs-label); }
  .hex input { width: 104px; }
</style>
