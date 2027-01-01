<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { held, type Bit, type Piece } from "./bits";
  import type { Desk } from "./desk.svelte";
  import { setting, type Faces } from "./face";
  import { bolder, marks, plain, written, type Mark } from "./marks";
  import type { Slot } from "./slot";
  import type { Page } from "./types";

  /**
   * The open piece of the sheet: written in the typeface, size and width it prints in, so its rows end where the paper
   * ends them. When the new drawing of the same words breaks them elsewhere, its breaks are taken over.
   */
  let { desk, bit, slot, page, faces, rows = $bindable(), breaks, go }: {
    desk: Desk;
    bit: Bit;
    slot: Slot;
    page: Page;
    faces: Faces;
    /** How many rows it has now. */
    rows: number;
    /** The letters the rows begin with on a drawing of this very text; null while there is none. */
    breaks: number[] | null;
    /** To the piece beside this one, or the one in the row above or below. */
    go: (way: "before" | "after" | "up" | "down", column: number) => void;
  } = $props();
  const NAMES: Record<Bit["kind"], string> = {
    name: "Your name", headline: "Headline", contact: "How to reach you", section: "Section title", title: "Title", org: "Organisation", tags: "Tools", url: "Link", location: "Place", dates: "Dates",
    note: "Note", line: "Line", item: "Line", text: "Text", label: "Label", skills: "Skills",
  };
  const MARKED = new Set<Bit["kind"]>(["title", "note", "line", "item", "text", "contact"]);

  let box: HTMLElement;
  let frame: HTMLElement;
  const rich = $derived(MARKED.has(bit.kind));
  const saved = $derived(bit.kind === "dates" || bit.kind === "url" ? bit.shows : bit.kind === "tags" || bit.kind === "skills" ? bit.text : desk.newest(bit.at, bit.text));
  /** What stands in the box, as the files would have it. */
  let typed = untrack(() => saved);
  let forced = "";
  let composing = false;
  let empty = $state(untrack(() => !saved));

  const same = (a: string, b: string) => a.replace(/[,\s]+/g, " ").trim() === b.replace(/[,\s]+/g, " ").trim();
  const parts = (text: string): Mark[] => (rich ? marks(text) : [{ text }]);
  const shown = (text: string) => (rich ? plain(text) : text);

  /** Writes a text into the box. `at`: where rows have to end. */
  function paint(text: string, at: number[] = []): void {
    const letters = held(shown(text), bit.kind);
    let from = 0;
    box.replaceChildren(...parts(text).map(({ text: { length }, b, i, url }) => {
      const nodes: Node[] = [];
      const to = from + length;
      for (const end of [...at.filter((one) => one > from && one < to), to]) {
        if (at.includes(from)) nodes.push(document.createElement("br"));
        nodes.push(document.createTextNode(letters.slice(from, end)));
        from = end;
      }
      const outer = document.createElement(b ? "b" : i ? "i" : url ? "u" : "span");
      let inner = outer;
      if (b && i) inner = inner.appendChild(document.createElement("i"));
      if (url) inner.dataset.url = url;
      inner.append(...nodes);
      return b || i || url ? outer : nodes;
    }).flat());
    forced = at.join();
    frame.classList.toggle("forced", at.length > 0);
    empty = !letters;
  }
  /** What the box says now. */
  function read(): Mark[] {
    const found: Mark[] = [];
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      const up = node.parentElement!;
      const has = (tag: string) => Boolean(up.closest(tag)) && box.contains(up.closest(tag));
      found.push({ text: node.data.replace(/\u00a0/g, " ").replace(/\n/g, " "), b: has("b") || undefined, i: has("i") || undefined, url: up.closest<HTMLElement>("[data-url]")?.dataset.url });
    }
    return found;
  }
  const source = (found: Mark[]) => (rich ? written(found) : found.map((one) => one.text).join(""));

  /** The selection, in printed letters. */
  function chosen(): [number, number] {
    const now = getSelection();
    if (!now?.rangeCount || !box.contains(now.anchorNode)) return [0, 0];
    const range = now.getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents(box);
    before.setEnd(range.startContainer, range.startOffset);
    const from = before.toString().length;
    return [from, from + range.toString().length];
  }
  function choose(from: number, to = from): void {
    const spot = (at: number): [Node, number] => {
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let last: Text | null = null;
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
        if (at <= node.length) return [node, Math.max(0, at)];
        at -= node.length;
        last = node;
      }
      return last ? [last, last.length] : [box, 0];
    };
    getSelection()?.setBaseAndExtent(...spot(from), ...spot(to));
  }

  function measure(): void {
    rows = Math.max(1, Math.round(frame.offsetHeight / slot.pitch));
  }
  /** Which letters the rows begin with. */
  function starts(): number[] {
    const found: number[] = [];
    let low = -Infinity;
    let before = 0;
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const tall = frame.getBoundingClientRect().height / rows;
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      for (const word of node.data.matchAll(/[^\s-]+-*|-+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + 1);
        const { top } = range.getBoundingClientRect();
        if (top > low + tall / 2) found.push(before + word.index);
        low = Math.max(low, top);
      }
      before += node.length;
    }
    return found;
  }

  function change(): void {
    if (composing) return;
    const found = read();
    const text = source(found);
    const [, caret] = chosen();
    const wanted = held(shown(text), bit.kind);
    // Signs that became bold, a unit that now belongs to its number, breaks of the drawing before.
    if (forced || box.textContent !== wanted || (rich && JSON.stringify(marks(text)) !== JSON.stringify(marks(written(found))))) {
      let before = 0;
      const head: Mark[] = [];
      for (const one of found) {
        if (before >= caret) break;
        head.push({ ...one, text: one.text.slice(0, caret - before) });
        before += one.text.length;
      }
      const at = shown(text).length === box.textContent!.length ? caret : shown(source(head)).length;
      paint(text);
      choose(at);
    }
    typed = text;
    empty = !box.textContent;
    desk.type(text);
    measure();
  }
  // An undo, or somebody else's change; what is still on its way from here is newer than any answer.
  $effect(() => {
    const text = saved;
    if (desk.waiting(bit.at) || same(text, typed)) return;
    untrack(() => {
      const [, at] = chosen();
      const grown = shown(text).length - shown(typed).length;
      typed = text;
      paint(text);
      choose(Math.min(at + Math.max(0, grown), shown(text).length));
      measure();
    });
  });
  $effect(() => {
    void slot;
    const at = breaks;
    untrack(() => {
      measure();
      if (!at || forced === at.slice(1).join() || !box.textContent || starts().join() === at.join()) return;
      const [from, to] = chosen();
      paint(typed, at.slice(1));
      choose(from, to);
      measure();
    });
  });

  onMount(() => {
    paint(typed);
    box.focus({ preventScroll: true });
    const { caret, all } = desk.sel ?? {};
    if (all) choose(0, box.textContent!.length);
    else choose(caret ?? box.textContent!.length);
    void tick().then(measure);
  });

  /** Which row the caret is in, and how far into it. */
  function row(): { first: boolean; last: boolean; column: number } {
    const [, at] = chosen();
    const begins = starts();
    const now = Math.max(0, begins.findLastIndex((one) => one <= at));
    return { first: now === 0, last: now >= begins.length - 1, column: at - (begins[now] ?? 0) };
  }
  function key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const act = (then: () => void) => {
      event.preventDefault();
      event.stopPropagation();
      then();
    };
    const [idea] = bit.line?.ideas ?? [];
    const ctrl = event.ctrlKey || event.metaKey;
    const name = event.key;
    if (ctrl && name.toLowerCase() === "z") return act(() => void (event.shiftKey ? desk.redo() : desk.undo()));
    if (ctrl && name.toLowerCase() === "b" && rich) return act(bold);
    if (ctrl) return;
    if (name === "Escape") return act(() => void (idea ? desk.answer(idea, false) : desk.select(null)));
    if (name === "Tab") return act(() => void (idea && !event.shiftKey ? desk.answer(idea, true) : go(event.shiftKey ? "before" : "after", 0)));
    if (name === "Enter") return act(() => { if (!empty && !desk.below()) go("after", 0); });
    if (name === "Backspace" && (event.altKey || empty)) return act(() => desk.drop(!event.altKey));
    if ((name === "ArrowUp" || name === "ArrowDown") && event.altKey) return act(() => desk.shift(name === "ArrowUp" ? -1 : 1));
    if (event.altKey || event.shiftKey) return;
    if (name === "ArrowUp" || name === "ArrowDown") {
      const { first, last, column } = row();
      if (name === "ArrowUp" ? first : last) act(() => go(name === "ArrowUp" ? "up" : "down", column));
    } else if (name === "ArrowLeft" || name === "ArrowRight") {
      const [from, to] = chosen();
      if (from === to && to === (name === "ArrowLeft" ? 0 : box.textContent!.length)) act(() => go(name === "ArrowLeft" ? "before" : "after", 0));
    }
  }
  /** Bold and back: what is chosen, else the word at the caret. */
  function bold(): void {
    let [from, to] = chosen();
    const letters = box.textContent!;
    if (from === to) {
      from -= /\S*$/.exec(letters.slice(0, from))![0].length;
      to += /^\S*/.exec(letters.slice(to))![0].length;
    }
    if (from === to) return;
    typed = bolder(source(read()), from, to);
    paint(typed);
    choose(from, to);
    desk.type(typed);
    measure();
  }
  function before(event: InputEvent): void {
    if (/^(?:format|insertParagraph|insertLineBreak|insertFromDrop|history)/.test(event.inputType)) event.preventDefault();
  }
  function paste(event: ClipboardEvent): void {
    event.preventDefault();
    const text = (event.clipboardData?.getData("text/plain") ?? "").replace(/\s+/g, " ");
    if (text.trim()) document.execCommand("insertText", false, text);
  }
  const base = $derived(faces.on[slot.font] ?? faces.hand[0]);
