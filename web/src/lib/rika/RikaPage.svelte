<script lang="ts">
  import { tick } from "svelte";
  import UsageSection from "../usage/UsageSection.svelte";
  import { usePageTabs, useWorkspaceContext } from "../workspaceContext.svelte";
  import type { View } from "../workspace";
  import { memoryRequest } from "./memoryRequest.svelte";
  import RikaAgents from "./RikaAgents.svelte";
  import RikaConversation from "./RikaConversation.svelte";
  import RikaInput from "./RikaInput.svelte";
  import RikaMemory from "./RikaMemory.svelte";
  import { standsForRika } from "./standIn.svelte";

  /**
   * Rika's own page: the conversation, her running agents, what she remembers and what she has used. How she works
   * (model, voice, email, routing) is Settings → Rika.
   */
  type Tab = "chat" | "agents" | "memory" | "usage";
  const TABS: { id: Tab; label: string }[] = [
    { id: "chat", label: "Chat" }, { id: "agents", label: "Agents" }, { id: "memory", label: "Memory" }, { id: "usage", label: "Usage" },
  ];
  let { onview }: { onview: (next: View) => void } = $props();
  const pane = useWorkspaceContext();
  let tab = $state<Tab>("chat");
  let field = $state<RikaInput>();
  usePageTabs(() => ({ label: "Rika", items: TABS, current: tab, select: (id) => (tab = id as Tab) }));
  standsForRika({ active: () => pane.active, conversation: () => tab === "chat", focus: () => {
    tab = "chat";
    void tick().then(() => field?.focus());
  } });

  // "Memory" from the Workshop's "Rika remembers" strip, whether this page was open or opens for it.
  $effect(() => {
    if (!memoryRequest.pending) return;
    memoryRequest.pending = false;
    tab = "memory";
  });
</script>

<div class="page-fill" data-fills-window>
  {#if tab === "chat"}
    <div class="page-scroll talk"><RikaConversation brief={pane.active} /></div>
    <div class="foot"><RikaInput bind:this={field} /></div>
  {:else if tab === "agents"}<RikaAgents {onview} />
  {:else if tab === "memory"}<RikaMemory />
  {:else}<UsageSection />{/if}
</div>

<style>
  /* The page scrolls as a whole, so the wheel works anywhere and the bar sits at its edge; the words and the field keep
     to one centred column that stays readable. */
  .talk,
  .foot {
    --column: 46rem;
    padding: 22px max(var(--page-x), calc((100% - var(--column)) / 2));
  }
  .foot {
    flex: none;
    padding-block: 0 20px;
  }
  @media (max-width: 760px) {
    .talk,
    .foot {
      padding-inline: 14px;
    }
    .foot {
      padding-bottom: 12px;
    }
  }
</style>
