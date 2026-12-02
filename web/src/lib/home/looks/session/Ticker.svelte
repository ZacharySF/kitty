<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import { tokens } from "../../../usage/usage";
  import type { WidgetLookProps } from "../types";
  import Head from "../pipeline/Head.svelte";
  import Ring from "../pipeline/Ring.svelte";
  import Spark from "../pipeline/Spark.svelte";
  import Follow from "./Follow.svelte";
  import Idle from "./Idle.svelte";
  import { costParts, runtime, sessionName, tokenSeries } from "./data";
  import { agentSession } from "./session.svelte";

  /**
   * The agent session as a stock ticker: what it has cost, large (its context, else its new
   * tokens, when there is no cost), its new tokens over time, and a tile each for context,
   * tool calls, files changed and new tokens.
   */
  let { id, placeholder = false }: WidgetLookProps = $props();
  const live = agentSession();
  const session = $derived(live.session);
  const cost = $derived(session ? costParts(session) : null);
  const subs = $derived(
    session
      ? [
          ...(session.context_pct != null ? [{ value: `${session.context_pct}%`, label: "Context", ring: session.context_pct }] : []),
          { value: tokens(session.tool_calls), label: "Tool calls" },
          { value: tokens(session.files_changed), label: "Files changed" },
          { value: tokens(session.new_tokens), label: "New tokens" },
        ]
      : [],
  );
</script>

{#if session}
  <section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
    <Head {id} title="Agent session" quiet />
    <div class="top">
      <div class="lead">
        <p class="figure">
          {#if cost}{cost.whole}<span class="cents">{cost.cents}</span>
          {:else if session.context_pct != null}{session.context_pct}<span class="cents">%</span>
          {:else}{tokens(session.new_tokens)}{/if}
        </p>
        <p class="sub">
          <span class="name">{sessionName(session)}</span>
          {#if cost}<b>{runtime(session)}</b>{:else}<span>{session.context_pct != null ? "context" : "new tokens"}</span>{/if}
        </p>
      </div>
      {#if live.pinned}<Follow onclick={live.unpin} />
      {:else}<span class="live" title={session.label}><Icon name="pulse" size={20} /></span>{/if}
    </div>
    {#if session.series.length > 1}
      <div class="line"><Spark series={tokenSeries(session)} area dot label="New tokens over the session" /></div>
    {/if}
    <dl class="subs" class:alone={session.series.length < 2}>
      {#each subs as sub (sub.label)}
        <div>
          <dt>{sub.label}</dt>
          <dd>{sub.value}</dd>
          {#if sub.ring != null}<Ring parts={[[sub.ring / 100, "var(--tile-accent)"]]} size={26} thick={5} />{/if}
        </div>
      {/each}
    </dl>
    {#if cost && session.context_pct != null && session.series.length > 1}<p class="foot"><b>{session.context_pct}%</b> context</p>{/if}
  </div>
  </section>
{:else if placeholder}<Idle {id} />{/if}

<style>
  .look {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    color: var(--tile-ink);
  }
  .frame {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
  }
  p {
    margin: 0;
    color: inherit;
  }
  .top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }
  .lead {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .figure {
    color: var(--tile-ink);
    font: var(--tile-number-weight) clamp(40px, 14cqi, 64px) / 0.95 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .cents {
    color: var(--tile-muted);
    font-size: 0.55em;
    letter-spacing: 0;
  }
  .sub {
    display: flex;
    gap: 6px;
    min-width: 0;
    color: var(--tile-muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub b {
    color: var(--tile-ink);
    font-weight: 600;
  }
  .live {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .line {
    flex: 1 1 36px;
    min-height: 36px;
    color: var(--tile-accent);
  }
  .subs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    margin: 0;
  }
  .subs:has(> :nth-child(3):last-child) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .subs div {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 4px;
    min-width: 0;
    padding: 7px 8px 7px 10px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well);
  }
  dd {
    order: -1;
    grid-column: 1;
    margin: 0;
    color: var(--tile-ink);
    font: 600 17px/1.15 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  dt {
    grid-column: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .subs :global(.ring) {
    grid-column: 2;
    grid-row: 1 / 3;
  }
  /* A narrow tile with a line has no room for the tiles: the context in one line at the foot. */
  .foot {
    display: none;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .foot b {
    color: var(--tile-ink);
    font-weight: 600;
  }
  @container (max-width: 399.98px) {
    .subs:not(.alone) {
      display: none;
    }
    .subs :global(.ring) {
      display: none;
    }
    .live {
      width: 28px;
      height: 28px;
    }
    .foot {
      display: block;
    }
  }
  @container (min-width: 400px) {
    .frame:has(.line) {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
      column-gap: 18px;
    }
    .frame:has(.line) .top {
      grid-row: 2;
      align-self: end;
    }
    .frame:has(.line) .live {
      display: none;
    }
    .line {
      grid-column: 2;
      grid-row: 2;
      min-height: 56px;
    }
    .subs {
      grid-column: 1 / -1;
      grid-row: 3;
    }
    dd {
      font-size: 20px;
    }
    dt {
      font-size: var(--fs-label);
    }
  }
</style>
