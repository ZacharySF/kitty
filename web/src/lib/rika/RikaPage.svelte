<script lang="ts">
  import { untrack } from "svelte";
  import "../settingsRows.css";
  import { api } from "../api";
  import Icon from "../Icon.svelte";
  import UsageSection from "../usage/UsageSection.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import { activeModules } from "../modules.svelte";
  import type { View } from "../workspace";
  import RikaAgents from "./RikaAgents.svelte";
  import RikaConversation from "./RikaConversation.svelte";
  import RikaCustomise from "./RikaCustomise.svelte";
  import RikaInput from "./RikaInput.svelte";
  import RikaMemory from "./RikaMemory.svelte";
  import RikaVoiceSettings from "./RikaVoiceSettings.svelte";
  import EmailSettings from "./settings/EmailSettings.svelte";
  import MemorySettings from "./settings/MemorySettings.svelte";
  import RoutingMemory from "./settings/RoutingMemory.svelte";
  import { memoryRequest } from "./memoryRequest.svelte";
  import { rika } from "./session.svelte";

  /**
   * Rika's own page: the conversation beside her agents, and everything that is hers to
   * manage (memory, email, routing, voice, usage) in a left rail, as Career lists its pages.
   * While it is on screen it holds the conversation the way home's panel does, so the drawer
   * and reply toasts stay away here and Ctrl + J focuses the field; everywhere else the
   * drawer is unchanged.
   */
  type Tab = "chat" | "agents" | "customise" | "memory" | "email" | "routing" | "voice" | "usage";
  const SECTIONS: { id: Tab; label: string; icon: string }[] = [
    { id: "chat", label: "Chat", icon: "chat" },
    { id: "agents", label: "Agents", icon: "actor-agent" },
    { id: "customise", label: "Customise", icon: "customise" },
    { id: "memory", label: "Memory", icon: "memory" },
    { id: "email", label: "Email", icon: "mail" },
    { id: "routing", label: "Routing", icon: "routing" },
    { id: "voice", label: "Voice", icon: "voice" },
    { id: "usage", label: "Usage", icon: "reports" },
  ];
  let { onview }: { onview: (next: View) => void } = $props();
  const pane = useWorkspaceContext();
  let tab = $state<Tab>("chat");
  let field = $state<RikaInput>();
  let spend = $state<{ today: number; cap: number } | null>(null);
  const waiting = $derived(rika.pending.length + rika.pendingPlans.length);
  const working = $derived(rika.agents.filter((agent) => agent.status !== "done").length);

  $effect(() => {
    if (pane.active) return untrack(() => rika.showPanel());
  });
  let seen = rika.focusRequest;
  $effect(() => {
    const request = rika.focusRequest;
    if (!pane.active || request === seen) return;
    seen = request;
    // "Show the agents" from anywhere lands on the Agents tab; anything else is the conversation.
    if (rika.drawer.section === "agents") tab = "agents";
    else {
      tab = "chat";
      field?.focus();
    }
  });
  // "Memory" from the Workshop's "Rika remembers" strip, whether this page was open or opens for it.
  $effect(() => {
    if (!memoryRequest.pending) return;
    memoryRequest.pending = false;
    tab = "memory";
  });
  $effect(() => {
    if (tab !== "usage" || spend) return;
    void api<{ spent_today: number; daily_budget_usd: number }>("/ai/status")
      .then((status) => (spend = { today: status.spent_today, cap: status.daily_budget_usd }))
      .catch(() => (spend = { today: 0, cap: 0 }));
  });
</script>

