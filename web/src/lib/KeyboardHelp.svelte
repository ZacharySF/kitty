<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import { shortcutsFor } from "./workspace";

  /** `?`: every shortcut of the modules that are on. */
  let { enabled, onclose }: { enabled: readonly string[]; onclose: () => void } = $props();
  const groups = $derived(shortcutsFor(enabled));
  let dialog: HTMLDialogElement;
  let list: HTMLElement;
  onMount(() => {
    dialog.showModal();
    // The arrow and page keys scroll it at once.
    list.focus();
  });
</script>

<dialog bind:this={dialog} class="shortcuts" aria-labelledby="shortcuts-title" oncancel={onclose} onclick={(event) => { if (event.target === dialog) onclose(); }}>
  <header>
    <h2 id="shortcuts-title">Shortcuts</h2>
    <button type="button" class="icon-button" onclick={onclose} aria-label="Close"><Icon name="close" size={16} /></button>
  </header>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling region the keyboard can scroll) -->
  <div class="list" bind:this={list} tabindex="0" role="group" aria-labelledby="shortcuts-title"><div class="groups">
    {#each groups as group (group.title)}
      <section>
        <h3>{group.title}</h3>
        <dl>{#each group.shortcuts as [keys, action] (keys)}<div><dt>{keys}</dt><dd>{action}</dd></div>{/each}</dl>
      </section>
    {/each}
  </div></div>
</dialog>

<style>
  :global(:root body) dialog.shortcuts {
    width: calc(100vw - 24px);
    max-width: 940px;
    height: min(760px, calc(100dvh - 32px));
    padding: 0;
    overflow: hidden;
  }
  .shortcuts[open] {
    display: flex;
    flex-direction: column;
  }
  :global(:root body) .shortcuts > header {
    flex: none;
    min-height: 52px;
    margin: 0;
    padding: 0 12px 0 24px;
    border-bottom: 1px solid var(--hairline);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .list:focus {
    outline: none;
  }
  .groups {
    padding: 20px 24px;
    columns: 2 340px;
    column-gap: 48px;
  }
  section {
    padding-bottom: 24px;
  }
  h3 {
    margin: 0 0 4px;
    break-after: avoid;
  }
  dl {
    margin: 0;
  }
  dl div {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: 16px;
    padding: 7px 0;
    border-bottom: 1px solid var(--hairline);
    break-inside: avoid;
    font-size: var(--fs-control);
    line-height: 1.4;
  }
  dd {
    margin: 0;
    color: var(--muted);
  }
  @media (max-width: 760px) {
    :global(:root body) .shortcuts > header {
      padding-left: 16px;
    }
    .groups {
      padding: 14px 16px;
    }
  }
</style>
