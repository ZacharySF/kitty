<script lang="ts">
  import { untrack } from "svelte";
  import { still } from "../motion";
  import type { News } from "./things";

  /** One line of news. When other news takes its place its upper half falls over it, as on the board of a station. */
  let { news, onopen }: { news: News; onopen: () => void } = $props();
  /** What stood there, while it falls. */
  let old = $state.raw<News | null>(null);
  let seen = untrack(() => news);
  let falling = $state<HTMLElement>(), rising = $state<HTMLElement>();
  $effect(() => {
    const now = news;
    untrack(() => {
      if (now.key !== seen.key && !still()) old = seen;
      seen = now;
    });
  });
  $effect(() => {
    if (!old || !falling || !rising) return;
    const fall = falling.animate([{ transform: "rotateX(0deg)" }, { transform: "rotateX(-90deg)" }], { duration: 520, easing: "cubic-bezier(0.11, 0, 0.5, 0)", fill: "forwards" });
    const rise = rising.animate([{ transform: "rotateX(90deg)" }, { transform: "rotateX(0deg)" }], { duration: 620, delay: 520, easing: "cubic-bezier(0.33, 1, 0.68, 1)", fill: "both" });
    rise.onfinish = () => { old = null; };
    return () => { fall.cancel(); rise.cancel(); };
  });
</script>

{#snippet face(one: News)}<span class="face"><b>{one.title}</b><small>{one.company}{one.said ? `, ${one.said}` : ""}</small></span>{/snippet}

<button type="button" onclick={onopen} aria-label={`${news.title}, ${news.company}${news.said ? `, ${news.said}` : ""}`}>
  {@render face(news)}
  {#if old}
    <!-- Its lower half stands until the new one comes over it. -->
    <span class="half lower" aria-hidden="true">{@render face(old)}</span>
    <span class="half upper" bind:this={falling} aria-hidden="true">{@render face(old)}</span>
    <span class="half lower" bind:this={rising} aria-hidden="true">{@render face(news)}</span>
  {/if}
</button>

<style>
  button {
    position: relative;
    perspective: 900px;
  }
  .face {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
    height: 30px;
  }
  .half {
    position: absolute;
    inset: 0;
    background: var(--solid-void);
    backface-visibility: hidden;
  }
  .upper {
    clip-path: inset(0 0 50%);
  }
  .lower {
    clip-path: inset(50% 0 0);
  }
</style>
