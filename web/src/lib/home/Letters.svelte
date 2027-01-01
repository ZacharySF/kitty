<script lang="ts">
  import { flip } from "svelte/animate";
  import { fade, fly } from "svelte/transition";
  import { still } from "../motion";
  import type { RikaDraft } from "../rika/rika";
  import { lettersWord } from "./things";
  import type { Waiting } from "./waiting.svelte";

  /**
   * What Rika needs a yes for, beside the cat: her questions, a line each, and how many letters she wrote. Pointed at or pressed,
   * the letters open upwards: who gets each, what about, and Send all.
   */
  let { waiting, said, open = $bindable(), onread, onask }: {
    waiting: Waiting;
    said: string | null;
    open: boolean;
    /** One is to be read. */
    onread: (letter: RikaDraft) => void;
    /** One of her questions is to be answered. */
    onask: () => void;
  } = $props();
  /** They stay a moment longer than the pointer, in ms. */
  const LINGERS = 380;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let list = $state<HTMLElement>();
  const point = (on: boolean) => { clearTimeout(timer); if (on) open = true; else timer = setTimeout(() => (open = false), LINGERS); };
  $effect(() => () => clearTimeout(timer));
  $effect(() => { if (!waiting.letters.length) open = false; });
  export const focus = () => list?.querySelector<HTMLElement>("button")?.focus();
  /** "jordan.lee" of "jordan.lee@studygroup.example". */
  const who = ({ to }: RikaDraft) => to.split("@")[0];
</script>

<div data-on-art={waiting.asks.length || waiting.letters.length ? "" : undefined}>
  {#each waiting.asks as ask (ask.key)}
    <button type="button" class="thing-row" class:said={said === ask.key || open} inert={said === ask.key || open} aria-hidden={said === ask.key || open || undefined} title={ask.name} onclick={onask}><b>{ask.name}</b></button>
  {/each}
  {#if waiting.letters.length}
    <!-- svelte-ignore a11y_no_static_element_interactions (the button in it opens it by key) -->
    <div class="letters" class:open onpointerenter={() => { if (open) point(true); }} onpointerleave={() => point(false)}>
      <div class="up" inert={!open} aria-hidden={!open || undefined} bind:this={list}>
        <div data-on-art>
          <ul aria-label="Letters to send">
            {#each waiting.letters as letter (letter.id)}
              <li class="thing-row" animate:flip={{ duration: still() ? 0 : 500 }} in:fade={{ duration: still() ? 0 : 400 }} out:fly={{ x: 60, duration: still() ? 0 : 500 }}>
                <button type="button" title={letter.to} onclick={() => onread(letter)}><b>{who(letter)}</b><small>{letter.subject.replace(/^Re:\s*/i, "")}</small></button>
              </li>
            {/each}
          </ul>
          <button type="button" class="button primary" disabled={waiting.busy} onclick={() => void waiting.send(waiting.letters)}>Send all</button>
        </div>
      </div>
      <button type="button" class="thing-row head" class:said={said === "letters" && !open} inert={said === "letters" && !open} aria-hidden={(said === "letters" && !open) || undefined} aria-expanded={open} onpointerenter={() => point(true)} onclick={() => { clearTimeout(timer); open = true; }}>{lettersWord(waiting.letters.length)}</button>
    </div>
  {/if}
</div>

<style>
  .letters {
    position: relative;
  }
  /* What is over it stays reachable while the pointer goes there. */
  .up {
    position: absolute;
    bottom: 100%;
    left: 0;
    width: max-content;
    max-width: calc(50cqw - 74.5 * var(--dot) - 88px);
    padding-top: 10px;
    opacity: 0;
    transform: translateY(10px);
    transition: opacity 400ms, transform 500ms cubic-bezier(0.4, 0, 0.2, 1);
    pointer-events: none;
  }
  /* The clear ground behind what opens over it ends at it. */
  .head {
    position: relative;
  }
  .open .up {
    opacity: 1;
    transform: none;
    pointer-events: auto;
  }
  /* Wider than its words, or it would cut the ring around them. */
  .letters .up ul {
    max-height: calc(100cqh - 260px);
    margin-inline: -4px;
    padding-inline: 4px;
    overflow: hidden auto;
  }
  :global(:root body) .up .button.primary {
    height: 26px;
    margin: 6px 0;
    padding: 0 11px;
    font-size: 13px;
  }
</style>
