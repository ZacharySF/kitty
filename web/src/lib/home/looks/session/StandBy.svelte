<script lang="ts">
  import { money, tokens } from "../../../usage/usage";
  import type { WidgetLookProps } from "../types";
  import Head from "../pipeline/Head.svelte";
  import Follow from "./Follow.svelte";
  import Idle from "./Idle.svelte";
  import { runtime, sessionName } from "./data";
  import { agentSession } from "./session.svelte";

  /**
   * The agent session as iOS StandBy: its context, giant, over a segmented meter; what it
   * cost, tool calls and how long it ran in a column of small tiles beside, on a wide tile.
   * Without a context figure, its new tokens lead instead.
   */
  let { id, placeholder = false }: WidgetLookProps = $props();
  const live = agentSession();
  const session = $derived(live.session);
  const pct = $derived(session?.context_pct ?? null);
  const cost = $derived(session ? money(session.cost_usd, session.cost_source) : "");
  const ran = $derived(session ? runtime(session) : "");
  const SEGMENTS = 12;
  const lit = $derived(pct == null ? 0 : Math.round((pct / 100) * SEGMENTS));
</script>

{#if session}
  <section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
    <Head {id} title="Agent session" quiet />
    <div class="lead">
      <b class="giant">{#if pct != null}{pct}<span class="pct">%</span>{:else}{tokens(session.new_tokens)}{/if}</b>
      <span class="side">
        <span>{pct != null ? "Context" : "New tokens"}</span>
        <small>{sessionName(session)}</small>
      </span>
    </div>
    {#if pct != null}
      <span class="segs" role="img" aria-label={`${pct}% of context used`}>
        {#each { length: SEGMENTS } as _, index (index)}<i class:lit={index < lit}></i>{/each}
      </span>
    {/if}
    <p class="small-cost">{#if cost}<b>{cost}</b>{/if}<span>{sessionName(session)}</span></p>
    <ul class="bento">
      {#if cost}<li><b>{cost}</b><small>Spent</small></li>{/if}
      <li><b>{tokens(session.tool_calls)}</b><small>{session.tool_calls === 1 ? "Tool call" : "Tool calls"}</small></li>
      {#if ran}<li><b>{ran}</b><small>Running</small></li>
      {:else}<li><b>{tokens(session.files_changed)}</b><small>{session.files_changed === 1 ? "File changed" : "Files changed"}</small></li>{/if}
    </ul>
    {#if live.pinned}<Follow onclick={live.unpin} />{/if}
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
  p,
  ul {
    margin: 0;
    padding: 0;
    color: inherit;
    list-style: none;
  }
  .lead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-width: 0;
  }
  .giant {
    color: var(--tile-ink);
    font: 700 clamp(52px, 20cqi, 84px) / 0.85 var(--font-code);
    letter-spacing: -0.06em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .pct {
    color: var(--tile-accent-ink);
    font-size: 0.6em;
    letter-spacing: 0;
  }
  .side {
    display: none;
    gap: 4px;
    min-width: 0;
    font: 600 15px/1.15 var(--font-ui);
  }
  .side small {
    overflow: hidden;
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Context as a segmented meter. */
  .segs {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 4px;
    height: 16px;
  }
  .segs i {
    border-radius: 4px;
    background: var(--tile-well-hi);
  }
  .segs i.lit {
    background: var(--tile-accent);
  }
  .small-cost {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    margin-top: auto;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .small-cost span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .small-cost b {
    color: var(--tile-ink);
    font: 700 18px/1 var(--tile-number-font);
  }
  .bento {
    display: none;
  }
  .bento li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 12px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well);
  }
  .bento b {
    font: 700 15px/1.1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .bento small {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .frame > :global(.follow) {
    align-self: flex-start;
  }
  /* Wide: the figure and its meter at the left, the small tiles in a column beside. */
  @container (min-width: 400px) {
    .frame {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto auto;
      align-items: center;
      column-gap: 20px;
      row-gap: 10px;
    }
    .lead {
      grid-row: 2;
      justify-content: flex-start;
    }
    .side {
      display: grid;
    }
    .segs {
      grid-row: 3;
      grid-column: 1;
    }
    .small-cost {
      display: none;
    }
    .bento {
      grid-column: 2;
      grid-row: 1 / 5;
      display: grid;
      gap: 6px;
    }
    .frame > :global(.follow) {
      grid-row: 4;
      grid-column: 1;
    }
  }
</style>
