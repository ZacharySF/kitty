<script lang="ts">
  import type { Snippet } from "svelte";
  import HomeWidget from "../HomeWidget.svelte";
  import RikaConversation from "./RikaConversation.svelte";
  import RikaFocus from "./RikaFocus.svelte";
  import RikaInput from "./RikaInput.svelte";
  import { rika } from "./session.svelte";
  import { standInForDrawer } from "./standIn.svelte";

  /**
   * Rika on home: a whole column, or a short band on top of home (Home.svelte places it), the
   * conversation above and the field at its foot. While it is on screen (`active`: its tab is the one
   * shown) it stands in for the drawer and the reply toasts (standIn.svelte.ts): Ctrl + J, Ctrl K and
   * anything that would open the drawer focus its field or switch its section instead. `lead` is home's
   * own line above the conversation (the template offer); `tail` puts controls at the right of its title
   * row (home's Open Rika's page; the floating panel's Dock and Close, rika/RikaDock.svelte). Above the
   * field: what is open, shared with her next message, and a few things to ask about it (RikaFocus.svelte).
   */
  let { id, active, lead, tail }: { id: string; active: boolean; lead?: Snippet; tail?: Snippet } = $props();
  let field = $state<RikaInput>();
  const waiting = $derived(rika.pending.length + rika.pendingPlans.length);

  standInForDrawer(() => active, () => field?.focus());

  /**
   * The conversation keeps its latest entry whole while the panel or what it shows changes size (a short
   * band on top, edit mode's handle row, a draft that finishes drawing), unless it was scrolled up.
   */
  const pinned = (node: HTMLElement) => {
    let atEnd = true;
    const onScroll = () => (atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 8);
    const observer = new ResizeObserver(() => {
      if (atEnd) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", onScroll);
    };
  };
</script>

<div class="rika-panel" data-tutorial="rika">
  <HomeWidget {id} title="Rika" icon="actor-rika" eyebrow={waiting ? `${waiting} waiting` : ""} fill {tail}>
    <!-- Home's line stays in view; only the conversation scrolls beneath it. -->
    {#if lead}<div class="lead">{@render lead()}</div>{/if}
    <div class="scroll" {@attach pinned}>
      <RikaConversation brief={active} />
    </div>
    <div class="foot"><RikaFocus /><RikaInput bind:this={field} /></div>
  </HomeWidget>
</div>

<style>
  .rika-panel {
    min-width: 0;
    min-height: 0;
    height: 100%;
  }
  .scroll {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-right: 4px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--hairline) transparent;
  }
  .lead {
    flex: none;
  }
  .foot {
    flex: none;
    padding: 12px 0 2px;
  }
  .rika-panel :global(.home-widget > header .eyebrow) {
    color: var(--warning);
  }
</style>
