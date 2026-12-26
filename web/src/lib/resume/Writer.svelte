<script lang="ts">
  import { onMount } from "svelte";

  /**
   * A text box that grows with its words. Enter and Escape finish it; a line of a resume has no line breaks (`multiline`
   * keeps them). While `waiting`, some of the text is still on its way to the server, so an older answer must not replace
   * it; after that a different wording is an undo or somebody else's change, and it wins. `loose` keeps a comma typed at
   * the end of a list.
   */
  let { value, label, ontext, ondone, caret, waiting = false, loose = false, multiline = false, focus = true, bare = false, placeholder = "" }: {
    value: string;
    label: string;
    ontext: (text: string) => void;
    ondone?: () => void;
    caret?: number;
    waiting?: boolean;
    loose?: boolean;
    multiline?: boolean;
    focus?: boolean;
    /** Without a field's look: writing on the page itself. */
    bare?: boolean;
    placeholder?: string;
  } = $props();

  const plain = (text: string) => (loose ? text.replace(/[,\s]+/g, " ") : text.replace(/\s+/g, " ")).trim();
  let typed = $state<string | null>(null);
  const text = $derived(typed !== null && (waiting || plain(typed) === plain(value)) ? typed : value);
  let box: HTMLTextAreaElement;

  const fit = () => {
    box.style.height = "0";
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  };
  $effect(() => {
    void text;
    fit();
  });
  onMount(() => {
    if (focus) {
      box.focus({ preventScroll: true });
      const at = caret ?? box.value.length;
      box.setSelectionRange(at, at);
    }
    let width = box.clientWidth;
    const wider = new ResizeObserver(() => {
      if (width === (width = box.clientWidth)) return;
      fit();
    });
    wider.observe(box);
    return () => wider.disconnect();
  });

  function change(next: string) {
    typed = next;
    ontext(next);
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Escape" || (event.key === "Enter" && !multiline && !event.isComposing)) {
      event.preventDefault();
      event.stopPropagation();
      ondone?.();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
      event.preventDefault();
      event.stopPropagation();
      const { selectionStart: from, selectionEnd: to } = box;
      const bold = text.slice(from - 2, from) === "**" && text.slice(to, to + 2) === "**";
      change(bold ? text.slice(0, from - 2) + text.slice(from, to) + text.slice(to + 2) : `${text.slice(0, from)}**${text.slice(from, to)}**${text.slice(to)}`);
      requestAnimationFrame(() => box.setSelectionRange(bold ? from - 2 : from + 2, bold ? to - 2 : to + 2));
    }
  }
</script>

<textarea bind:this={box} class:bare rows="1" spellcheck="true" aria-label={label} {placeholder} value={text} onkeydown={key}
  oninput={(event) => change(multiline ? event.currentTarget.value : event.currentTarget.value.replace(/\s*\n\s*/g, " "))}></textarea>

<style>
  textarea {
    display: block;
    width: 100%;
    min-height: 0;
    overflow: hidden;
    resize: none;
    font: inherit;
    line-height: inherit;
  }
  /* A soft well, as soft as the card it is in. */
  :global(:root body) textarea:not(.bare) {
    padding: 6px 10px;
    border-color: transparent;
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  :global(:root body) textarea.bare.bare {
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    color: inherit;
    outline: 0;
  }
</style>