</script>

{#snippet beside(pieces: Piece[])}{#each pieces as piece, i (i)}{#if piece.gap}{" "}{/if}<span style:font-family={faces.on[piece.font].family}>{piece.text}</span>{/each}{/snippet}

{#if slot.bullet !== null}<span class="bullet" style={`left:${slot.bullet}px;top:${slot.y - (0.5 + faces.hand[0].base) * slot.size}px;font-size:${slot.size}px;font-family:${faces.hand[0].family}`}>•</span>{/if}
<div class="line" bind:this={frame} style={`left:${slot.left}px;top:${slot.y - slot.pitch / 2 - base.base * slot.size}px;width:${slot.width}px;font-size:${slot.size}px;line-height:${slot.pitch}px;font-family:${base.family};text-align:${slot.centred ? "center" : "left"};text-indent:${-slot.hang}px;--bold:${faces.hand[1].family};--italic:${faces.hand[2].family};${setting(page.look, bit.kind)}`}
  >{#if slot.lead.length}<span class="beside">{@render beside(slot.lead)}{slot.spaced ? " " : ""}</span>{/if}<!-- svelte-ignore a11y_interactive_supports_focus (an editable text takes the focus by itself) --><span
    class="box" class:empty bind:this={box} contenteditable="plaintext-only" role="textbox" spellcheck="false" aria-label={NAMES[bit.kind]} data-open={bit.id}
    oninput={change} onbeforeinput={before} onkeydown={key} onpaste={paste}
    oncompositionstart={() => (composing = true)} oncompositionend={() => { composing = false; change(); }}></span>{#if slot.tail.length}<span class="beside">{@render beside(slot.tail)}</span>{/if}</div>

<style>
  .line,
  .bullet {
    position: absolute;
    color: #f5f5f7;
  }
  .bullet {
    line-height: 1;
  }
  .line {
    white-space: pre-wrap;
    overflow-wrap: break-word;
  }
  .line:global(.forced) {
    white-space: pre;
  }
  .box {
    outline: none;
    caret-color: #f5f5f7;
    user-select: text;
  }
  /* An empty text has no letters to put the caret between. */
  .empty {
    display: inline-block;
    min-width: 1em;
    text-indent: 0;
  }
  .box :global(b) {
    font-family: var(--bold);
    font-weight: inherit;
  }
  .box :global(i) {
    font-family: var(--italic);
    font-style: normal;
  }
  .box :global(b i) {
    font-family: var(--bold);
    font-style: oblique;
  }
  .box :global(u) {
    text-decoration: none;
  }
</style>
