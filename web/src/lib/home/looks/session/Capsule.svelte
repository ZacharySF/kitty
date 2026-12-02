<script lang="ts">
  import { money, tokens } from "../../../usage/usage";
  import type { WidgetLookProps } from "../types";
  import Head from "../pipeline/Head.svelte";
  import Follow from "./Follow.svelte";
  import Idle from "./Idle.svelte";
  import { runtime, sessionName } from "./data";
  import { agentSession } from "./session.svelte";

  /**
   * The agent session in Material tonal steps: its context fills a battery capsule (standing
   * on a narrow tile), what it cost beside, and capsules one step deeper each for cache
   * reads, new tokens and tool calls.
   */
  let { id, placeholder = false }: WidgetLookProps = $props();
  const live = agentSession();
  const session = $derived(live.session);
  const cost = $derived(session ? money(session.cost_usd, session.cost_source) : "");
  const ran = $derived(session ? runtime(session) : "");
  const pct = $derived(session?.context_pct ?? null);
  const stats = $derived(
    session
      ? [
          ...(session.cache_read ? [{ value: tokens(session.cache_read), label: "cached", name: "Cache reads", step: 30 }] : []),
          { value: tokens(session.new_tokens), label: "new", name: "New tokens", step: 50 },
          { value: tokens(session.tool_calls), label: "tools", name: "Tool calls", step: 74 },
        ]
      : [],
  );
</script>

{#if session}
  <section class="home-widget look" aria-labelledby={id}>
  <div class="frame" class:standing={pct != null}>
    <Head {id} title="Agent session" quiet />
    {#if pct != null}
      <div class="cap" role="img" aria-label={`${pct}% of context used`}>
        <i style:--fill={pct / 100}></i>
        <b class:on={pct >= 22}>{pct}%</b>
        <span class:on={pct >= 86}>context</span>
      </div>
    {/if}
    <p class="cost">
      <b>{cost || tokens(session.new_tokens)}</b>
      <span>{cost ? sessionName(session) : "new tokens"}{#if ran}<em>{ran}</em>{/if}</span>
    </p>
    <ul class="pills">
      {#each stats as stat (stat.label)}
        <li class:deep={stat.step >= 70} style:--step={`${stat.step}%`} title={stat.name}><b>{stat.value}</b><span aria-hidden="true">{stat.label}</span><span class="sr-only">{stat.name}</span></li>
      {/each}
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
  /* The capsule: a battery of context, filled from the left (from the foot when standing). */
  .cap {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 52px;
    padding: 0 20px;
    border-radius: 999px;
    background: var(--tile-well);
    overflow: hidden;
  }
  .cap i {
    position: absolute;
    inset: 0;
    background: var(--tile-accent);
    transform-origin: left;
    transform: scaleX(var(--fill));
  }
  .cap b,
  .cap span {
    position: relative;
    color: var(--tile-ink);
  }
  .cap b {
    font: var(--tile-number-weight) 24px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
  }
  .cap span {
    margin-left: auto;
    font-size: var(--fs-label);
  }
  .cap .on {
    color: var(--tile-on-accent);
  }
  .cost {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .cost b {
    color: var(--tile-ink);
    font: var(--tile-number-weight) 30px/1 var(--tile-number-font);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .cost span {
    overflow: hidden;
    color: var(--tile-muted);
    font-size: var(--fs-label);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .cost em {
    margin-left: 6px;
    color: var(--tile-ink);
    font-style: normal;
    font-weight: 600;
  }
  .pills {
    display: none;
  }
  .pills li {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    padding: 7px 12px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--tile-accent) var(--step), transparent);
    color: var(--tile-ink);
    font-size: 11.5px;
    white-space: nowrap;
  }
  .pills li.deep {
    color: var(--tile-on-accent);
  }
  .pills b {
    font: 600 14px/1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
  }
  .pills span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .frame > :global(.follow) {
    align-self: flex-start;
  }
  /* Narrow: the capsule stands at the left, the cost at the foot beside it. */
  @container (max-width: 399.98px) {
    .frame.standing {
      display: grid;
      grid-template-columns: 52px minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) auto;
      column-gap: 14px;
    }
    .standing .cap {
      grid-row: 1 / 3;
      flex-direction: column;
      justify-content: flex-end;
      height: auto;
      min-height: 96px;
      padding: 0 0 12px;
      border-radius: var(--tile-inner-radius);
    }
    .standing .cap i {
      transform-origin: bottom;
      transform: scaleY(var(--fill));
    }
    .standing .cap b {
      font-size: 15px;
    }
    .standing .cap span {
      display: none;
    }
    .standing .cost {
      grid-column: 2;
      grid-row: 2;
      align-self: end;
    }
    .standing > :global(.follow) {
      grid-column: 2;
      grid-row: 1;
    }
  }
  /* Wide: the capsule across the top, the cost and the step capsules under it. */
  @container (min-width: 400px) {
    .frame {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-rows: auto auto minmax(0, 1fr);
      align-items: center;
      column-gap: 18px;
      row-gap: 10px;
    }
    .cap {
      grid-column: 1 / -1;
    }
    .cost {
      grid-row: 3;
    }
    .pills {
      grid-row: 3;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
      gap: 6px;
    }
    .frame > :global(.follow) {
      grid-column: 1 / -1;
      grid-row: 1;
      justify-self: end;
    }
  }
</style>
