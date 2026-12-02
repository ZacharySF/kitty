<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import type { WidgetLookProps } from "../types";
  import Head from "./Head.svelte";
  import Status from "./Status.svelte";
  import { lead } from "./data";
  import { pipeline } from "./pipeline.svelte";

  /**
   * Applications as stacked pill rows: a stage's glyph, its name (and on a wide tile its one
   * line), its count in a circle of the widget's colour at the end.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = pipeline(() => revision);
  const summary = $derived(data.summary);
  const loaded = $derived(!!summary && !data.error && !!summary.total);
</script>

<section class="home-widget look" aria-labelledby={id}>
  <div class="frame">
  <Head {id} title="Applications" icon={loaded ? "" : "applications"} opens="applications" onopen={() => onview?.("pipeline")}>
    {#snippet meta()}{#if loaded}{summary?.total} active{/if}{/snippet}
  </Head>
  {#if summary && loaded}
    <ul>
      {#each summary.stages as stage (stage.key)}
        {@const line = lead(stage)}
        <li style:--tone={stage.tone}>
          <span class="glyph"><Icon name={stage.icon} size={17} /></span>
          <span class="two"><span class="name">{stage.label}</span>{#if line}<small>{line}</small>{/if}</span>
          <b class="end">{stage.count}</b>
        </li>
      {/each}
    </ul>
  {:else if data.error || summary}<Status error={data.error} {onview} />{/if}
  </div>
</section>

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
  .glyph {
    flex: none;
    display: grid;
    color: color-mix(in srgb, var(--tone) 65%, var(--tile-ink));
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
    padding: 0 6px;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
    font: 700 12px/1 var(--tile-number-font);
    font-variant-numeric: tabular-nums;
    box-sizing: border-box;
  }
  /* Wide: two columns of taller pills; wider still, each stage's one line. */
  @container (min-width: 400px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    li {
      min-height: 42px;
      gap: 12px;
      padding: 4px 5px 4px 16px;
    }
    .name {
      font-size: var(--fs-label);
      font-weight: 600;
    }
    .end {
      min-width: 32px;
      height: 32px;
      font-size: 14px;
    }
    small {
      display: block;
    }
  }
</style>
