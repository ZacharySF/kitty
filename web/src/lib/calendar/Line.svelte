<script lang="ts" generics="Name extends string">
  import type { Changes } from "./changes.svelte";

  /** One line of an opened thing: its words, written over where they stand. What `caption` names stands beside it. */
  let { changes, name, label, caption, placeholder, locked = false, bad = false, long = false, list = false, big = false }: {
    changes: Changes<Name>;
    name: Name;
    /** What it is, for who cannot see where it stands. */
    label: string;
    caption?: string;
    placeholder?: string;
    locked?: boolean;
    /** What is written is not understood. */
    bad?: boolean;
    /** It runs on over as many lines as it needs. */
    long?: boolean;
    /** Several things, one a line: Enter begins the next. */
    list?: boolean;
    big?: boolean;
  } = $props();
  const text = $derived(changes.text(name));
  function fit(node: HTMLTextAreaElement, _: string) {
    const set = () => { node.style.height = "0"; node.style.height = `${node.scrollHeight}px`; };
    set();
    return { update: set };
  }
</script>

<label class="line" class:captioned={!!caption}>
  {#if caption}<span>{caption}</span>{/if}
  {#if long || list}
    <textarea rows="1" use:fit={text} value={text} aria-label={label} {placeholder} readonly={locked} spellcheck="false" data-list={list ? "" : undefined}
      oninput={(event) => changes.write(name, event.currentTarget.value)} onfocus={() => changes.enter(name)} onblur={() => changes.leave(name)}></textarea>
  {:else}
    <input class:big class:bad value={text} aria-label={label} aria-invalid={bad ? "true" : undefined} {placeholder} readonly={locked} spellcheck="false" autocomplete="off"
      oninput={(event) => changes.write(name, event.currentTarget.value)} onfocus={() => changes.enter(name)} onblur={() => changes.leave(name)} />
  {/if}
</label>

<style>
  .line {
    display: block;
    min-width: 0;
  }
  .captioned {
    display: grid;
    grid-template-columns: var(--caption) minmax(0, 1fr);
  }
  span {
    color: var(--quiet);
  }
  :global(:root:root:root body) .line :is(input, textarea) {
    display: block;
    width: 100%;
    min-width: 0;
    height: 24px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    outline: 0;
    background: none;
    box-shadow: none;
    color: inherit;
    font: 400 14px / 24px var(--font-ui);
    caret-color: currentcolor;
    resize: none;
    overflow: hidden;
  }
  :global(:root:root:root body) .line :is(input, textarea):not([readonly]):is(:hover, :focus) {
    box-shadow: 0 1px 0 var(--quiet);
  }
  :global(:root:root:root body) .line .big {
    height: 30px;
    margin-bottom: 6px;
    font-size: 22px;
    line-height: 30px;
  }
  :global(:root:root:root body) .line .bad {
    color: var(--quiet);
  }
  .line :is(input, textarea)::placeholder {
    color: var(--quiet);
  }
</style>
