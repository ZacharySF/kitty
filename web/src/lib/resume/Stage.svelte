<script lang="ts">
  import Icon from "../Icon.svelte";
  import type { Desk } from "./desk.svelte";
  import Format from "./Format.svelte";
  import { count } from "./parts";
  import Sheet from "./Sheet.svelte";
  import type { Doc } from "./types";

  /** The real page, redrawn after every change. A click on it writes on the page itself. */
  let { desk, doc }: { desk: Desk; doc: Doc } = $props();
  let large = $state(false);
  let sheets: HTMLElement;
  const drawn = $derived(desk.drawn);
  const look = $derived(desk.look);
</script>

<section class="stage" class:large aria-label="The page" style:--ratio={drawn?.page.ratio ?? 0.773}>
  <div class="sheets" bind:this={sheets}>
    {#if drawn}{#each drawn.page.pages as svg, i (i)}<Sheet {desk} {drawn} {svg} at={i} />{/each}
    {:else if desk.undrawn}<p class="undrawn">{desk.undrawn}</p>{/if}
  </div>
  <div class="under">
    {#if look}
      {#if look.seen}
        <label title="How long a simulated recruiter looks"><span class="said">{look.seconds} s</span><input type="range" min="3" max="60" value={look.seconds} aria-label="Seconds a recruiter looks" oninput={(event) => void desk.lookFor(Number(event.currentTarget.value))} /></label>
        <button type="button" class="icon-button" aria-label="Watch one simulated reader" title="Watch one reader" disabled={Boolean(look.eye)} onclick={() => void desk.watch()}><Icon name="play" size={15} /></button>
        <span class="key"><i class="long"></i>Longest look<i></i>Glance</span>
      {/if}
    {:else if drawn && !drawn.page.fits}<button type="button" class="over" onclick={() => sheets.lastElementChild?.scrollIntoView({ behavior: "smooth" })}>{count(drawn.page.over, "line")} on page 2</button>
    {:else if desk.undrawn && drawn}<span class="over">{desk.undrawn}</span>{/if}
    <span class="gap"></span>
    <button type="button" class="quiet choice" aria-pressed={look !== null} title="Where recruiters look" onclick={() => void desk.toggleLook()}>Recruiter view</button>
    <button type="button" class="icon-button" aria-label="Larger page" title="Larger" aria-pressed={large} onclick={() => (large = !large)}><Icon name="expand" size={15} /></button>
    <Format {desk} {doc} />
  </div>
</section>

<style>
  .stage {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-left: 1px solid var(--hairline);
  }
  .sheets {
    flex: 1;
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 12px;
    min-height: 0;
    padding: 16px 16px 4px;
    overflow: hidden auto;
    scrollbar-width: none;
    container-type: size;
  }
  /* A whole page is in sight; larger, it fills the column and scrolls. */
  .sheets > :global(.sheet) {
    width: min(100cqw, calc(100cqh * var(--ratio)));
  }
  .large > .sheets > :global(.sheet) {
    width: 100cqw;
  }
  .undrawn {
    max-width: 40ch;
    margin: 80px 0 0;
    text-align: center;
  }
  .under {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding: 0 16px;
  }
  .gap {
    flex: 1;
  }
  .said,
  .over {
    color: var(--muted);
    font-size: var(--fs-control);
    font-variant-numeric: tabular-nums;
  }
  .over {
    padding: 0;
    background: none;
    color: var(--warning);
  }
  label {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  label .said {
    min-width: 4ch;
  }
  input {
    width: 120px;
    padding: 0;
  }
  .key {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  /* The colours of the picture itself (eyes.ts). */
  .key i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: rgb(58 124 196);
  }
  .key .long {
    background: rgb(222 64 38);
  }
  .key i:last-of-type {
    margin-left: 6px;
  }
  @container resumes (width < 1240px) {
    .key {
      display: none;
    }
  }
</style>
