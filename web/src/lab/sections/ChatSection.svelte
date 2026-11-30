<script lang="ts">
  import AppFrame from "../mock/AppFrame.svelte";
  import ChatHero from "../mock/ChatHero.svelte";
  import Conversation from "../mock/Conversation.svelte";
  import { ASK, PROMPTS, TODAY_HOME } from "../mock/data";
  import HomeMock from "../mock/HomeMock.svelte";
  import { byId, tonesOf } from "../mock/library";
  import RikaField from "../mock/RikaField.svelte";
  import Tile from "../mock/Tile.svelte";
  import QuestionCard from "../QuestionCard.svelte";
  import { question } from "../spec";

  /* Section 1: home opened by a Chat template. Synthetic words only. */
  const chat = byId("rika-chat");
  const home = byId("student");
  const CARDS = [
    { ask: "Plan my day", line: "Orders today's tasks around your classes" },
    { ask: "What is due this week?", line: "Deadlines from every module, soonest first" },
    { ask: "Summarise my inbox", line: "Three lines per thread worth answering" },
    { ask: "Quiz me on chapter 4", line: "Ten questions, harder as you go" },
  ];
</script>

{#snippet today()}
  <AppFrame><HomeMock side="left" columns={TODAY_HOME.columns} tones={TODAY_HOME.tones} /></AppFrame>
{/snippet}

{#snippet rail()}
  <aside class="rail">
    <Tile widget="agenda" compact />
    <Tile widget="next" compact />
  </aside>
{/snippet}

{#snippet q1(k: string)}
  {#if k === "today"}{@render today()}
  {:else if k === "A"}
    <AppFrame><div class="centre"><ChatHero ask={chat.ask ?? ASK} prompts={chat.prompts.slice(0, 3)} /></div></AppFrame>
  {:else if k === "B"}
    <AppFrame>
      <div class="pinned">
        <h1 class="greeting">Good morning. {ASK}</h1>
        <div class="foot">
          <div class="small-cards">{#each CARDS as card (card.ask)}<span class="small-card">{card.ask}</span>{/each}</div>
          <RikaField hero />
        </div>
      </div>
    </AppFrame>
  {:else if k === "C"}
    <AppFrame><div class="with-rail"><div class="centre"><ChatHero /></div>{@render rail()}</div></AppFrame>
  {:else if k === "D"}
    <AppFrame>
      <div class="centre">
        <div class="grid-hero">
          <h1 class="ask">{ASK}</h1>
          <div class="big-cards">
            {#each CARDS as card (card.ask)}<span class="big-card"><b>{card.ask}</b><span>{card.line}</span></span>{/each}
          </div>
          <RikaField hero />
        </div>
      </div>
    </AppFrame>
  {:else if k === "E"}
    <AppFrame>
      <div class="terminal">
        <p class="line"><span class="prompt">rika ›</span><i class="caret"></i></p>
        <ol class="suggest">
          {#each [...PROMPTS, "Quiz me on chapter 4"] as prompt, index (prompt)}<li class:on={index === 0}>{prompt}</li>{/each}
        </ol>
        <p class="keys">↑↓ to choose · Enter to ask</p>
      </div>
    </AppFrame>
  {/if}
{/snippet}

{#snippet q2(k: string)}
  {#if k === "today"}
    <AppFrame><HomeMock side="left" body="chat" columns={TODAY_HOME.columns} tones={TODAY_HOME.tones} /></AppFrame>
  {:else if k === "A"}
    <AppFrame><div class="thread"><Conversation /><RikaField hero /></div></AppFrame>
  {:else if k === "B"}
    <AppFrame><HomeMock side={chat.home.rika_side} body="chat" columns={home.home.columns} tones={tonesOf(home)} /></AppFrame>
  {:else if k === "C"}
    <AppFrame><div class="with-rail"><div class="thread"><Conversation /><RikaField hero /></div>{@render rail()}</div></AppFrame>
  {/if}
{/snippet}

{#snippet q3(k: string)}
  {#if k === "today"}{@render today()}
  {:else if k === "A"}
    <AppFrame>
      <span class="text-button corner">Widgets</span>
      <div class="centre"><ChatHero /></div>
    </AppFrame>
  {:else if k === "B"}
    <AppFrame>
      <div class="scroller">
        <div class="hero-band"><ChatHero /></div>
        <div class="below"><HomeMock side="none" columns={home.home.columns} tones={tonesOf(home)} /></div>
      </div>
    </AppFrame>
  {:else if k === "C"}
    <AppFrame>
      <div class="centre"><ChatHero /></div>
      <p class="hint"><kbd>Ctrl</kbd> <kbd>K</kbd> or <kbd>Alt</kbd> <kbd>W</kbd> brings the widgets</p>
    </AppFrame>
  {/if}
{/snippet}

<QuestionCard section="chat" q={question("q1")} mock={q1} />
<QuestionCard section="chat" q={question("q2")} mock={q2} />
<QuestionCard section="chat" q={question("q3")} mock={q3} />

<style>
  .centre {
    flex: 1;
    display: grid;
    align-content: center;
    padding: 0 40px 80px;
  }
  .with-rail {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 32px;
    padding: 0 26px 18px 0;
    min-height: 0;
  }
  .rail {
    display: grid;
    align-content: start;
    gap: 16px;
    padding-top: 12px;
  }
  .pinned {
    flex: 1;
    display: grid;
    grid-template-rows: auto 1fr;
    width: min(880px, 100%);
    margin: 0 auto;
    padding: 56px 0 28px;
  }
  .greeting {
    margin: 0;
    font: 400 34px / 1.15 var(--font-title);
  }
  .foot {
    align-self: end;
    display: grid;
    gap: 14px;
  }
  .small-cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }
  .small-card {
    padding: 12px 14px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card, 12px);
    background: var(--surface, transparent);
    font-size: 14px;
  }
  .grid-hero {
    display: grid;
    gap: 22px;
    width: min(820px, 100%);
    margin: 0 auto;
  }
  .ask {
    margin: 0;
    font: 400 46px / 1.1 var(--font-title);
    letter-spacing: -0.015em;
  }
  .big-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .big-card {
    display: grid;
    gap: 6px;
    padding: 18px 20px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-card, 12px);
    font-size: 16px;
  }
  .big-card b {
    font-weight: 600;
  }
  .big-card span {
    color: var(--muted);
    font-size: 14px;
  }
  .terminal {
    flex: 1;
    display: grid;
    align-content: center;
    width: min(760px, 100%);
    margin: 0 auto;
    padding-bottom: 80px;
    font-family: var(--font-mono);
    font-size: 22px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 0;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--hairline);
  }
  .prompt {
    color: var(--accent);
  }
  .caret {
    width: 11px;
    height: 26px;
    background: var(--ink);
  }
  .suggest {
    display: grid;
    gap: 2px;
    margin: 14px 0 0;
    padding: 0;
    list-style: none;
    font-size: 17px;
    color: var(--muted);
  }
  .suggest li {
    padding: 6px 10px;
    border-radius: var(--r-control);
  }
  .suggest li.on {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  .keys {
    margin: 18px 0 0;
    color: var(--subtle);
    font-size: 13px;
  }
  .thread {
    flex: 1;
    display: grid;
    grid-template-rows: 1fr auto;
    gap: 18px;
    width: min(820px, 100%);
    margin: 0 auto;
    padding: 24px 0 28px;
    min-height: 0;
  }
  .corner {
    position: absolute;
    top: 4px;
    right: 26px;
    font-size: 15px;
    color: var(--ink);
  }
  .scroller {
    flex: 1;
    display: grid;
    grid-template-rows: 620px 1fr;
    overflow: hidden;
  }
  .hero-band {
    display: grid;
    align-content: center;
    padding: 0 40px;
  }
  .below {
    display: flex;
    border-top: 1px solid var(--hairline);
    padding-top: 20px;
  }
  .hint {
    position: absolute;
    left: 50%;
    bottom: 32px;
    margin: 0;
    transform: translateX(-50%);
    color: var(--muted);
    font-size: 14px;
  }
  kbd {
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: 5px;
    font: 12px var(--font-mono);
    color: var(--ink);
  }
</style>
