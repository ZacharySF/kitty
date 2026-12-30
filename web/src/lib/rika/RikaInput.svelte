<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { watchPen } from "../ink/nativePen";
  import Pad from "../ink/Pad.svelte";
  import { still } from "../motion";
  import { emptyDocument } from "../notesCanvas";
  import { bringsAddress, draggedText, onFiles } from "../dragged";
  import { pastedPictures } from "../home/picture";
  import Icon from "../Icon.svelte";
  import Select from "../ui/Select.svelte";
  import { SpaceHold } from "./hold";
  import { activeModules } from "../modules.svelte";
  import { brain, THINKING_LABELS, type Thinking } from "./brain.svelte";
  import { blindModel, modelOptions, nearestThinking, thinkingChoices } from "./models";
  import { MOST, readFor, WORKS } from "./pictures";
  import { downloadLabel, voiceEnabled } from "./rika";
  import RikaMark from "./RikaMark.svelte";
  import RikaPictures from "./RikaPictures.svelte";
  import { rika } from "./session.svelte";

  /**
   * Rika's field, at the foot of her page and of her dock, and home's. Type and press Enter (or the arrow) to ask;
   * Shift Enter makes a line. It is one line and grows with its text to eight, then it scrolls. Pictures and text files
   * pasted or dropped on it come along: a picture small above the words, a text file as its words. Hold
   * Space to talk (a tap types a space): Rika listens while it is held and sends what you said when you let go; a very
   * long hold turns into a brain dump that keeps listening, with its transcript in the conversation, until Space is
   * pressed again; the microphone starts one directly. Both are the voice module's: without it Space types and there is
   * no microphone. Escape drops what is being said. While Rika listens or writes, the mark turns and the field's edge
   * takes the accent. Two quiet menus choose the model Rika talks on (Auto, the tier models by request, or one model of
   * her brain's catalog) and how hard she thinks (the levels that model accepts). `large` is home's: taller, with the
   * grain of the theme's colours; `onsent` runs once a request (typed or spoken) is on its way.
   *
   * When the pen comes over the words the field opens to a strip to draw on. The drawing goes along like a picture. An empty
   * strip closes once the pen has gone or something is typed.
   */
  let { large = false, onsent }: { large?: boolean; onsent?: () => void } = $props();
  onMount(() => {
    if (large) rika.error = "";
    brain.load().catch(() => {});
    brain.models().catch(() => {});
  });
  const current = $derived(brain.current);
  const models = $derived(current ? modelOptions(brain.catalog, current.model) : []);
  const levels = $derived(current ? thinkingChoices(brain.catalog, current.model, current.thinking_levels) : []);
  const thinkingOptions = $derived(levels.map((level) => ({ value: level, label: THINKING_LABELS[level] })));
  async function setModel(model: string) {
    if (!current) return;
    // An effort the new model lacks becomes the nearest it has, saved with it.
    const thinking = nearestThinking(current.thinking, thinkingChoices(brain.catalog, model, current.thinking_levels));
    try {
      await brain.save({ model, thinking });
    } catch (cause) {
      rika.error = (cause as Error).message;
    }
  }
  async function setThinking(level: string) {
    try {
      await brain.save({ thinking: level as Thinking });
    } catch (cause) {
      rika.error = (cause as Error).message;
    }
  }
  let input = $state<HTMLTextAreaElement>();
  let box = $state<HTMLElement>();
  const listening = $derived(rika.listening);
  /** Without the voice module Space only types and there is no brain dump. */
  const voiceOn = $derived(voiceEnabled(activeModules));
  /** While listening the field shows what Rika hears (as its placeholder, so nothing is typed). */
  const heard = $derived.by(() => {
    const voice = rika.voice;
    if (voice.phase === "idle") return "Ask Rika…";
    if (voice.phase === "loading" && rika.model) return `Getting the voice model ready, ${downloadLabel(rika.model.received, rika.model.total)}`;
    if (voice.phase === "finishing") return voice.partial || "…";
    const latest = voice.partial || voice.segments.at(-1)?.text || "";
    return latest ? latest.split(" ").slice(-14).join(" ") : voice.mode === "dump" ? "Brain dump, listening…" : "Listening…";
  });

  // ------------------------------------------------------------- how much room the words take
  let width = $state(1000);
  let height = $state(0);
  const narrow = $derived(width <= 600);
  /** The words went past one line. They get more width for it and might fit in one again, so this holds until the field is empty. */
  let tall = $state(false);
  $effect(() => { tall = !!rika.draft && (untrack(() => tall) || height > 60); });

  export function focus() {
    input?.focus();
  }

  /** Where the last Space press typed its space, so a hold can take it back. */
  let typedAt: number | null = null;
  const hold = new SpaceHold({
    type: () => {
      if (!input) return;
      typedAt = input.selectionStart ?? rika.draft.length;
      input.setRangeText(" ", typedAt, input.selectionEnd ?? rika.draft.length, "end");
      rika.draft = input.value;
    },
    start: () => {
      // The held press was not a space: take it back. Words typed first lead the spoken request.
      if (typedAt !== null && rika.draft[typedAt] === " ") rika.draft = rika.draft.slice(0, typedAt) + rika.draft.slice(typedAt + 1);
      typedAt = null;
      const typed = rika.draft.trim();
      rika.draft = "";
      void rika.listen("command", typed);
    },
    latch: () => rika.latch(),
    stop: () => {
      rika.finish();
      onsent?.();
    },
  });
  // Listening that ends elsewhere (Done in the transcript, an error) frees the next Space; a
  // dump started from the conversation or Ctrl K ends with the next Space like a latched one.
  $effect(() => {
    if (!listening) hold.reset();
    else if (rika.voice.mode === "dump") hold.adopt();
  });
  onDestroy(() => hold.reset());

  // ------------------------------------------------ what he draws
  const drawn = $derived(!!rika.drawing?.elements.length);
  /** The strip is open; `closed` by hand it waits for the pen to come anew. `shown`: also while it closes. */
  let strip = $state(false), shown = $state(false);
  let above = false, closed = false, waits: ReturnType<typeof setTimeout> | undefined;
  /** The pen passes by faster than this; and it has gone when it was away so long. In ms. */
  const COMES = 80, GONE = 700, HIGH = 170, EMPTY = emptyDocument();
  $effect(() => watchPen((at) => {
    const under = at && box && !(at.down && !strip) ? document.elementFromPoint(at.x, at.y) : null;
    const now = !!under && box!.contains(under) && !under.closest(".tools, .shown, .wrong");
    if (now === above) return;
    above = now;
    clearTimeout(waits);
    if (now) { if (!strip && !closed && !listening) waits = setTimeout(() => (strip = true), COMES); }
    else { closed = false; waits = setTimeout(() => { if (!drawn) strip = false; }, GONE); }
  }));
  function shut() { clearTimeout(waits); strip = false; closed = above; }
  $effect(() => { if (drawn) strip = true; });
  onDestroy(() => clearTimeout(waits));
  /** From the height of the words it stands in for. */
  const grows = (_: Element, { from }: { from: number }) => ({ duration: still() ? 0 : 180, easing: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), css: (t: number) => `height: ${from + (HIGH - 2 - from) * t}px` });

  // ------------------------------------------------ what is pasted, and what is dropped here
  /** Why something was not taken, until the next word or try. */
  let refused = $state("");
  const said = $derived((rika.pictures.length || drawn ? blindModel(brain.catalog, current?.model ?? "") : "") || refused || (large ? rika.error : ""));
  function insert(text: string) {
    if (!input) return;
    input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
    rika.draft = input.value;
  }
  function take(files: File[], tooLarge: string[] = []) {
    refused = tooLarge.length ? `${tooLarge.join(", ")} is too large.` : files.length ? "" : WORKS;
    for (const file of files) {
      rika.reading = rika.reading.then(async () => {
        try {
          const read = await readFor(file);
          if (typeof read === "string") insert(read);
          else if (rika.pictures.length + Number(drawn) < MOST) rika.pictures = [...rika.pictures, read];
          else refused = `Rika takes ${MOST} pictures at once.`;
        } catch (cause) { refused = (cause as Error).message; }
      });
    }
  }
  function paste(event: ClipboardEvent) {
    const data = event.clipboardData;
    if (!data) return;
    const files = pastedPictures(data);
    // The desktop app's engine gives a copied file's address as text and keeps back which: the window hands the file over (`onFiles`).
    const hidden = !files.length && data.types.includes("text/uri-list") && !data.getData("text/uri-list");
    if (!files.length && !hidden) { refused = ""; return; }
    event.preventDefault();
    event.stopPropagation();
    if (!hidden) take(files);
  }
  function over(event: DragEvent) {
    if (!bringsAddress(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer!.dropEffect = "copy";
  }
  function drop(event: DragEvent) {
    if (!bringsAddress(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const data = event.dataTransfer!;
    if (data.files.length) take([...data.files]);
    else insert(draggedText(data));
    input?.focus();
  }
  $effect(() => onFiles((files, _at, tooLarge) => { take(files, tooLarge); input?.focus(); }, box));
  function remove(index: number) {
    URL.revokeObjectURL(rika.pictures[index].url);
    rika.pictures = rika.pictures.filter((_, at) => at !== index);
    refused = "";
    input?.focus();
  }

  async function submit() {
    await rika.reading;
    const text = rika.draft.trim();
    const seen = rika.pictures.length || drawn;
    if ((!text && !seen) || (seen && blindModel(brain.catalog, current?.model ?? ""))) return input?.focus();
    refused = "";
    rika.draft = "";
    shut();
    const sending = rika.say(text);
    onsent?.();
    if (!(await sending) && !rika.draft) rika.draft = text;
  }
  async function keydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (voiceOn && event.key === " " && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      hold.down(event.repeat);
      return;
    }
    // Any other key while Space is still down is fast typing, not push-to-talk.
    if (event.key !== " ") hold.typing();
    if (event.key === "Escape" && (listening || hold.state !== "idle")) {
      event.preventDefault();
      event.stopPropagation();
      const typed = rika.voice.prefix;
      hold.reset();
      rika.cancel();
      rika.draft = typed;
      return;
    }
    if (listening) {
      // Typing is held while Rika listens; Ctrl / ⌘ chords (copy, paste, select all) still work.
      if (!event.ctrlKey && !event.metaKey && (event.key.length === 1 || event.key === "Enter" || event.key === "Backspace")) event.preventDefault();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    await submit();
  }
  /** Space is released wherever focus went (a hold may outlast the field's focus). */
  function keyup(event: KeyboardEvent) {
    if (event.key === " " && hold.state !== "idle") hold.up();
  }
</script>

<svelte:window onkeyup={keyup} />
<div class="rika-compose" class:large class:narrow class:stacked={narrow || tall} bind:clientWidth={width}><div class="room">
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div bind:this={box} class="rika-field" data-focus-box data-takes-files class:working={rika.streaming || listening} class:drawing={shown} class:wordless={shown && !rika.draft && !listening} data-streaming={String(rika.streaming)}
    data-listening={listening ? rika.voice.mode : undefined} onclick={(event) => { if (event.target === event.currentTarget) input?.focus(); }}
    onpaste={paste} ondragover={over} ondrop={drop}>
    {#if large && !tall && !rika.pictures.length}<i class="grain" aria-hidden="true"></i>{/if}
    {#if rika.pictures.length}<div class="shown"><RikaPictures pictures={rika.pictures} onremove={remove} /></div>{/if}
    {#if strip}<div class="strip" in:grows={{ from: rika.draft ? 0 : large ? 58 : 46 }} out:grows={{ from: rika.draft ? 0 : large ? 58 : 46 }} onintrostart={() => (shown = true)} onoutroend={() => (shown = false)}>
        <Pad bind:doc={() => rika.drawing ?? EMPTY, (doc) => (rika.drawing = doc.elements.length ? doc : null)} label="Draw for Rika" onchange={() => input?.focus({ preventScroll: true })} ontap={() => { shut(); input?.focus(); return true; }} />
      </div>{/if}
    <span class="mark"><RikaMark size={large ? 20 : 16} active={rika.streaming || listening} /></span>
    <textarea bind:this={input} bind:clientHeight={height} class="words" rows="1" bind:value={rika.draft} placeholder={heard} aria-label="Ask Rika" aria-busy={listening} spellcheck="false" autocomplete="off" oninput={() => { refused = ""; if (strip && !drawn) shut(); }} onkeydown={keydown}></textarea>
    <div class="tools">
      {#if current}
        <span class="choice model" class:auto={!current.model}><Select kind={models.length > 8 ? "search" : "list"} label="Model" value={current.model} options={models} onchange={setModel} /></span>
        <span class="choice thinking"><Select kind="list" label="Thinking" value={current.thinking} placeholder={THINKING_LABELS[current.thinking]} options={thinkingOptions} onchange={setThinking} /></span>
      {/if}
      {#if voiceOn}<button type="button" class="icon-button" disabled={listening} aria-label="Brain dump" title="Brain dump: talk, then approve the plan" onclick={() => { void rika.listen("dump"); onsent?.(); }}><Icon name="voice" size={18} /></button>{/if}
      <button type="button" class="button primary send" aria-label="Send" disabled={listening} onclick={() => void submit()}><Icon name="up" size={large ? 18 : 16} /></button>
    </div>
    {#if said}<p class="wrong" role="alert">{said}</p>{/if}
  </div>
</div></div>

<style>
  .rika-compose {
    --line: 22px;
    --one: 46px;
  }
  .large {
    --line: 24px;
    --one: 58px;
  }
  /* The mark, the words and the tools stand on one line; pictures above it and what went wrong under it take their own. */
  .rika-field {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    column-gap: 10px;
    min-width: 0;
    padding: 0 7px 0 15px;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: var(--sunk);
    cursor: text;
    overflow: hidden;
    transition: border-color var(--motion-ms, 120ms) ease, margin-inline 180ms ease;
  }
  .shown,
  .wrong {
    flex: 1 0 100%;
    min-width: 0;
  }
  .shown {
    padding: 12px 8px 4px 0;
  }
  .wrong {
    margin: -4px 0 12px;
    color: var(--muted);
    font-size: var(--fs-control);
    line-height: 1.4;
  }
  /* On home it keeps the room of one line: longer, it lies over what is under it, so nothing there moves. */
  .large .room {
    height: calc(var(--one) + 2px);
  }
  .large .rika-field {
    padding-left: 20px;
    background: var(--solid-void);
  }
  .rika-field:focus-within {
    border-color: var(--br-lineHot);
  }
  .rika-field.working {
    border-color: var(--accent);
  }
  /* The strip stands in for the words while there are none; what sends it stays where it was. */
  .drawing {
    overflow: visible;
    background: var(--solid-void);
  }
  .rika-field.drawing:focus-within:not(.working) {
    border-color: var(--hairline);
  }
  /* A little wider than her page's column. */
  .rika-compose:not(.large, .narrow) .drawing {
    margin-inline: calc((100% - 760px) / 2);
  }
  .strip {
    position: relative;
    flex: 1 0 100%;
    height: 168px;
    margin: 0 -7px 0 -15px;
    border-radius: inherit;
  }
  .large .strip {
    margin-left: -20px;
  }
  .wordless > :is(.mark, .grain),
  .wordless .tools > :not(.send) {
    display: none;
  }
  :global(:root:root body) .wordless textarea.words {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .wordless .tools {
    position: absolute;
    right: 7px;
    bottom: 0;
    margin: 0;
  }
  .stacked .wordless {
    padding-bottom: 0;
  }
  /* Home's: grain behind the words, fading out before the field's ends and its menus. */
  .grain {
    position: absolute;
    inset: 0 38% 0 3%;
    z-index: -1;
    background: linear-gradient(90deg, transparent, var(--tile-1) 22%, var(--tile-5) 50%, var(--tile-2) 78%, transparent);
    mask: var(--dither-grain);
    opacity: 0.5;
    pointer-events: none;
  }
  /* The field box is the label, not the input, so the words never sit in a second box: this outranks the app's shared
     field styles. */
  :global(:root:root body) .rika-field textarea.words {
    flex: 1 1 0;
    min-width: 0;
    max-height: calc(var(--one) + 7 * var(--line));
    padding: calc((var(--one) - var(--line)) / 2) 0;
    border: 0;
    outline: none;
    background: transparent;
    box-shadow: none;
    font: var(--fs-subheading) / var(--line) var(--font-ui);
    field-sizing: content;
    resize: none;
  }
  :global(:root:root body) .large textarea.words {
    font-size: 16px;
  }
  /* One line, whatever is heard. */
  textarea::placeholder {
    overflow: hidden;
    color: var(--muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  /* What Rika hears reads as live words, not as a prompt. */
  .rika-field[data-listening] textarea::placeholder {
    color: var(--ink);
  }
  .mark {
    display: flex;
    align-items: center;
    align-self: flex-start;
    height: var(--one);
  }
  .tools {
    display: flex;
    align-items: center;
    height: var(--one);
    flex: none;
    gap: 4px;
    min-width: 0;
  }
  .choice {
    display: flex;
    min-width: 0;
  }
  .choice :global(.select-trigger) {
    min-width: 0;
    max-width: 160px;
    height: 30px;
    padding: 0 9px;
    border-color: transparent;
    background: none;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .choice :global(.select-trigger:hover) {
    color: var(--ink);
  }
  .thinking :global(.select-trigger)::before {
    content: "Thinking";
    color: var(--subtle);
  }
  /* "Auto" alone would not say what is automatic; a pinned model names itself. */
  .model.auto :global(.select-trigger)::before {
    content: "Model";
    color: var(--subtle);
  }
  :global(:root body) .button.send {
    width: 36px;
    height: 34px;
    margin-left: 2px;
    padding: 0;
  }
  :global(:root body) .large .button.send {
    width: 48px;
    height: 44px;
  }
  /* In a narrow place (her dock, a phone), and once there are more words than a line, the words keep the whole line; the
     rest stands under them. */
  .stacked .rika-field {
    padding-bottom: 7px;
  }
  .narrow {
    --one: 44px;
  }
  .large.narrow .room {
    height: 87px;
  }
  :global(:root:root body) .stacked textarea.words {
    flex-basis: calc(100% - 40px);
  }
  .stacked .wrong {
    margin: 6px 0 4px;
  }
  .stacked .tools {
    flex: 1 0 calc(100% + 9px);
    height: auto;
    margin-left: -9px;
  }
  .stacked .tools > :global(button:first-of-type) {
    margin-left: auto;
  }
  .narrow .grain {
    inset: 0 3% 40%;
  }
  :global(:root body) .stacked .button.send {
    width: 36px;
    height: 34px;
  }
</style>
