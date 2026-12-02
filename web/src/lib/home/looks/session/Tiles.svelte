<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import { money, tokens } from "../../../usage/usage";
  import type { WidgetLookProps } from "../types";
  import Head from "../pipeline/Head.svelte";
  import Follow from "./Follow.svelte";
  import Idle from "./Idle.svelte";
  import { sessionName } from "./data";
  import { agentSession } from "./session.svelte";

  /**
   * The agent session as a smart-home grid: its context as a slider tile filled to the share
   * used, then a tile each for what it cost, tool calls and files changed, as many as the
   * tile's width holds.
   */
  let { id, placeholder = false }: WidgetLookProps = $props();
  const live = agentSession();
  const session = $derived(live.session);
  const cells = $derived(
    session
      ? [
          ...(money(session.cost_usd, session.cost_source) ? [{ value: money(session.cost_usd, session.cost_source), label: "Spent", icon: "timer" }] : []),
          { value: tokens(session.tool_calls), label: "Tool calls", icon: "terminal" },
          { value: tokens(session.files_changed), label: "Files changed", icon: "resumes" },
        ]
      : [],
  );
</script>

{#if session}
  <section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
    <Head {id} title="Agent session" icon="pulse">
      {#snippet meta()}{#if live.pinned}<Follow onclick={live.unpin} />{:else}{sessionName(session)}{/if}{/snippet}
    </Head>
    <div class="grid">
      {#if session.context_pct != null}
        <div class="slider" style:--fill={session.context_pct / 100}>
          <i></i>
          <b>{session.context_pct}%</b>
          <span class="name">Context</span>
        </div>
      {:else}
        <div class="slider"><b>{tokens(session.new_tokens)}</b><span class="name">New tokens</span></div>
      {/if}
      {#each cells as cell (cell.label)}
        <div class="cell">
          <span class="row"><Icon name={cell.icon} size={16} /><b>{cell.value}</b></span>
          <span class="name">{cell.label}</span>
        </div>
      {/each}
    </div>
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
  .grid {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: 6px;
    min-height: 0;
  }
  .grid > * {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 4px;
    min-width: 0;
    padding: 8px 10px;
    border-radius: var(--tile-inner-radius);
    background: var(--tile-well);
    overflow: hidden;
  }
  /* Narrow: the context across the top, the first two tiles under it. */
  .slider {
    grid-column: 1 / -1;
  }
  .grid > .cell:nth-of-type(n + 4) {
    display: none;
  }
  .slider i {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--tile-accent) 55%, transparent);
    transform-origin: left;
    transform: scaleX(var(--fill));
  }
  .slider b,
  .slider span {
    position: relative;
  }
  b {
    color: var(--tile-ink);
    font: var(--tile-number-weight) 18px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .slider b {
    font-size: 26px;
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: var(--tile-muted);
  }
  .row :global(svg) {
    display: none;
  }
  .name {
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 11.5px;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .slider .name {
    color: var(--tile-ink);
  }
  /* Wide: the context slider, then the tiles in one row; wider still, files changed too. */
  @container (min-width: 400px) {
    .grid {
      grid-template-columns: 2fr repeat(2, minmax(0, 1fr));
      grid-template-rows: minmax(0, 1fr);
      gap: 8px;
    }
    .grid > * {
      padding: 12px;
    }
    .slider {
      grid-column: auto;
    }
    .slider b {
      font-size: 32px;
    }
    .row :global(svg) {
      display: block;
    }
    .name {
      font-size: var(--fs-label);
      color: var(--tile-ink);
    }
  }
  @container (min-width: 640px) {
    .grid {
      grid-template-columns: 2fr repeat(3, minmax(0, 1fr));
    }
    .grid > .cell:nth-of-type(n + 4) {
      display: flex;
    }
  }
</style>
