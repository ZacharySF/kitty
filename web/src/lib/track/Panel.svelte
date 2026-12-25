<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import Icon from "../Icon.svelte";
  /** What is open beside Track's columns: one application, the email, the reminders. */
  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } = $props();
  let heading: HTMLHeadingElement;
  onMount(() => heading.focus({ preventScroll: true }));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="panel-side" aria-label={title} onkeydown={(event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onclose();
  }}>
  <header>
    <h2 bind:this={heading} tabindex="-1">{title}</h2>
    <button type="button" class="icon-button" aria-label="Close" title="Close" onclick={onclose}><Icon name="close" size={17} /></button>
  </header>
  {@render children()}
</aside>

<style>
  .panel-side {
    min-width: 0;
    padding: 22px 22px 32px 24px;
    border-left: 1px solid var(--hairline);
    overflow-y: auto;
    overscroll-behavior: contain;
    animation: panel-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  header {
    display: flex;
    align-items: start;
    gap: 12px;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: 21px;
    font-weight: 650;
    overflow-wrap: anywhere;
  }
  h2:focus {
    outline: none;
  }
  @keyframes panel-in {
    from {
      opacity: 0;
      transform: translateX(12px);
    }
  }
  @media (max-width: 760px) {
    .panel-side {
      padding: 18px 16px 28px;
      border-left: 0;
    }
  }
</style>
