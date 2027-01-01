<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { sizeFor } from "./size";

  /**
   * A line without a field around it: large words and a caret that fades. It is a text field all the same; its words and its
   * caret are drawn under it, so that the caret can be as drawn and a word can stand after what is typed. What is too long
   * gets smaller in the steps given and then goes on in the next line.
   */
  let { text = $bindable(), label, describedby, steps, shown, word = "", onword, onkeydown, middle = false, row = false, quiet = false, away = false }: {
    text: string;
    /** What the line is for, said to who cannot see it. */
    label: string;
    /** The id of what else stands there. */
    describedby?: string;
    /** The sizes it may have, in px, the largest first. */
    steps: readonly number[];
    /** Words that stand there instead of what is typed: what is heard, or what is just leaving. */
    shown?: string;
    /** What Enter does, in one grey word. */
    word?: string;
    /** The word was pressed. */
    onword?: () => void;
    onkeydown: (event: KeyboardEvent) => void;
    middle?: boolean;
    /** It is the last row of a list. */
    row?: boolean;
    /** Already sent. */
    quiet?: boolean;
    /** Faded out. */
    away?: boolean;
  } = $props();
  let field = $state<HTMLTextAreaElement>();
  let wide = $state(0);
  let family = $state("");
  /** Where the caret is; null while something is marked. */
  let at = $state<number | null>(0);
  /** Room for the word, in px. */
  const ROOM = 100;
  const words = $derived(shown ?? text);
  const size = $derived(sizeFor(words, family, steps, wide - (word ? ROOM : 4)));
  const caret = $derived(shown === undefined ? at : words.length);

  export const focus = () => field?.focus({ preventScroll: true });
  export const has = (target: EventTarget | null) => target === field;
  /** The next letter takes the place of what stands there. */
  export const replace = () => field?.select();
  /** Empties it so that the field's own undo brings it back. */
  export function clear() {
    field?.select();
    document.execCommand("delete");
  }
  function look() {
    if (!field || document.activeElement !== field) return;
    at = field.selectionStart === field.selectionEnd ? field.selectionEnd : null;
  }
  /** The words as they were typed last. */
  let typed = "";
  function input() {
    typed = field!.value;
    look();
  }
  // Words that come from elsewhere have the caret at their end: an engine may leave it at their start.
  $effect(() => {
    if (text === typed) return;
    typed = text;
    untrack(() => { at = text.length; });
    void tick().then(() => field?.setSelectionRange(text.length, text.length));
  });
  onMount(() => {
    const read = () => { family = getComputedStyle(field!).fontFamily; };
    read();
    // The theme's face comes after the page.
    document.fonts.addEventListener("loadingdone", read);
    document.addEventListener("selectionchange", look);
    return () => {
      document.fonts.removeEventListener("loadingdone", read);
      document.removeEventListener("selectionchange", look);
    };
  });
</script>

<div class="line" class:middle class:row class:quiet class:away style:--size={`${size}px`} bind:clientWidth={wide}>
  <textarea bind:this={field} bind:value={text} rows="1" aria-label={label} aria-describedby={describedby} autocomplete="off" spellcheck="false" enterkeyhint="go" data-own-caret data-waits={text ? undefined : ""} oninput={input} {onkeydown}></textarea>
  <div class="drawn" data-on-art>
    <span class="words" aria-hidden="true">{#if caret === null}{words}{:else}{words.slice(0, caret)}{#key caret}<u></u>{/key}{words.slice(caret)}{/if}{"\u200b"}</span>{#if word}<button type="button" tabindex="-1" aria-live="polite" title="Tab" onpointerdown={(event) => event.preventDefault()} onclick={onword}>{word}</button>{/if}
  </div>
</div>

<style>
  .line {
    position: relative;
    color: var(--ink);
    --leading: 1.273;
    font: 400 var(--size) / calc(var(--leading) * var(--size)) var(--font-ui);
    transition: opacity 300ms ease;
  }
  .middle {
    --leading: 1.429;
    text-align: center;
  }
  .row {
    --leading: 1.5714;
  }
  .middle .drawn {
    margin: 0 auto;
  }
  .away {
    opacity: 0;
    transition-duration: 700ms;
  }
  .quiet {
    color: var(--subtle);
  }
  /* As wide as its words: darkness stands behind them, not across the page. */
  .drawn {
    position: relative;
    width: fit-content;
    max-width: 100%;
    min-height: calc(var(--leading) * var(--size));
    pointer-events: none;
  }
  .words {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  :global(:root:root body) .line textarea {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    box-shadow: none;
    color: transparent;
    caret-color: transparent;
    font: inherit;
    text-align: inherit;
    text-shadow: none;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    resize: none;
  }
  .line textarea::selection {
    background: color-mix(in srgb, var(--ink) 26%, transparent);
    color: transparent;
  }
  /* It takes no room between the letters. */
  u {
    position: absolute;
    width: 2px;
    height: var(--size);
    margin: calc(((var(--leading) - 1) / 2 + 0.045) * var(--size)) 0 0 2px;
    background: currentcolor;
    animation: breathe 1.5s ease-in-out infinite alternate;
  }
  button {
    margin-left: 18px;
    padding: 0;
    background: none;
    color: var(--muted);
    font: 400 17px / 24px var(--font-ui);
    white-space: nowrap;
    pointer-events: auto;
    animation: come 400ms ease;
  }
  button:hover {
    color: var(--ink);
  }
  @keyframes breathe {
    0%,
    30% { opacity: 1; }
    100% { opacity: 0.12; }
  }
  @keyframes come {
    from { opacity: 0; }
  }
</style>
