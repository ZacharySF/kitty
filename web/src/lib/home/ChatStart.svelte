<script lang="ts">
  import type { Snippet } from "svelte";
  import BriefChip from "../goals/BriefChip.svelte";
  import RikaConversation from "../rika/RikaConversation.svelte";
  import RikaFocus from "../rika/RikaFocus.svelte";
  import RikaInput from "../rika/RikaInput.svelte";
  import { rika } from "../rika/session.svelte";
  import { standInForDrawer } from "../rika/standIn.svelte";
  import type { ChatLook } from "./templates";

  /**
   * Home's chat start (templates.ts `start: "chat"`): Rika alone, in the look the build's
   * `ui.home.chat_look` picks (lab q1). Centred: the question is the page's title with one large field
   * under it and three prompts below. Composer: a greeting near the top, the field pinned at the foot
   * and the prompts as small cards just above it. Rail: centred, with `rail` (Today and Up next) at the
   * right. Cards: the question over a 2×2 of prompt cards, each with its line (`hints`), the field under
   * them. Command: no title, one `rika ›` line in mono and the prompts as a list that Up and Down choose
   * from and Enter asks. Once something is said (`fresh` is false) the conversation grows in the same
   * column with the field at its foot. The field stays one element throughout, so a request typed
   * under the question keeps the focus. Like home's panel it stands in for the drawer while its tab is
   * shown (standIn.svelte.ts). `lead` is home's template offer; `rail` draws at the right as
   * `railLabel`, sliding in when it `joins` after the first message (lab q2 C).
   */
  let { active, ask, prompts, hints = [], look = "centred", fresh, lead, rail, railLabel = "", joins = false }: {
    active: boolean;
    ask: string;
    prompts: string[];
    hints?: string[];
    look?: ChatLook;
    /** Nothing said yet: no conversation, brain dump transcript or Agents cards to show. */
    fresh: boolean;
    lead?: Snippet;
    rail?: Snippet;
    railLabel?: string;
    joins?: boolean;
  } = $props();
  const uid = $props.id();
  const listId = `${uid}-prompts`;
  let field = $state<RikaInput>();
  standInForDrawer(() => active, () => field?.focus());
  /** The centred looks keep to three prompts as chips; the cards, composer and command line show them all. */
  const chips = $derived(look === "centred" || look === "rail" ? prompts.slice(0, 3) : prompts);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  /** The command line's chosen prompt, -1 for none. */
  let picked = $state(-1);
  const listing = $derived(look === "command" && fresh && chips.length > 0);
  /** Up and Down on the empty command line choose a prompt (Up first goes to the last); Enter asks it. Typed words are the field's own. */
  function choose(event: KeyboardEvent) {
    const input = event.target as HTMLInputElement;
    if (!listing || input.getAttribute?.("aria-label") !== "Ask Rika" || input.value || event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      picked = event.key === "ArrowDown" ? Math.min(chips.length - 1, picked + 1) : picked < 0 ? chips.length - 1 : Math.max(0, picked - 1);
    } else if (event.key === "Enter" && !event.shiftKey && picked >= 0) {
      event.preventDefault();
      event.stopPropagation();
      if (!rika.streaming) void rika.send(chips[picked]);
      picked = -1;
    }
  }
  /** The field is the list's combobox while the list shows: a screen reader hears the prompt chosen. */
  const wire = (node: HTMLElement) => {
    const input = node.querySelector<HTMLInputElement>('input[aria-label="Ask Rika"]');
    if (!input || !listing) return;
    const set = { role: "combobox", "aria-controls": listId, "aria-expanded": "true", "aria-autocomplete": "list" };
    for (const [name, value] of Object.entries(set)) input.setAttribute(name, value);
    if (picked >= 0) input.setAttribute("aria-activedescendant", `${listId}-${picked}`);
    return () => {
      for (const name of [...Object.keys(set), "aria-activedescendant"]) input.removeAttribute(name);
    };
  };
</script>

