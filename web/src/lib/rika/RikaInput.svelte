<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import Icon from "../Icon.svelte";
  import Select from "../ui/Select.svelte";
  import { SpaceHold } from "./hold";
  import { activeModules } from "../modules.svelte";
  import { brain, THINKING_LABELS, type Thinking } from "./brain.svelte";
  import { modelOptions, nearestThinking, thinkingChoices } from "./models";
  import { downloadLabel, voiceEnabled } from "./rika";
  import RikaMark from "./RikaMark.svelte";
  import { rika } from "./session.svelte";

  /**
   * Rika's field, at the foot of her page and of her dock, and home's. Type and press Enter (or the arrow) to ask. Hold
   * Space to talk (a tap types a space): Rika listens while it is held and sends what you said when you let go; a very
   * long hold turns into a brain dump that keeps listening, with its transcript in the conversation, until Space is
   * pressed again; the microphone starts one directly. Both are the voice module's: without it Space types and there is
   * no microphone. Escape drops what is being said. While Rika listens or writes, the mark turns and the field's edge
   * takes the accent. Two quiet menus choose the model Rika talks on (Auto, the tier models by request, or one model of
   * her brain's catalog) and how hard she thinks (the levels that model accepts). `large` is home's: taller, with the
   * grain of the theme's colours; `onsent` runs once a request (typed or spoken) is on its way.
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
  let input = $state<HTMLInputElement>();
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

  async function submit() {
    const text = rika.draft.trim();
    if (!text) return input?.focus();
    rika.draft = "";
    const sending = rika.send(text);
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
<div class="rika-compose" class:large>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="rika-field" data-focus-box class:working={rika.streaming || listening} data-streaming={String(rika.streaming)}
    data-listening={listening ? rika.voice.mode : undefined} onclick={(event) => { if (event.target === event.currentTarget) input?.focus(); }}>
    {#if large}<i class="grain" aria-hidden="true"></i>{/if}
    <RikaMark size={large ? 20 : 16} active={rika.streaming || listening} />
    <input bind:this={input} class="words" bind:value={rika.draft} placeholder={heard} aria-label="Ask Rika" aria-busy={listening} spellcheck="false" autocomplete="off" onkeydown={keydown} />
    <div class="tools">
      {#if current}
        <span class="choice model" class:auto={!current.model}><Select kind={models.length > 8 ? "search" : "list"} label="Model" value={current.model} options={models} onchange={setModel} /></span>
        <span class="choice thinking"><Select kind="list" label="Thinking" value={current.thinking} placeholder={THINKING_LABELS[current.thinking]} options={thinkingOptions} onchange={setThinking} /></span>
      {/if}
      {#if voiceOn}<button type="button" class="icon-button" disabled={listening} aria-label="Brain dump" title="Brain dump: talk, then approve the plan" onclick={() => { void rika.listen("dump"); onsent?.(); }}><Icon name="voice" size={18} /></button>{/if}
      <button type="button" class="button primary send" aria-label="Send" disabled={listening} onclick={() => void submit()}><Icon name="up" size={large ? 18 : 16} /></button>
    </div>
  </div>
  {#if large && rika.error}<p class="wrong" role="alert">{rika.error}</p>{/if}
</div>

<style>
  .rika-compose {
    container: rika-compose / inline-size;
  }
  .rika-field {
    position: relative;
    isolation: isolate;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 48px;
    padding: 0 7px 0 15px;
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    background: var(--sunk);
    cursor: text;
    overflow: hidden;
    transition: border-color var(--motion-ms, 120ms) ease;
  }
  /* Home has no conversation to say it in. */
  .wrong {
    margin: 10px 0 0;
    color: var(--muted);
    text-align: center;
  }
  .large .rika-field {
    min-height: 60px;
    padding-left: 20px;
    background: var(--solid-void);
  }
  .rika-field:focus-within {
    border-color: var(--br-lineHot);
  }
  .rika-field.working {
    border-color: var(--accent);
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
  :global(:root body) .rika-field input.words:not([class*="br-"]) {
    flex: 1;
    min-width: 0;
    height: 46px;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    box-shadow: none;
    font: var(--fs-subheading) var(--font-ui);
  }
  :global(:root body) .large input.words:not([class*="br-"]) {
    height: 58px;
    font-size: 16px;
  }
  input::placeholder {
    color: var(--muted);
  }
  /* What Rika hears reads as live words, not as a prompt. */
  .rika-field[data-listening] input::placeholder {
    color: var(--ink);
  }
  .tools {
    display: flex;
    align-items: center;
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
  /* In a narrow place (her dock, a phone) the words keep the whole line; the rest stands under them. */
  @container rika-compose (max-width: 600px) {
    .rika-field {
      flex-wrap: wrap;
      row-gap: 0;
      padding-bottom: 7px;
    }
    :global(:root body) .rika-field input.words:not([class*="br-"]) {
      flex-basis: calc(100% - 40px);
      height: 44px;
    }
    .tools {
      flex: 1 0 calc(100% + 9px);
      margin-left: -9px;
    }
    .tools > :global(button:first-of-type) {
      margin-left: auto;
    }
    .grain {
      inset: 0 3% 40%;
    }
    :global(:root body) .large .button.send {
      width: 36px;
      height: 34px;
    }
  }
</style>
