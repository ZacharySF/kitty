<script lang="ts">
  import Icon from "./Icon.svelte";

  /**
   * Ctrl + O: every open tab as a card. Arrow keys walk the cards, 1–9 pick one, Enter or a click opens it, and Escape
   * (or a click beside them) leaves things as they were.
   */
  type Tab = { id: string; label: string; icon: string };
  let { tabs, activeId, onselect, onclose }: {
    tabs: Tab[];
    activeId: string;
    onselect: (id: string) => void;
    onclose: () => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  $effect(() => {
    const node = dialog;
    if (!node) return;
    node.showModal();
    node.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus();
    return () => node.close();
  });

  function cards() {
    return [...(dialog?.querySelectorAll<HTMLButtonElement>("[data-tab-card]") ?? [])];
  }
  function key(event: KeyboardEvent) {
    const all = cards();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      all[(Math.max(0, at) + step + all.length) % all.length]?.focus();
    } else if (/^[1-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const tab = tabs[Number(event.key) - 1];
      if (tab) { event.preventDefault(); onselect(tab.id); }
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
      // The chord that opened it closes it.
      event.preventDefault();
      onclose();
    }
  }
</script>

<dialog bind:this={dialog} class="tab-overview" aria-label="Open tabs" oncancel={(event) => { event.preventDefault(); onclose(); }} onclick={(event) => { if (event.target === dialog) onclose(); }} onkeydown={key}>
  <header><h2>Open tabs</h2></header>
  <div class="cards">
    {#each tabs as tab, index (tab.id)}
      <button type="button" class="card choice" data-tab-card aria-current={tab.id === activeId ? "page" : undefined} aria-label={`Go to ${tab.label}`} onclick={() => onselect(tab.id)}>
        <Icon name={tab.icon} size={26} />
        <span class="name">{tab.label}</span>
        {#if index < 9}<span class="number" aria-hidden="true">{index + 1}</span>{/if}
      </button>
    {/each}
  </div>
</dialog>

<style>
  :global(:root body) dialog.tab-overview {
    width: fit-content;
    min-width: min(420px, calc(100vw - 24px));
    max-width: min(760px, calc(100vw - 24px));
    padding: 18px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(170px, 36vw), 1fr));
    gap: var(--gap);
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    gap: 34px;
    min-width: min(170px, 36vw);
    padding: 14px;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1.3 var(--font-ui);
    text-align: left;
  }
  .card:is(:hover, :focus-visible, [aria-current="page"]) {
    color: var(--ink);
  }
  .card:is(:hover, :focus-visible) {
    background: var(--wash);
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .number {
    position: absolute;
    top: 12px;
    right: 14px;
    color: var(--subtle);
    font-size: var(--fs-label);
  }
</style>
