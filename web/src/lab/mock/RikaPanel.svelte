<script lang="ts">
  import HomeWidget from "../../lib/HomeWidget.svelte";
  import Conversation from "./Conversation.svelte";
  import { TODAY_NAMES } from "./data";
  import RikaField from "./RikaField.svelte";

  /**
   * Home's Rika panel, static: RikaPanel's frame (HomeWidget `fill`) over a synthetic brief,
   * a conversation or the template offer, with RikaInput's field at its foot. `editing` adds
   * the ⠿ handle above it and dims it, as edit mode does today.
   */
  let { body = "brief", editing = false, short = false }: {
    body?: "brief" | "chat" | "templates";
    editing?: boolean;
    short?: boolean;
  } = $props();
  const uid = $props.id();
</script>

<div class="rika-column" class:editing>
  {#if editing}
    <div class="tools"><span class="handle" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M5 3.5h.01M5 8h.01M5 12.5h.01M11 3.5h.01M11 8h.01M11 12.5h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></span></div>
  {/if}
  <div class="rika-slot">
    <HomeWidget id={`${uid}-rika`} title="Rika" eyebrow={body === "brief" ? "1 waiting" : ""} fill>
      <div class="scroll">
        {#if body === "chat"}
          <Conversation {short} />
        {:else if body === "templates"}
          <section class="template">
            <div class="choices">
              {#each TODAY_NAMES as name (name)}<span class="pill">{name}</span>{/each}
              <span class="text-button">Not now</span>
            </div>
          </section>
          <p class="note">Ask anything below.</p>
        {:else}
          <ul class="brief">
            <li>Quant Research Intern (demo) for “Land a summer 2027 internship”</li>
            <li>Data Engineering Intern (demo) for “Land a summer 2027 internship”</li>
            <li>Email: 2 replies drafted.</li>
          </ul>
          <article class="card">
            <header><span class="kind">Reply, thanks</span><span class="state">Draft</span></header>
            <p class="to">To <b>jordan@studygroup.example</b></p>
            <p class="subject">Re: Ch. 7 problem set split</p>
            <p class="snippet">Hi Jordan, thank you, I really appreciate it. Best,</p>
            <div class="decide"><span class="pill">Discard</span><span class="pill primary">Send</span></div>
          </article>
          <article class="card">
            <header><span class="kind">Reply, scheduling</span><span class="state">Draft</span></header>
            <p class="to">To <b>maya@northwind.example</b></p>
            <p class="subject">Re: Onsite interview: pick a time</p>
            <p class="snippet">Hi Maya, thanks for reaching out. Thursday at 10:30 works.</p>
            <div class="decide"><span class="pill">Discard</span><span class="pill primary">Send</span></div>
          </article>
        {/if}
      </div>
      <div class="foot"><RikaField wrap /></div>
    </HomeWidget>
  </div>
</div>

<style>
  .rika-column {
    min-width: 0;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .rika-slot {
    flex: 1 1 0px;
    min-height: 0;
  }
  .editing .rika-slot {
    opacity: 0.55;
  }
  .tools {
    display: flex;
    padding-bottom: 6px;
  }
  .handle {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-left: -6px;
    color: var(--muted);
  }
  .rika-slot :global(.home-widget > header .eyebrow) {
    color: var(--warning);
  }
  .scroll {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow: hidden;
  }
  .foot {
    flex: none;
    padding: 12px 0 2px;
  }
  p {
    margin: 0;
  }
  .note {
    color: var(--muted);
  }
  .template {
    padding: 2px 0 2px 14px;
    border-left: 2px solid var(--ink);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }
  .brief {
    display: grid;
    gap: 4px;
    margin: 0;
    padding-left: 18px;
    font-size: 13.5px;
    line-height: 1.5;
  }
  .card {
    display: grid;
    gap: 3px;
    margin-left: 22px;
    padding: 7px 11px;
    border-left: 2px solid color-mix(in srgb, var(--success) 70%, transparent);
    border-radius: 0 8px 8px 0;
    background: color-mix(in srgb, var(--ink) 3.5%, transparent);
    font-size: 12.5px;
  }
  .card header {
    display: flex;
    justify-content: space-between;
  }
  .kind,
  .state,
  .to {
    color: var(--muted);
    font-size: 12px;
  }
  .to b {
    color: var(--ink);
    font-weight: 400;
  }
  .subject {
    font-weight: 600;
  }
  .snippet {
    color: var(--muted);
  }
  .decide {
    display: flex;
    justify-content: end;
    gap: 6px;
    margin-top: 4px;
  }
</style>
