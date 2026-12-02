<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import { money, tokens } from "../../../usage/usage";
  import type { WidgetLookProps } from "../types";
  import Head from "../pipeline/Head.svelte";
  import Ring from "../pipeline/Ring.svelte";
  import Follow from "./Follow.svelte";
  import Idle from "./Idle.svelte";
  import { agentIcon, counted, runtime, sessionName } from "./data";
  import { agentSession } from "./session.svelte";

  /**
   * The agent session as stacked pill rows: a glyph, a name and (on a wide tile) one line,
   * the figure in a circle of the widget's colour at the end: context, cost, tool calls, and
   * the session itself with how long it ran.
   */
  type Row = { icon: string; name: string; lead: string; end: string; ring?: number };
  let { id, placeholder = false }: WidgetLookProps = $props();
  const live = agentSession();
  const session = $derived(live.session);
  const rows = $derived.by<Row[]>(() => {
    if (!session) return [];
    const cost = money(session.cost_usd, session.cost_source);
    const ran = runtime(session);
    return [
      ...(session.context_pct != null ? [{ icon: "pulse", name: "Context", lead: `${100 - session.context_pct}% left`, end: `${session.context_pct}`, ring: session.context_pct }] : []),
      ...(cost ? [{ icon: "timer", name: "Spent", lead: ran ? `in ${ran}` : "", end: cost }] : []),
      { icon: "terminal", name: "Tool calls", lead: counted(session.files_changed, "file changed", "files changed"), end: tokens(session.tool_calls) },
      { icon: agentIcon(session), name: sessionName(session), lead: session.model ?? session.label, end: ran },
    ];
  });
</script>

{#if session}
  <section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
    <Head {id} title="Agent session">
      {#snippet meta()}{#if live.pinned}<Follow onclick={live.unpin} />{:else}{session.label}{/if}{/snippet}
    </Head>
    <ul>
      {#each rows as row (row.name)}
        <li>
          <span class="glyph"><Icon name={row.icon} size={17} /></span>
          <span class="two"><span class="name">{row.name}</span>{#if row.lead}<small>{row.lead}</small>{/if}</span>
          {#if row.ring != null}
            <span class="ringed"><Ring parts={[[row.ring / 100, "var(--tile-accent)"]]} size={32} thick={3}><b class="in">{row.end}</b></Ring></span>
            <b class="end plain">{row.end}%</b>
          {:else if row.end}<b class="end">{row.end}</b>{/if}
        </li>
      {/each}
    </ul>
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
    gap: 8px;
    min-width: 0;
    min-height: 0;
  }
  ul {
    flex: 1;
    display: grid;
    align-content: center;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 30px;
    padding: 2px 3px 2px 12px;
    border-radius: 999px;
    background: var(--tile-well);
    box-sizing: border-box;
  }
  /* Narrow: three rows; the session's own row waits for a wider tile. */
  li:nth-child(n + 4) {
    display: none;
  }
  .glyph {
    flex: none;
    display: grid;
    color: var(--tile-accent-ink);
  }
  .two {
    flex: 1;
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .name {
    overflow: hidden;
    font: 500 12.5px/1.2 var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    display: none;
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .end {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    padding: 0 8px;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
    font: 700 12px/1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    box-sizing: border-box;
  }
  .ringed {
    display: none;
  }
  .in {
    color: var(--tile-ink);
    font: 700 11px/1 var(--tile-number-font);
  }
  @container (min-width: 400px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    li {
      min-height: 44px;
      gap: 12px;
      padding: 4px 6px 4px 16px;
    }
    li:nth-child(n + 4) {
      display: flex;
    }
    .name {
      font-size: var(--fs-label);
      font-weight: 600;
    }
    small {
      display: block;
    }
    .end {
      height: 32px;
      min-width: 32px;
      font-size: 13px;
    }
    .ringed {
      display: block;
    }
    .end.plain {
      display: none;
    }
  }
</style>
