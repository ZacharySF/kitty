<script lang="ts" module>
  /** What the formatting bar offers: its name, what the button shows, and the browser's editing command with its argument. */
  export const FORMATS: readonly [string, string, string, string?][] = [
    ['Bold', 'B', 'bold'], ['Italic', 'I', 'italic'], ['Heading 1', 'H1', 'formatBlock', 'h1'], ['Heading 2', 'H2', 'formatBlock', 'h2'], ['Text', 'Text', 'formatBlock', 'p'],
    ['Bullet list', 'List', 'insertUnorderedList'], ['Numbered list', '1. List', 'insertOrderedList'], ['Quote', 'Quote', 'formatBlock', 'blockquote'],
  ];
  /** What a line may start with to become something, as in the note pages. */
  const MARKS: Record<string, [string, string?]> = {
    '#': ['formatBlock', 'h1'], '##': ['formatBlock', 'h2'], '###': ['formatBlock', 'h3'], '>': ['formatBlock', 'blockquote'],
    '-': ['insertUnorderedList'], '*': ['insertUnorderedList'], '1.': ['insertOrderedList'],
  };
</script>

<script lang="ts">
  import { documentHTML, documentMarkdown } from './notesDocument';
  /** A document's Markdown written as it reads: the text is edited in place and given back as Markdown. */
  let {value, onchange, disabled = false}: {value: string; onchange: (value: string) => void; disabled?: boolean} = $props();
  let surface = $state<HTMLDivElement>(), last: string | null = null;
  $effect(() => {
    if (surface && value !== last) { surface.innerHTML = documentHTML(value); last = value; }
  });
  function changed() { if (!surface) return; last = documentMarkdown(surface); onchange(last); }
  export function command(name: string, argument?: string) {
    surface?.focus(); document.execCommand(name, false, argument); changed();
  }
  function paste(event: ClipboardEvent) {
    // Use real clipboard text only. Do not let foreign HTML introduce scripts/assets.
    event.preventDefault(); command('insertText', event.clipboardData?.getData('text/plain') || '');
  }
  /** Whether the caret stands in a `tag` of this document. */
  function within(tag: string): boolean {
    const node = getSelection()?.anchorNode, found = (node instanceof Element ? node : node?.parentElement)?.closest(tag);
    return !!found && !!surface?.contains(found);
  }
  /** A mark typed at the start of a line, then a space, turns the line into a heading, a list or a quote. */
  function mark(): boolean {
    const selection = getSelection(), node = selection?.anchorNode;
    if (!selection?.isCollapsed || !node || !surface?.contains(node)) return false;
    let line: Node = node;
    while (line.parentNode && line.parentNode !== surface) line = line.parentNode;
    if (line instanceof HTMLElement && ['UL', 'OL', 'PRE'].includes(line.tagName)) return false;
    const range = document.createRange();
    if (line === surface) return false;
    range.selectNodeContents(line);
    range.setEnd(node, selection.anchorOffset);
    const found = MARKS[range.toString()];
    if (!found) return false;
    selection.removeAllRanges(); selection.addRange(range);
    document.execCommand('delete');
    command(...found);
    return true;
  }
  function keyboard(event: KeyboardEvent) {
    if (disabled || event.isComposing) return;
    if (event.key === ' ' && !event.ctrlKey && !event.metaKey && !event.altKey && mark()) { event.preventDefault(); return; }
    // Enter in code is a line of code. Tab nests a list item, and is a tab elsewhere.
    if (event.key === 'Enter' && within('pre')) { event.preventDefault(); command('insertLineBreak'); }
    if (event.key === 'Tab') {
      if (within('li')) { event.preventDefault(); command(event.shiftKey ? 'outdent' : 'indent'); }
      else if (!event.shiftKey) { event.preventDefault(); command('insertText', '\t'); }
    }
    if ((event.ctrlKey || event.metaKey) && ['b', 'i'].includes(event.key.toLowerCase())) {
      event.preventDefault(); command(event.key.toLowerCase() === 'b' ? 'bold' : 'italic');
    }
  }
</script>

<div class="rich-surface reading" class:empty={!value.trim()} data-writing bind:this={surface} contenteditable={!disabled} tabindex={disabled ? -1 : 0} role="textbox" aria-label="Document text" aria-multiline="true" spellcheck="true"
  oninput={changed} onpaste={paste} onkeydown={keyboard} ondrop={event => event.preventDefault()}></div>

<style>
  .rich-surface {
    position: relative;
    flex: 1 0 auto;
    outline: none;
    white-space: pre-wrap;
  }
  .empty::before {
    content: "Start writing";
    position: absolute;
    color: var(--subtle);
    font-size: 16.5px;
    line-height: 1.65;
    pointer-events: none;
  }
  /* How a document reads, here and in its preview. */
  :global(.reading) {
    font-size: 16.5px;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }
  :global(.reading :is(p, li)) {
    margin: 0;
    color: color-mix(in srgb, var(--ink) 92%, transparent);
    white-space: pre-wrap;
  }
  :global(.reading p) {
    min-height: 1.65em;
    max-width: none;
  }
  :global(:root body .reading :is(h1, h2, h3, h4, h5, h6)) {
    margin: 14px 0 4px;
    font-weight: 650;
    font-size: 17px;
  }
  :global(:root body .reading h1) {
    font-size: 25px;
  }
  :global(:root body .reading h2) {
    font-size: 21px;
  }
  :global(.reading :is(ul, ol)) {
    margin: 0;
    padding-left: 24px;
  }
  :global(.reading li) {
    margin-bottom: 5px;
  }
  :global(.reading blockquote) {
    margin: 0;
    padding-left: 16px;
    border-left: 2px solid var(--hairline);
    color: var(--muted);
  }
  :global(.reading pre) {
    margin: 6px 0;
    padding: 13px 16px;
    border-radius: min(12px, var(--r-card));
    background: var(--wash);
    font-size: 14px;
    white-space: pre-wrap;
  }
</style>
