<script lang="ts">
  import { tick } from "svelte";
  import { flip } from "svelte/animate";
  import { fade } from "svelte/transition";
  import { still } from "../motion";
  import type { Row } from "../upNext";
  import { actsOf, dueName, dueWord, todayWord, type Act } from "./things";
  import type { Listed } from "./waiting.svelte";

  /**
   * Things to do, one in a row: its name, what the list does not say already, and, while one is at it, what can be done with it
   * in words. A to-do's name is written anew where it stands.
   */
  let { rows, label, later = false, timed = false, now, reads, onact, onwrite, onleave }: {
    rows: readonly Listed[];
    label: string;
    /** They come after today: dimmer, with their day. */
    later?: boolean;
    /** A focus can begin on a to-do. */
    timed?: boolean;
    now: number;
    /** The day and time in words that are typed for a name, in words; nothing when there is none. */
    reads: (text: string) => string;
    onact: (act: Act, row: Row) => void;
    onwrite: (row: Row, text: string) => void;
    /** Over the first row (-1), under the last (1), or away (0). */
    onleave: (by: -1 | 0 | 1) => void;
  } = $props();
  let list = $state<HTMLUListElement>();
  let writing = $state.raw<{ id: string; text: string } | null>(null);
  /** A finger has no pointer that rests: its first tap on a row shows the words. */
  let tapped = $state<string | null>(null);

  /** The first or the last row, its first word. */
  export const focus = (end: "first" | "last") => light(list?.[end === "first" ? "firstElementChild" : "lastElementChild"]);
  /** The row's words are there once something in it has the keyboard. */
  function light(row: Element | null | undefined) {
    for (const one of [".name", ".acts button"]) row?.querySelector<HTMLElement>(one)?.focus();
  }
  function begin({ id, row }: Listed) {
    writing = { id, text: row.title };
  }
  /** Writes what stands there, or leaves it. */
  function end(keep: boolean, row: Row) {
    const text = writing?.text.trim();
    writing = null;
    if (keep && text && text !== row.title) onwrite(row, text);
  }
  const all = (node: HTMLTextAreaElement) => { node.focus(); node.setSelectionRange(node.value.length, node.value.length); };
  function act(one: Act, listed: Listed) {
    if (one === "change") begin(listed);
    else onact(one, listed.row);
  }
  function press(event: PointerEvent, id: string) {
    // The keyboard stays where it is.
    if (!(event.target as Element).matches("textarea")) event.preventDefault();
    if (event.pointerType === "mouse" || tapped === id) return;
    tapped = id;
    // This tap showed them and does nothing else.
    event.currentTarget!.addEventListener("click", (click) => { click.stopPropagation(); click.preventDefault(); }, { capture: true, once: true });
  }
  function key(event: KeyboardEvent) {
    const button = event.target as HTMLElement, row = button.closest("li")!;
    if (button.matches("textarea") || event.ctrlKey || event.metaKey || event.altKey) return;
    const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key] as -1 | 1 | undefined;
    if (event.key === "Escape") onleave(0);
    else if (!by) return;
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const words = [...row.querySelectorAll("button")];
      words[words.indexOf(button as HTMLButtonElement) + by]?.focus();
    } else {
      const next = by < 0 ? row.previousElementSibling : row.nextElementSibling;
      if (next) light(next);
      else onleave(by);
    }
    event.preventDefault();
  }
</script>

<svelte:window onpointerdown={(event) => { if (!list?.contains(event.target as Node)) tapped = null; }} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the arrows go from word to word; each is a button) -->
<ul bind:this={list} aria-label={label} class:later onkeydown={key}>
  {#each rows as one (one.id)}
    {@const { id, row, done } = one}
    {@const words = row.task || row.reminder || row.once ? actsOf(row, later, timed) : []}
    {@const fact = later ? dueWord(row, now) : todayWord(row, now)}
    <li class:done class:tapped={tapped === id} inert={done} onpointerdown={(event) => press(event, id)} animate:flip={{ duration: still() ? 0 : 300 }} out:fade={{ duration: still() ? 0 : 200 }}>
      {#if writing?.id === id}
        <!-- As wide as what is written. -->
        <span class="name write"><span aria-hidden="true">{writing.text || "\u200b"}</span><textarea rows="1" use:all bind:value={() => writing?.text ?? "", (text) => { if (writing) writing = { id, text }; }} aria-label={`Change: ${row.title}`} autocomplete="off" spellcheck="false" onblur={() => end(true, row)}
          onkeydown={(event) => {
            if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
            event.preventDefault();
            end(event.key === "Enter", row);
            void tick().then(() => onleave(0));
          }}></textarea></span>
        <small>{reads(writing.text) || fact}</small>
      {:else}
        <button type="button" class="name" title={dueName(row)} disabled={!words.length} onclick={() => act(words.includes("change") ? "change" : "open", one)}>{dueName(row)}</button>
        {#if fact}<small>{fact}</small>{/if}
        <span class="acts">{#each words as word (word)}<button type="button" tabindex="-1" aria-label={`${word}: ${dueName(row)}`} onclick={() => act(word, one)}>{word}</button>{/each}</span>
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: baseline;
    gap: 16px;
    min-height: 44px;
    color: var(--ink);
    font: 400 17px / 44px var(--font-ui);
    white-space: nowrap;
  }
  button {
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
  .name {
    min-width: 0;
    overflow: hidden;
    font-size: 28px;
    text-align: left;
    text-overflow: ellipsis;
  }
  .later .name {
    color: color-mix(in srgb, var(--ink) 55%, transparent);
  }
  /* Lower than the name: on its baseline they would make the row higher when they come. */
  small,
  .acts {
    line-height: 36px;
  }
  small {
    flex: none;
    color: var(--muted);
    font-size: 17px;
  }
  .acts {
    display: none;
    flex: none;
    gap: 16px;
    color: var(--muted);
    animation: come 150ms;
  }
  li:is(:focus-within, .tapped):not(.done) .acts {
    display: flex;
  }
  @media (hover: hover) {
    li:hover:not(.done) .acts {
      display: flex;
    }
  }
  .acts button:is(:hover, :focus-visible) {
    color: var(--ink);
  }
  /* The word itself is lit: no ring beside it. */
  .acts button:focus-visible {
    outline: none;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 6px;
  }
  .done .name {
    text-decoration: line-through;
    text-decoration-thickness: 2px;
  }
  .write {
    position: relative;
    /* All of it, in as many lines as it needs. */
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .write span {
    padding-right: 4px;
    visibility: hidden;
  }
  :global(:root:root body) .write textarea {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    box-shadow: none;
    color: inherit;
    font: inherit;
    overflow: hidden;
    white-space: inherit;
    overflow-wrap: inherit;
    resize: none;
  }
  @keyframes come {
    from { opacity: 0; }
  }
  @media (max-width: 760px) {
    li {
      gap: 12px;
    }
    .name {
      font-size: 22px;
    }
  }
</style>
