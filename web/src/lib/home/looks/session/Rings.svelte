<script lang="ts">
  import { money, tokens } from "../../../usage/usage";
  import type { WidgetLookProps } from "../types";
  import Head from "../pipeline/Head.svelte";
  import Ring from "../pipeline/Ring.svelte";
  import Follow from "./Follow.svelte";
  import Idle from "./Idle.svelte";
  import { counted, runtime, sessionName } from "./data";
  import { agentSession } from "./session.svelte";

  /**
   * The agent session as an iOS disk tile: its context inside a ring, what it cost and how
   * long it ran beside it, tool calls and files changed, and on a wide tile its new tokens
   * against cache reads as one split bar.
   */
  let { id, placeholder = false }: WidgetLookProps = $props();
  const live = agentSession();
  const session = $derived(live.session);
  const cost = $derived(session ? money(session.cost_usd, session.cost_source) : "");
  const ran = $derived(session ? runtime(session) : "");
  const fresh = $derived(session ? session.new_tokens / Math.max(1, session.new_tokens + session.cache_read) : 0);
</script>

{#if session}
  <section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
    <Head {id} title="Agent session" icon="pulse">
      {#snippet meta()}{#if live.pinned}<Follow onclick={live.unpin} />{:else}{sessionName(session)}{/if}{/snippet}
    </Head>
    <div class="body">
      <Ring parts={session.context_pct != null ? [[session.context_pct / 100, "var(--tile-accent)"]] : []} size={112} thick={13}>
        {#if session.context_pct != null}<strong class="mid">{session.context_pct}%</strong><small>context</small>
        {:else}<strong class="mid">{tokens(session.new_tokens)}</strong><small>new tokens</small>{/if}
      </Ring>
      <div class="stats">
        {#if cost}<p class="cost"><b>{cost}</b>{#if ran}<span>Spent in {ran}</span>{/if}</p>
        {:else if ran}<p class="cost"><b>{ran}</b><span>Running</span></p>{/if}
        <p class="pair"><span>{counted(session.tool_calls, "tool call")}</span><span>{counted(session.files_changed, "file changed", "files changed")}</span></p>
        {#if session.cache_read}
          <div class="meter">
            <p><span><b>{tokens(session.new_tokens)}</b> new</span><span><b>{tokens(session.cache_read)}</b> cached</span></p>
            <span class="track"><i style:width={`${fresh * 100}%`}></i></span>
          </div>
        {/if}
      </div>
    </div>
    {#if cost}<p class="foot">{cost}</p>{/if}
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
  .body {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    min-height: 0;
  }
  .mid {
    color: var(--tile-ink);
    font: var(--tile-number-weight) 26px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .body small {
    margin-top: 4px;
    color: var(--tile-muted);
    font-size: 11.5px;
  }
  .stats {
    display: none;
    flex: 1;
    gap: 10px;
    min-width: 0;
  }
  .cost {
    display: grid;
  }
  .cost b {
    color: var(--tile-ink);
    font: var(--tile-number-weight) 32px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .cost span,
  .pair {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .cost span {
    margin-top: 4px;
  }
  .pair {
    display: grid;
    gap: 2px;
  }
  .meter {
    display: none;
    gap: 6px;
  }
  .meter p {
    display: flex;
    justify-content: space-between;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .meter b {
    color: var(--tile-ink);
    font-weight: 600;
  }
  /* New tokens in the widget's colour against the cache reads. */
  .track {
    display: block;
    height: 10px;
    border-radius: 999px;
    background: var(--tile-well-hi);
    overflow: hidden;
  }
  .track i {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--tile-accent);
  }
  .foot {
    text-align: center;
    font: 700 15px/1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
  }
  @container (min-width: 400px) {
    .body {
      justify-content: flex-start;
    }
    .stats {
      display: grid;
    }
    .foot {
      display: none;
    }
    .mid {
      font-size: 30px;
    }
  }
  @container (min-width: 560px) {
    .meter {
      display: grid;
    }
  }
</style>