<section class="chat-start" class:fresh class:with-rail={!!rail} data-look={look} aria-label="Rika" data-tutorial="rika">
  <div class="main">
    {#if lead}<div class="lead">{@render lead()}</div>{/if}
    {#if fresh}
      {#if active}<div class="brief"><BriefChip /></div>{/if}
      <h1 class:sr-only={look === "command"}>{look === "composer" ? `${greeting}. ${ask}` : ask}</h1>
      {#if rika.error}<p class="error" role="alert">{rika.error}</p>{/if}
      {#if look === "cards" && chips.length}
        <div class="cards">
          {#each chips as prompt, index (prompt)}
            <button type="button" class="card" disabled={rika.streaming} onclick={() => void rika.send(prompt)}><b>{prompt}</b>{#if hints[index]}<span>{hints[index]}</span>{/if}</button>
          {/each}
        </div>
      {/if}
    {:else}
      <div class="scroll"><RikaConversation brief={active} /></div>
    {/if}
    {#if fresh && look === "composer" && chips.length}
      <div class="small-cards">
        {#each chips as prompt (prompt)}
          <button type="button" class="card" disabled={rika.streaming} onclick={() => void rika.send(prompt)}>{prompt}</button>
        {/each}
      </div>
    {/if}
    <div class="foot" {@attach wire} onkeydowncapture={choose} oninputcapture={() => (picked = -1)}>
      <RikaFocus />
      {#if look === "command"}
        <div class="command-line"><span class="prompt" aria-hidden="true">rika ›</span><RikaInput bind:this={field} /></div>
      {:else}
        <RikaInput bind:this={field} />
      {/if}
    </div>
    {#if fresh && (look === "centred" || look === "rail") && chips.length}
      <div class="prompts">
        {#each chips as prompt (prompt)}
          <button type="button" class="pill" disabled={rika.streaming} onclick={() => void rika.send(prompt)}>{prompt}</button>
        {/each}
      </div>
    {/if}
    {#if listing}
      <ul class="suggest" id={listId} role="listbox" aria-label="Prompts">
        {#each chips as prompt, index (prompt)}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li id={`${listId}-${index}`} role="option" aria-selected={index === picked} onpointermove={() => (picked = index)} onclick={() => { if (!rika.streaming) void rika.send(prompt); }}>{prompt}</li>
        {/each}
      </ul>
      <p class="keys"><kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>Enter</kbd> to ask</p>
    {/if}
  </div>
  {#if rail}
    <aside class="rail" class:joins aria-label={railLabel}>{@render rail()}</aside>
  {/if}
</section>

<style>
  /* One column, as wide as a comfortable line, centred in home; a rail, when there is one, at the right.
     Once the conversation shows it scrolls as the whole chat: its scroller spans the room and only
     what it holds keeps to the column, so the wheel works anywhere and the bar sits at the edge. */
  .chat-start {
    --chat-column: 46rem;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: 0;
    height: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .chat-start.with-rail {
    grid-template-columns: minmax(0, 1fr) minmax(0, 300px);
    gap: 32px;
  }
  .main {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--chat-column);
    min-width: 0;
    min-height: 0;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
  }
  .chat-start:not(.fresh) .main {
    max-width: none;
  }
  .chat-start:not(.fresh) .main > :not(.scroll),
  .scroll > :global(*) {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--chat-column);
    margin-inline: auto;
  }
  /* The question sits a little above the middle. */
  .fresh .main {
    justify-content: center;
    padding-bottom: 12vh;
  }
  .lead,
  .brief {
    flex: none;
  }
  .brief {
    display: flex;
    margin-bottom: 12px;
  }
  h1 {
    margin: 0 0 20px;
    color: var(--ink);
    font-size: calc(var(--fs-title) * 1.6);
    overflow-wrap: anywhere;
  }
  .error {
    margin: 0 0 10px;
    color: var(--error);
    font-size: var(--fs-control);
  }
  .scroll {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 4px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--hairline) transparent;
  }
  .foot {
    flex: none;
    padding: 12px 0 2px;
  }
  .chat-start:not(.fresh) .foot {
    padding-bottom: 20px;
  }
  /* The large composer: the shared field, taller, rounder and in a larger type. */
  .chat-start :global(.rika-field) {
    min-height: 60px;
    padding-left: 18px;
    border-radius: calc(var(--r-field) * 2.25);
  }
  :global(:root body) .chat-start .main :global(.rika-compose .rika-field input) {
    font-size: calc(var(--fs-control) * 1.28);
  }
  .prompts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 14px;
  }
  :global(:root body) .prompts .pill {
    height: var(--control-h);
    color: var(--muted);
  }
  :global(:root body) .prompts .pill:hover:not(:disabled) {
    color: var(--ink);
  }

  /* Prompt cards: a hairline box per prompt, its words in ink. */
  :global(:root body) .chat-start .card {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
    height: auto;
    min-height: var(--control-h-lg);
    padding: 12px 14px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-menu);
    background: transparent;
    color: var(--ink);
    font: 400 var(--fs-control) / 1.35 var(--font-ui);
    text-align: left;
    white-space: normal;
    cursor: pointer;
  }
  :global(:root body) .chat-start .card:hover:not(:disabled) {
    border-color: var(--border);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }

  /* Composer (B): the small cards and the field at the page's foot; the greeting, one balanced block of
     at most two lines, centred in the room above them (the brief chip goes with it). */
  .chat-start[data-look="composer"].fresh .main {
    justify-content: flex-start;
    padding: 0;
  }
  .chat-start[data-look="composer"] h1 {
    max-width: 24ch;
    font-size: calc(var(--fs-title) * 1.3);
    text-wrap: balance;
  }
  .chat-start[data-look="composer"].fresh h1 {
    margin-block: auto;
  }
  .chat-start[data-look="composer"].fresh .brief {
    margin-top: auto;
  }
  .chat-start[data-look="composer"].fresh .brief + h1 {
    margin-top: 0;
  }
  .small-cards {
    flex: none;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
    gap: 10px;
    margin-top: 24px;
  }
  .chat-start[data-look="composer"].fresh .foot {
    padding-bottom: 20px;
  }

  /* Cards (D): two by two, each prompt over its muted line, the field under them. */
  .cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 8px;
  }
  :global(:root body) .chat-start .cards .card {
    padding: 18px 20px;
    font-size: calc(var(--fs-control) * 1.15);
  }
  .cards .card b {
    font-weight: 600;
  }
  .cards .card span {
    color: var(--muted);
    font-size: var(--fs-control);
  }

  /* Command (E): one line in mono, the prompts a plain list under it. */
  .command-line {
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--hairline);
    font-family: var(--font-code);
  }
  .prompt {
    flex: none;
    color: var(--accent);
    font-size: calc(var(--fs-control) * 1.6);
  }
  .command-line :global(.rika-compose) {
    flex: 1;
    min-width: 0;
  }
  .chat-start .command-line :global(.rika-field) {
    padding-left: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
  }
  .command-line :global(.rika-field > :first-child) {
    display: none;
  }
  :global(:root body) .chat-start .main .command-line :global(.rika-compose .rika-field input) {
    font-family: var(--font-code);
    font-size: calc(var(--fs-control) * 1.6);
    caret-color: var(--accent);
  }
  /* A plain list, not an overlay: the app's listbox frame, fill and fade-in stay off it. */
  :global(:root body) .chat-start .suggest {
    display: grid;
    gap: 2px;
    margin: 14px 0 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    animation: none;
    list-style: none;
    color: var(--muted);
    font: calc(var(--fs-control) * 1.2) var(--font-code);
  }
  .suggest li {
    padding: 6px 10px;
    border-radius: var(--r-item);
    cursor: pointer;
  }
  .suggest li[aria-selected="true"] {
    color: var(--ink);
  }
  .keys {
    margin: 18px 0 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: var(--r-item);
    color: var(--ink);
    font: var(--fs-label, 12px) var(--font-code);
  }

  /* The rail: its widgets scroll on their own; joining after a message, it slides in from the right. */
  .rail {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 12px 4px 20px 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--hairline) transparent;
  }
  .rail.joins {
    animation: rail-in var(--motion-ms, 160ms) ease-out both;
  }
  @keyframes rail-in {
    from {
      opacity: 0;
      transform: translateX(24px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .rail.joins {
      animation: none;
    }
  }
  :global(:root[data-motion="reduced"]) .rail.joins {
    animation: none;
  }
  /* A rail would squeeze the conversation in a narrow window: the widgets stay a button or a key away. */
  @media (max-width: 899.98px) {
    .chat-start.with-rail {
      grid-template-columns: minmax(0, 1fr);
    }
    .rail {
      display: none;
    }
  }
  @media (max-width: 599.98px) {
    .chat-start {
      height: auto;
      min-height: 70vh;
    }
    .main {
      min-height: 70vh;
    }
    h1,
    .chat-start[data-look="composer"] h1 {
      font-size: calc(var(--fs-title) * 1.15);
    }
    .cards {
      grid-template-columns: minmax(0, 1fr);
    }
    /* The command line keeps its whole width for words: Brain dump goes under it, `rika ›` stays on the words' line. */
    .command-line {
      align-items: flex-start;
    }
    .prompt {
      line-height: 44px;
    }
    .prompt,
    :global(:root body) .chat-start .main .command-line :global(.rika-compose .rika-field input) {
      font-size: calc(var(--fs-control) * 1.2);
    }
    .command-line :global(.rika-compose) {
      padding-bottom: 8px;
    }
  }
</style>