<section class="rika-page" aria-labelledby={`${pane.id}-rika-title`}>
  <div class="layout">
  <div class="side">
    <h2 id={`${pane.id}-rika-title`}><span class="module-icon"><Icon name="actor-rika" size={22} /></span><span class="label">Rika</span></h2>
    {#if waiting}<span class="waiting">{waiting} waiting</span>{/if}
    <!-- data-page-tabs: ← / → step through the sections (App.svelte stepBar). -->
    <nav class="rail" aria-label="Rika" data-page-tabs>
      {#each SECTIONS as item (item.id)}
        {@const count = item.id === "agents" ? rika.agents.length : 0}
        <button type="button" class="place" aria-current={tab === item.id ? "page" : undefined} title={item.label}
          onclick={() => (tab = item.id)}>
          <Icon name={item.icon} size={17} /><span class="label">{item.label}</span>{#if count}<span class="count">{count}</span>{/if}
        </button>
      {/each}
    </nav>
  </div>

  <div class="main">
  {#if tab === "chat"}
    <div class="chat">
      <div class="talk">
        <div class="scroll"><RikaConversation brief={pane.active} sections={false} /></div>
        <div class="foot"><RikaInput bind:this={field} /></div>
      </div>
      <aside aria-label="Rika's agents">
        <h3>Agents{#if working}<span class="count">{working} working</span>{/if}</h3>
        <div class="scroll"><RikaAgents /></div>
      </aside>
    </div>
  {:else if tab === "agents"}
    <div class="column">
      <RikaAgents />
      <p class="links">
        <button class="text-button" onclick={() => onview("herdr")}>Open the terminals</button>
        <button class="text-button" onclick={() => onview("agent-skills")}>All agent skills</button>
      </p>
    </div>
  {:else}
    <!-- data-settings-page: themes draw a Settings page's panels flat, as part of the page. -->
    <div class="column settings-rows" data-settings-page="rika">
      {#if tab === "customise"}<RikaCustomise />
      {:else if tab === "memory"}{#if activeModules.enabled.includes("applyai")}<RikaMemory />{/if}<MemorySettings />
      {:else if tab === "email"}<EmailSettings />
      {:else if tab === "routing"}<RoutingMemory />
      {:else if tab === "voice"}<RikaVoiceSettings />
      {:else if spend}<UsageSection today={spend.today} cap={spend.cap} />{/if}
    </div>
  {/if}
  </div>
  </div>
</section>

<style>
  .rika-page {
    /* The window below the top bar: the conversation and the agents scroll inside, the page does not. */
    height: calc(100dvh - 96px);
    min-height: 320px;
    max-width: 1440px;
    margin-inline: auto;
    padding: 8px 24px 20px;
    container: rika-page / inline-size;
  }
  .layout {
    display: grid;
    grid-template-columns: 176px minmax(0, 1fr);
    gap: 28px;
    height: 100%;
    min-height: 0;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 2px 10px 6px;
    font-size: 24px;
    font-weight: 500;
  }
  .waiting {
    padding: 0 10px;
    color: var(--warning);
    font-size: 13px;
  }
  /* The same rows as Career's rail (career/Rail.svelte). */
  .rail {
    display: grid;
    gap: 1px;
  }
  .place {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    min-height: 0;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-item, 8px);
    background: transparent;
    color: var(--muted);
    font: 400 14px/1 var(--font-ui);
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .place:hover {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
    color: var(--ink);
  }
  .place[aria-current="page"] {
    background: var(--wash);
    color: var(--ink);
    font-weight: 500;
    box-shadow: inset 2px 0 var(--accent);
  }
  .place:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .place .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .place .count {
    color: var(--subtle);
    font: 500 11.5px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  /* A narrow pane folds the rail to its icons, as Career's does; each keeps its name as a tooltip. */
  @container rika-page (max-width: 760px) {
    .layout {
      grid-template-columns: 40px minmax(0, 1fr);
      gap: 16px;
    }
    h2 {
      justify-content: center;
      padding: 2px 0 6px;
    }
    .place {
      justify-content: center;
      padding: 0;
    }
    .label,
    .waiting,
    .place .count {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
  .chat {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(260px, 1fr);
    gap: 32px;
  }
  .talk,
  aside {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  aside {
    padding-left: 32px;
    border-left: 1px solid var(--hairline);
  }
  h3 {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 0 0 12px;
    font-size: 17px;
    font-weight: 500;
  }
  .count {
    color: var(--muted);
    font-size: 14px;
    font-weight: 400;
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
  .foot {
    flex: none;
    padding: 12px 0 2px;
  }
  .column {
    flex: 1 1 auto;
    min-height: 0;
    width: min(100%, 820px);
    margin-inline: auto;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--hairline) transparent;
    container-type: inline-size;
  }
  .links {
    display: flex;
    gap: 18px;
    margin: 16px 0 0;
  }
  @media (max-width: 860px) {
    .chat {
      grid-template-columns: minmax(0, 1fr);
    }
    aside {
      display: none;
    }
  }
</style>
