<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { still } from "../motion";
  import { sizeFor } from "./size";
  import { onward, ROUNDS, type Thing } from "./things";

  /**
   * What waits, said by the line itself: one thing at a time, in its own size, where one types. It goes on to the next by itself
   * while the window is in front; after two rounds it rests on the most urgent one until one does something. `said` is the one
   * that stands there, or
   * will as soon as the line is free.
   */
  let { things, steps, silent, elsewhere, held, hasty, said = $bindable(), onact }: {
    things: readonly Thing[];
    steps: readonly number[];
    /** The place is taken: something is typed, or stands there. */
    silent: boolean;
    /** One is at the things at the edges, or with Rika: all of them stand at their edges. */
    elsewhere: boolean;
    /** The pointer is at the things at the edges: none of them goes now. */
    held: boolean;
    /** It makes room for a letter that is typed. */
    hasty: boolean;
    said: string | null;
    onact: (thing: Thing) => Promise<unknown> | void;
  } = $props();
  /** How long one stands there; how long it comes and goes, by itself and by the arrows. In ms. */
  const STANDS = 6000, SLOW = 900, QUICK = 260;
  let at = $state(0);
  let key = $state<string | null>(null);
  let speed = $state(300);
  /** How often it went on by itself since one did something. */
  let went = $state(0);
  let taken = $state<string | null>(null);
  let front = $state(document.hasFocus() && !document.hidden);
  let wide = $state(0), family = $state("");
  const next = $derived(elsewhere ? null : things[Math.max(0, onward(things, key, at, 0))] ?? null), now = $derived(silent ? null : next);
  $effect(() => { said = next?.key ?? null; });
  function go(by: 1 | -1, ms: number) {
    at = Math.max(0, onward(things, now?.key ?? key, at, by));
    key = things[at]?.key ?? null;
    speed = ms;
  }
  // One timeout at a time, and none while nobody looks.
  $effect(() => {
    if (!now || !front || held || taken || things.length < 2 || went >= ROUNDS * things.length || still()) return;
    const timer = setTimeout(() => {
      went += 1;
      if (went < ROUNDS * things.length) return go(1, SLOW);
      [at, key, speed] = [0, things[0].key, SLOW];
    }, STANDS);
    return () => clearTimeout(timer);
  });
  /** One did something: it begins anew. */
  export const stir = () => { went = 0; };
  export function step(by: 1 | -1) { stir(); go(by, QUICK); }
  /** Does what the word says; ticked, it is seen so before the next one comes. */
  export async function act() {
    if (!now || taken) return;
    stir();
    const { key: done, kind } = now, index = things.indexOf(now);
    if (kind === "due") taken = done;
    await onact(now);
    if (kind !== "due") return;
    [at, key, speed, taken] = [index, null, 700, null];
  }
  const size = $derived(now ? sizeFor(now.name, family, steps, wide - 24 - 10 * (now.fact.length + now.word.length) - 28) : steps[0]);
  onMount(() => {
    family = getComputedStyle(document.body).fontFamily;
    const look = () => { front = document.hasFocus() && !document.hidden; };
    const read = () => { family = getComputedStyle(document.body).fontFamily; };
    window.addEventListener("focus", look);
    window.addEventListener("blur", look);
    document.addEventListener("visibilitychange", look);
    document.fonts.addEventListener("loadingdone", read);
    return () => {
      window.removeEventListener("focus", look);
      window.removeEventListener("blur", look);
      document.removeEventListener("visibilitychange", look);
      document.fonts.removeEventListener("loadingdone", read);
    };
  });
</script>

<div class="place" id="home-says" bind:clientWidth={wide}>
  <!-- A list of one: its words come and go with what is said, and not with the page, which would wait for them. -->
  {#each now ? [now] : [] as thing (thing.key)}
    <button type="button" class="{thing.kind}" class:taken={taken === thing.key} tabindex="-1" data-on-art style:--size={`${size}px`} onpointerdown={(event) => event.preventDefault()} onclick={() => void act()}
      in:fade={{ duration: still() ? 0 : speed }} out:fade={{ duration: still() ? 0 : hasty ? 120 : speed }}><b>{thing.name}</b>{#if thing.fact}<small>{thing.fact}</small>{/if}<small class="does">{thing.word}</small></button>
  {/each}
</div>

<style>
  .place {
    position: absolute;
    inset: 0 0 auto 12px;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    pointer-events: none;
  }
  button {
    grid-area: 1 / 1;
    justify-self: start;
    display: flex;
    align-items: baseline;
    gap: 14px;
    max-width: 100%;
    padding: 0;
    background: none;
    color: color-mix(in srgb, var(--ink) var(--said, 30%), transparent);
    font: 400 var(--size) / calc(1.273 * var(--size)) var(--font-ui);
    white-space: nowrap;
    pointer-events: auto;
    transition: color 300ms;
  }
  button:not(.taken):hover {
    color: color-mix(in srgb, var(--ink) calc(var(--said, 30%) + 16%), transparent);
  }
  b {
    overflow: hidden;
    font-weight: 400;
    text-overflow: ellipsis;
  }
  small {
    color: var(--subtle);
    font-size: 19px;
    line-height: 24px;
  }
  .does {
    color: var(--muted);
  }
  .taken {
    color: var(--ink);
  }
  .taken b {
    text-decoration: line-through;
    text-decoration-thickness: 2px;
  }
  /* A phone has no room for it in one line. */
  @media (max-width: 760px) {
    button {
      flex-wrap: wrap;
      row-gap: 4px;
      text-align: left;
      white-space: normal;
    }
  }
</style>
