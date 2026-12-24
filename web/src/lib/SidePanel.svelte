<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  /**
   * The one panel at a page's right: details, a form, a tool. It takes its width from the page beside it (a hairline
   * between) and covers the page on a phone. It focuses its first field, closes on Escape and gives focus back.
   */
  let { title, closeLabel = `Close ${title.toLowerCase()}`, onclose, children, footer }: {
    title: string;
    closeLabel?: string;
    onclose: () => void;
    children: Snippet;
    /** Actions, right-aligned; a destructive one may lead. */
    footer?: Snippet;
  } = $props();

  function focusTrail(node: HTMLElement) {
    const previous = document.activeElement as HTMLElement | null;
    (node.querySelector<HTMLElement>("input:not([type=checkbox], [type=radio], [type=file], [type=hidden]), textarea") ?? node).focus({ preventScroll: true });
    return { destroy: () => { if (node.contains(document.activeElement) && previous?.isConnected) previous.focus({ preventScroll: true }); } };
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onclose();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="side-panel" aria-label={title} tabindex="-1" use:focusTrail onkeydown={keydown}>
  <header>
    <h2>{title}</h2>
    <button type="button" class="icon-button" aria-label={closeLabel} title={closeLabel} onclick={onclose}><Icon name="close" size={14} /></button>
  </header>
  <div class="body">{@render children()}</div>
  {#if footer}<footer>{@render footer()}</footer>{/if}
</aside>

<style>
  .side-panel {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 320px;
    min-height: 0;
    border-left: 1px solid var(--hairline);
    outline: none;
    animation: side-panel-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  @keyframes side-panel-in {
    from {
      opacity: 0;
    }
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 48px;
    padding: 8px 10px 8px 16px;
    border-bottom: 1px solid var(--hairline);
  }
  h2 {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .body {
    display: grid;
    align-content: start;
    flex: 1;
    gap: 14px;
    min-height: 0;
    padding: 16px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* What every form in the panel is made of: a label over its field. */
  .body :global(:is(form, .fields)) {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  .body :global(.field) {
    display: grid;
    gap: 6px;
    min-width: 0;
    color: var(--muted);
    font: 500 var(--fs-label) / 1.3 var(--font-ui);
  }
  .body :global(.field :is(input, textarea, .select-trigger)) {
    width: 100%;
    font-weight: 400;
  }
  .body :global(.check) {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: var(--control-h);
  }
  .body :global(.problem) {
    margin: 0;
    color: var(--error);
  }
  footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 16px;
    border-top: 1px solid var(--hairline);
  }
  footer :global(.lead) {
    margin-right: auto;
  }
  @media (max-width: 760px) {
    .side-panel {
      position: absolute;
      inset: 0;
      z-index: 5;
      width: auto;
      border-left: 0;
      background: var(--solid-panel);
    }
  }
</style>
