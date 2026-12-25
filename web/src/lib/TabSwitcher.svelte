<script lang="ts">
  import { tick } from "svelte";
  import BrandMark from "./BrandMark.svelte";
  import Icon from "./Icon.svelte";
  import StatusDot from "./ui/StatusDot.svelte";
  import type { SaveStatus } from "./workspaceContext.svelte";

  /**
   * The rika! logo, at the sidebar's top, is the tab control: pressing it lists the open tabs to
   * switch, close or add to. With more than one open, their count sits on the mark. `status` is the
   * view's save state (Q3), drawn as a dot beside the tab's name.
   */
  type Tab = { id: string; label: string; icon: string; status: SaveStatus | null };
  let { tabs, activeId, word = true, onselect, onclose, onnew }: {
    tabs: Tab[];
    activeId: string;
    /** The name beside the mark; the folded sidebar shows the mark alone. */
    word?: boolean;
    onselect: (id: string) => void;
    onclose: (id: string) => void;
    onnew: () => void;
  } = $props();
  let open = $state(false);
  let root: HTMLDivElement | undefined = $state();
  let trigger: HTMLButtonElement | undefined = $state();

  export function close(restoreFocus = true) {
    if (!open) return;
    open = false;
    if (restoreFocus) trigger?.focus();
  }
  async function toggle() {
    open = !open;
    if (!open) return;
    await tick();
    root?.querySelector<HTMLButtonElement>(".tab-row[aria-current] .tab-pick")?.focus();
  }
  function items() {
    return [...(root?.querySelectorAll<HTMLButtonElement>(".tab-list button, .tab-actions button") ?? [])];
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const all = items().filter(item => !item.classList.contains("tab-close"));
    if (!all.length) return;
    event.preventDefault();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? all.length - 1
      : (at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length;
    all[next].focus();
  }
  function pick(id: string) {
    close(false);
    onselect(id);
  }
  /** Closes a tab and keeps focus in the list, on the tab that took its place. */
  async function drop(id: string) {
    const at = tabs.findIndex((tab) => tab.id === id);
    onclose(id);
    await tick();
    const rows = root?.querySelectorAll<HTMLButtonElement>(".tab-pick");
    rows?.[Math.min(at, rows.length - 1)]?.focus();
  }
</script>

<svelte:window onpointerdown={event => { if (open && !root?.contains(event.target as Node)) close(false); }} />
<div class="tab-switcher" bind:this={root} onkeydown={key} role="presentation">
  <button bind:this={trigger} class="wordmark" aria-haspopup="dialog" aria-expanded={open}
    aria-label={tabs.length > 1 ? `Tabs, ${tabs.length} open` : "Tabs"} title="Tabs · Ctrl Tab switches, Ctrl O shows all"
    onclick={() => void toggle()}>
    <span class="brand-mark" aria-hidden="true"><BrandMark size={24} /></span>
    {#if tabs.length > 1}<span class="tab-count" aria-hidden="true">{tabs.length}</span>{/if}
    {#if word}<span class="word" aria-hidden="true">rika<span class="brand-dot">!</span></span>{/if}
  </button>
  {#if open}
    <div class="tab-popup" role="dialog" aria-label="Open tabs">
      <ul class="tab-list">
        {#each tabs as tab (tab.id)}
          <li class="tab-row" aria-current={tab.id === activeId ? "page" : undefined}>
            <button class="tab-pick" id={`workspace-tab-${tab.id}`} onclick={() => pick(tab.id)}
              ><Icon name={tab.icon} size={16} /><span class="tab-name">{tab.label}</span>{#if tab.status}<StatusDot state={tab.status.state} detail={tab.status.detail} />{/if}</button>
            <button class="tab-close" aria-label={`Close ${tab.label} tab`} title="Close tab · Ctrl W" onclick={() => void drop(tab.id)}><Icon name="close" size={14} /></button>
          </li>
        {/each}
      </ul>
      <div class="tab-actions">
        <button onclick={() => { close(false); onnew(); }}><Icon name="plus" size={16} /><span>New tab</span><kbd>Ctrl T</kbd></button>
      </div>
    </div>
  {/if}
</div>

<style>
  .tab-switcher {
    position: relative;
    display: inline-flex;
  }
  .wordmark {
    position: relative;
    display: flex;
    align-items: center;
    gap: 9px;
    height: 34px;
    padding: 0 8px 0 5px;
    border-radius: var(--r-control);
    background: none;
    font: 600 20px/1 var(--font-wordmark);
  }
  .wordmark:is(:hover, [aria-expanded="true"]) {
    background: var(--wash);
  }
  .brand-mark {
    display: grid;
    place-items: center;
    color: var(--solid-void);
  }
  .brand-dot {
    color: var(--accent);
  }
  /* On the mark's corner: the mark clips what it holds, so the count sits beside it in the button. */
  .tab-count {
    position: absolute;
    top: -1px;
    left: 20px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: min(5px, var(--r-panel));
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--solid-panel);
    color: var(--on-accent);
    font: 600 10.5px/16px var(--font-ui);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  :global(:root body) .tab-popup {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 60;
    width: 290px;
    max-height: min(70vh, 560px);
    padding: 6px;
    overflow: auto;
    font-size: var(--fs-control);
  }
  .tab-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tab-row {
    display: flex;
    align-items: center;
    border-radius: var(--r-item);
    color: var(--muted);
  }
  .tab-row[aria-current] {
    background: var(--wash);
    color: var(--ink);
  }
  .tab-row:hover {
    color: var(--ink);
  }
  .tab-popup button {
    background: none;
    color: inherit;
  }
  .tab-pick,
  .tab-actions button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
    min-height: 34px;
    padding: 0 10px;
    border-radius: var(--r-item);
    text-align: left;
  }
  .tab-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tab-close {
    display: grid;
    place-items: center;
    flex: none;
    width: 28px;
    height: 28px;
    margin-right: 3px;
    opacity: 0.6;
  }
  .tab-close:hover {
    opacity: 1;
  }
  .tab-actions {
    margin-top: 5px;
    padding-top: 5px;
    border-top: 1px solid var(--hairline);
  }
  .tab-actions button:is(:hover, :focus-visible) {
    background: var(--wash);
    color: var(--ink);
  }
  .tab-actions kbd {
    margin-left: auto;
  }
</style>
