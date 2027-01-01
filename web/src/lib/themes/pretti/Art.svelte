<script lang="ts">
  import { holds } from "../cover/cover.svelte";
  import { paced } from "../cover/paced.svelte";
  import { stage } from "../stage.svelte";
  import type { Chalk } from "./chalk";
  import { HEART, cover } from "./cover";

  /**
   * Home: the upper screen of the cover, still and under a veil; only its heart beats, twice every 2.6 s, and the veil
   * thins over it with the beat. Every other page: black, and the wall's marker drawings on it, one after the other
   * drawn along its line in 2 s; it stays for 20 s and fades.
   */
  $effect(() => void cover.load());
  const [x, y, width, height] = HEART.box, [mx, my] = HEART.middle, u = (value: number) => `calc(${value} * var(--u))`;
  const heart = `left: ${u(x)}; top: ${u(y)}; width: ${u(width)}; transform-origin: ${u(mx - x)} ${u(my - y)}`;

  const EVERY = 4.1, DRAW = 2, STAY = 20, FADE = 2;
  /** Five stand there and the sixth is being drawn when the theme is put on. */
  let time = $state(5 * EVERY + 1.1);
  $effect(() => {
    if (stage.still || stage.home || stage.empty || !cover.pieces) return;
    let before = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      time += (now - before) / 1000;
      before = now;
    }, 50);
    return () => clearInterval(timer);
  });
  const age = (n: number) => { const since = time - n * EVERY, round = EVERY * cover.pieces!.chalk.length; return since < 0 ? Infinity : since % round; };
  const there = (n: number) => { const old = age(n); return old < DRAW + STAY ? 1 : Math.max(0, 1 - (old - DRAW - STAY) / FADE); };
  const drawn = (one: Chalk, n: number) => (sheet: HTMLCanvasElement) => {
    const pen = sheet.getContext("2d")!;
    const far = $derived(stage.still ? 1 : Math.min(1, age(n) / DRAW));
    $effect(() => one.draw(pen, far));
  };
</script>

{#if cover.pieces}
  <div class="art" class:out={!stage.home}>
    <div class="cover" {@attach paced(30, () => stage.home)}>
      <div class="sheet" {@attach holds(cover.pieces.picture)}></div>
      <img src={cover.pieces.heart} alt="" style={heart} />
      <div class="veil"></div>
      <img class="lit" src={cover.pieces.heart} alt="" style={heart} />
    </div>
  </div>
  <div class="art chalk" class:out={stage.home || stage.empty}>
    {#each cover.pieces.chalk as one, n (n)}
      <canvas {...one.pixels} style="left: {(one.left / 1536) * 100}vw; top: {(one.top / 830) * 100}vh; width: {one.width}px; height: {one.height}px" style:opacity={there(n)} {@attach drawn(one, n)}></canvas>
    {/each}
  </div>
{/if}

<style>
  .art,
  .art * {
    position: absolute;
  }
  .art,
  .sheet,
  .veil {
    inset: 0;
  }
  .art {
    transition: opacity 0.8s ease, visibility 0s;
  }
  .chalk {
    opacity: 0.34;
  }
  .out {
    visibility: hidden;
    opacity: 0;
    transition: opacity 0.8s ease, visibility 0s 0.8s;
  }
  .cover {
    --side: max(100vw, 140vh);
    --u: calc(var(--side) / 1536);
    top: calc(-438 * var(--u));
    left: calc(50vw - var(--side) / 2);
    width: var(--side);
    height: var(--side);
  }
  .sheet > :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .veil {
    background: color-mix(in srgb, var(--solid-void) 58%, transparent);
  }
  img {
    animation: swell 2.6s infinite;
  }
  .lit {
    opacity: 0;
    animation-name: swell, lit;
  }
  @keyframes swell {
    0% {
      transform: scale(1);
      animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1);
    }
    7% {
      transform: scale(1.03);
      animation-timing-function: cubic-bezier(0.4, 0, 0.6, 1);
    }
    17% {
      transform: scale(1.004);
      animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1);
    }
    24% {
      transform: scale(1.03);
      animation-timing-function: cubic-bezier(0.4, 0, 0.5, 1);
    }
    46%,
    100% {
      transform: scale(1);
    }
  }
  @keyframes lit {
    0%,
    50%,
    100% {
      opacity: 0;
      animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1);
    }
    7%,
    24% {
      opacity: 0.31;
      animation-timing-function: cubic-bezier(0.4, 0, 0.6, 1);
    }
    17% {
      opacity: 0.08;
      animation-timing-function: cubic-bezier(0.3, 0, 0.3, 1);
    }
  }
</style>
