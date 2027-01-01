<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import { api } from "../api";
  import { wallParts } from "../calendar/dates";
  import type { CalendarEvent } from "../calendar/types";
  import { activeModules } from "../modules.svelte";
  import { still } from "../motion";
  import type { RikaDraft } from "../rika/rika";
  import { viewEnabled } from "../workspace";
  import { letters, nameOf } from "./letters.svelte";
  import { collisions, daysFor, promisesOf, standsThere, type Busy } from "./promises";
  import { Push, REST } from "./push";

  /**
   * The letters Rika wrote, under each other over Home: dark, and white only what they promise in his name. Pressed anywhere a
   * letter is written in; a white word is marked and written over. Promises that take the same time are joined by dots. The
   * page is pushed up to send what is on it, with the wheel, two fingers, a finger, the pen or Enter; its last line stays at
   * the top as long as the letters are held, and pulled down or pressed it brings them back.
   */
  let { onleave }: { /** Home has the keyboard again. */ onleave: () => void } = $props();
  /** Times in ms: open and come back, go out. The last line's height until it has sunk, and its air over it, in px. */
  const OPENS = 300, GOES = 420, SINKS = 52, AIR = 6, PULLED = 60;
  const EASE = "cubic-bezier(0.33, 1, 0.68, 1)";
  let page = $state<HTMLElement>(), scroller = $state<HTMLElement>(), sheet = $state<HTMLElement>();
  let wide = $state(0), high = $state(0);

  // ---------------------------------------------------------------- what they promise
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const shown = $derived(letters.shown);
  const promised = $derived(promisesOf(shown.map((one) => ({ id: one.id, text: letters.text(one), given: one.promises ?? null, day: wallParts(one.created_at ?? new Date().toISOString(), zone).date }))));
  const pairs = $derived(collisions(promised));
  let busy = $state.raw<Busy[]>([]);
  const days = $derived(JSON.stringify(daysFor(promised)));
  $effect(() => {
    const range = JSON.parse(days) as ReturnType<typeof daysFor>;
    if (!range || !viewEnabled("calendar", activeModules.enabled) || activeModules.missing.includes("calendar")) { busy = []; return; }
    let gone = false;
    const query = new URLSearchParams({ start: new Date(`${range.from}T00:00`).toISOString(), end: new Date(`${range.to}T00:00`).toISOString(), timezone: zone });
    const wall = (value: string) => { const { date, time } = wallParts(value, zone); return `${date}T${time}`; };
    api<{ events: CalendarEvent[] }>(`/calendar?${query}`).then(({ events }) => {
      if (!gone) busy = events.filter((one) => !one.all_day && one.end).map((one) => ({ title: one.title, start: wall(one.start), end: wall(one.end) }));
    }, () => { /* The calendar says on its own page what is wrong. */ });
    return () => { gone = true; };
  });
  const met = $derived(promised.map((one) => {
    const letter = shown.find(({ id }) => id === one.letter);
    return standsThere(one, busy, `${letter?.subject ?? ""} ${letter ? nameOf(letter) : ""}`);
  }));
  /** A letter's words, in pieces: `at` is the promise's place in `promised`, or -1. */
  function pieces(letter: RikaDraft) {
    const text = letters.text(letter), all: { text: string; at: number }[] = [];
    let from = 0;
    promised.forEach((one, at) => {
      if (one.letter !== letter.id) return;
      all.push({ text: text.slice(from, one.from), at: -1 }, { text: text.slice(one.from, one.to), at });
      from = one.to;
    });
    // A last empty line has its height.
    all.push({ text: `${text.slice(from)}\u200b`, at: -1 });
    return all;
  }
  /** What is said of the promises to those who hear the page. */
  function spoken(letter: RikaDraft): string {
    const text = (one: (typeof promised)[number]) => letters.text(shown.find(({ id }) => id === one.letter)!).slice(one.from, one.to);
    const all = promised.flatMap((one, at) => {
      if (one.letter !== letter.id) return [];
      const others = pairs.flatMap(([a, b]) => (a === one ? [b] : b === one ? [a] : [])).map((other) => `${text(other)} to ${nameOf(shown.find(({ id }) => id === other.letter)!)}`);
      if (met[at]) others.push(met[at]);
      return [`${text(one)}${others.length ? `, which meets ${others.join(" and ")}` : ""}`];
    });
    return all.length ? `Promises: ${all.join("; ")}.` : "No promises.";
  }

  // ----------------------------------------------------- the dots, and what stands in the calendar
  let marks = $state.raw<{ lines: string[]; words: { text: string; x: number; y: number }[] }>({ lines: [], words: [] });
  let shownMail = $state.raw<Record<string, string>>({});
  /** From the letters' right edge to the line that joins them, between two of those, and its corners, in px. */
  const MARGIN = 44, LANE = 12, CORNER = 28;
  $effect(() => {
    void [promised, met, wide, shownMail, letters.only, letters.error];
    void tick().then(draw);
  });
  function draw() {
    if (!sheet) return;
    const host = sheet.getBoundingClientRect(), column = sheet.querySelector(".letters")?.getBoundingClientRect();
    if (!column) return;
    const edge = Math.round(column.right - host.left) + MARGIN;
    /** A promise's lines, and where the dots under its last one run. */
    const under = (at: number) => [...(sheet!.querySelector(`[data-at="${at}"]`)?.getClientRects() ?? [])].filter((one) => one.width > 1)
      .map((one) => ({ left: one.left - host.left + 1, right: one.right - host.left, y: Math.round(one.bottom - host.top + 1) }));
    const lines: string[] = [], words: (typeof marks)["words"] = [];
    const first = (at: number) => { const all = under(at); for (const one of all.slice(0, -1)) lines.push(`M${one.left} ${one.y}H${one.right}`); return all.at(-1); };
    pairs.forEach(([a, b], lane) => {
      const A = first(promised.indexOf(a)), B = first(promised.indexOf(b)), x = edge + lane * LANE;
      if (A && B) lines.push(`M${A.left} ${A.y}H${x - CORNER}Q${x} ${A.y} ${x} ${A.y + CORNER}V${B.y - CORNER}Q${x} ${B.y} ${x - CORNER} ${B.y}H${B.left}`);
    });
    const end = edge + Math.max(0, pairs.length - 1) * LANE;
    met.forEach((text, at) => {
      const line = text && first(at);
      if (!line) return;
      if (!pairs.some((pair) => pair.includes(promised[at]))) lines.push(`M${line.left} ${line.y}H${end}`);
      words.push({ text, x: end + 14, y: line.y });
    });
    marks = { lines, words };
  }

  // ------------------------------------------------------------------- writing
  /** The letter he writes in; `over`: in place of a marked word, which Enter ends. */
  let writing = $state.raw<{ id: string; over: boolean } | null>(null);
  const grow = (node: HTMLTextAreaElement) => { node.spellcheck = false; };
  function rest() { writing = null; page?.focus(); }
  /** The white word under the pointer. */
  const wordAt = (x: number, y: number) => document.elementsFromPoint(x, y).find((one): one is HTMLElement => one instanceof HTMLElement && one.dataset.at !== undefined);
  let pointed = $state(-1);
  let before: [number, number] = [-1, -1];
  function press(event: MouseEvent & { currentTarget: HTMLTextAreaElement }, letter: RikaDraft) {
    const field = event.currentTarget, word = wordAt(event.clientX, event.clientY), one = word && promised[Number(word.dataset.at)];
    // Pressed again, the caret goes into the word; a stretch he marked himself stays.
    const over = !!one && field.selectionStart === field.selectionEnd && !(before[0] === one.from && before[1] === one.to);
    if (over) field.setSelectionRange(one.from, one.to);
    if (writing?.id !== letter.id || over) letters.begins(letter);
    writing = { id: letter.id, over };
  }
  function typed(event: Event & { currentTarget: HTMLTextAreaElement }, letter: RikaDraft) {
    if (writing?.id !== letter.id) { letters.begins(letter); writing = { id: letter.id, over: false }; }
    letters.write(letter, event.currentTarget.value);
  }

  // ------------------------------------------------------------ what they wrote to him
  async function mail({ id }: RikaDraft) {
    if (id in shownMail) { const { [id]: _, ...rest } = shownMail; shownMail = rest; return; }
    try { shownMail = { ...shownMail, [id]: (await api<{ body: string }>(`/rika/mail/drafts/${id}/original`)).body.trim() }; }
    catch (cause) { letters.error = (cause as Error).message; }
  }

  // ------------------------------------------------------------------ pushing
  let moving: Animation | undefined;
  let at = 0;
  /** Where it is out: its last line at the top edge. */
  let out = 0;
  /** Home shows through: it is out, and he has not pulled it far. */
  let through = $state(!letters.open);
  function set(to: number) {
    moving?.cancel();
    moving = undefined;
    at = Math.max(0, to);
    if (scroller) scroller.style.transform = at ? `translateY(${-at}px)` : "";
  }
  /** Takes hold of it where it is. */
  function hold() { if (moving && scroller) set(-new DOMMatrix(getComputedStyle(scroller).transform).m42); }
  async function glide(to: number, ms: number, easing = EASE) {
    hold();
    if (!scroller || still() || ms <= 0) { set(to); return; }
    const run = scroller.animate([{ transform: `translateY(${-at}px)` }, { transform: `translateY(${-to}px)` }], { duration: ms, easing, fill: "forwards" });
    moving = run;
    await run.finished.then(() => { if (moving === run) set(to); }, () => {});
  }
  /** So far up the last line of the last letter stands at the window's top edge. */
  function outAt(): number {
    const last = [...(sheet?.querySelectorAll<HTMLElement>(".words") ?? [])].at(-1);
    if (!last || !page) return high;
    const bottom = last.getBoundingClientRect().bottom, line = parseFloat(getComputedStyle(last).lineHeight), blank = /\s*\u200b$/.exec(last.textContent ?? "")?.[0].split("\n").length ?? 1;
    return at + bottom - blank * line - page.getBoundingClientRect().top - AIR;
  }
  async function sink() {
    const ends = Math.max(...letters.held.map((one) => Date.parse(one.send_after ?? "")).filter(Number.isFinite), 0), all = Math.max(...letters.held.map((one) => Date.parse(one.send_after ?? "") - Date.parse(one.updated_at ?? "")).filter(Number.isFinite), 1);
    const left = ends - Date.now();
    if (still()) { set(out); return; }
    if (at < out) await glide(out, GOES);
    if (letters.out && left > 0) void glide(out + SINKS, Math.min(left, all), "linear");
  }
  /** His yes: the one place from which letters are sent. */
  async function go() {
    if (!letters.open || letters.busy || !shown.length) return;
    writing = null;
    hold();
    out = outAt();
    void glide(out, GOES);
    through = true;
    const sent = letters.send();
    onleave();
    if (await sent) { await moving?.finished.catch(() => {}); if (letters.out) void sink(); }
  }
  // Open again, whoever brought it back: it comes down.
  $effect(() => {
    if (!letters.open) return;
    through = false;
    push = new Push(performance.now());
    if (at || moving) void glide(0, GOES);
    void tick().then(() => page?.focus());
  });
  let push = new Push(performance.now());
  const atEnd = () => !!scroller && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
  const half = () => high / 2;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const back = () => { clearTimeout(timer); if (letters.open && at) void glide(0, OPENS); };
  function wheel(event: WheelEvent) {
    if (!letters.open || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const said = push.wheel(event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? high : 1), event.timeStamp, atEnd());
    if (!said) return;
    event.preventDefault();
    if (said === "over") { if (at && !moving) back(); return; }
    hold();
    set(said.sure ? at + said.by : Math.min(at + said.by, Math.max(at, half() - 1)));
    clearTimeout(timer);
    if (said.sure && at > half()) void go();
    else timer = setTimeout(back, REST);
  }

  /** A finger or the pen on the page: `pushes` once it has gone up from the page's end. */
  let hand: { id: number; x: number; y: number; end: boolean; top: number; pushes: boolean } | null = null;
  let pushing = $state(false), ends = $state(true), dragged = false;
  function down(event: PointerEvent) {
    dragged = false;
    if (!letters.open || event.pointerType === "mouse" || !event.isPrimary) return;
    hand = { id: event.pointerId, x: event.clientX, y: event.clientY, end: atEnd(), top: scroller!.scrollTop, pushes: false };
  }
  function move(event: PointerEvent) {
    if (!hand || event.pointerId !== hand.id) return;
    const by = hand.y - event.clientY;
    if (!hand.pushes) {
      if (!hand.end || Math.abs(by) < 8 || Math.abs(by) < Math.abs(event.clientX - hand.x)) return;
      dragged = true;
      // Down from the end it scrolls: the browser leaves that to the page here.
      if (by < 0) { scroller!.scrollTop = hand.top + by; return; }
      hand.pushes = pushing = true;
      page!.setPointerCapture(event.pointerId);
      getSelection()?.removeAllRanges();
      rest();
    }
    set(by);
  }
  function up(event: PointerEvent) {
    if (!hand || event.pointerId !== hand.id) return;
    const { pushes } = hand;
    hand = null;
    pushing = false;
    if (!pushes) return;
    if (event.type === "pointerup" && at > half()) void go();
    else back();
  }

  // ---------------------------------------------------------- the last line, and pulling it back
  let pull: { id: number; from: number; y: number } | null = null;
  function grab(event: PointerEvent & { currentTarget: HTMLElement }) {
    hold();
    pull = { id: event.pointerId, from: event.clientY + at, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function drag(event: PointerEvent) {
    if (pull?.id !== event.pointerId) return;
    set(Math.min(out + SINKS, pull.from - event.clientY));
    through = at > out - PULLED;
  }
  function release(event: PointerEvent) {
    if (pull?.id !== event.pointerId) return;
    const moved = Math.abs(event.clientY - pull.y) > 4;
    pull = null;
    // Not moved is a press: the click that follows brings it back.
    if (at < out - PULLED) void letters.pull();
    else if (moved) void sink();
  }

  function key(event: KeyboardEvent) {
    if (!letters.open) return;
    const target = event.target as HTMLElement, chord = event.ctrlKey || event.metaKey;
    if (chord && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      event.stopPropagation();
      const field = target instanceof HTMLTextAreaElement ? target : null;
      writing = null;
      letters.undo();
      if (!field) page?.focus();
      return;
    }
    if (chord || event.altKey) return;
    // Nothing that is typed here is for Home.
    event.stopPropagation();
    if (event.isComposing) return;
    const writes = writing && target instanceof HTMLTextAreaElement;
    if (event.key === "Escape") {
      event.preventDefault();
      if (writes) rest();
      else if (letters.only) letters.undo();
      else { letters.close(); onleave(); }
    } else if (event.key === "Enter" && !target.matches("button")) {
      if (writes && !writing!.over) return;
      event.preventDefault();
      if (writes) rest();
      else if (!event.repeat && letters.awake) void go();
    } else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key) && target.matches(".who button")) {
      event.preventDefault();
      const all = [...target.closest(".who")!.querySelectorAll("button")];
      all[all.indexOf(target as HTMLButtonElement) + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1)]?.focus();
    } else if (target === page && scroller) {
      const by = { ArrowDown: 80, ArrowUp: -80, PageDown: high * 0.8, PageUp: -high * 0.8 }[event.key];
      if (by) { event.preventDefault(); scroller.scrollBy({ top: by, behavior: still() ? "auto" : "smooth" }); }
    }
  }
  async function does(act: () => unknown) { await act(); await tick(); page?.focus(); }

  onMount(() => {
    // On the page, not on what is pushed: that moves away from under the pointer.
    const stays = page!;
    stays.addEventListener("wheel", wheel, { passive: false });
    // He came back to Home while they are still out.
    if (letters.out) void tick().then(() => { out = outAt(); const [one] = letters.held, all = Date.parse(one?.send_after ?? "") - Date.parse(one?.updated_at ?? ""); set(out + SINKS * Math.min(1, Math.max(0, 1 - (Date.parse(one?.send_after ?? "") - Date.now()) / all || 0))); void sink(); });
    return () => { clearTimeout(timer); moving?.cancel(); stays.removeEventListener("wheel", wheel); };
  });
  $effect(() => { void [shown, high, shownMail, wide]; void tick().then(() => { ends = atEnd(); }); });
  // The last one was deleted or put off: nothing is left to look at.
  $effect(() => { if (letters.open && !letters.busy && !letters.waiting.length) { letters.close(); onleave(); } });
</script>

<svelte:window onkeydown={(event) => { if (letters.open && event.target === document.body && !document.querySelector("dialog[open]")) { page?.focus(); key(event); } }} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex (its keys send, scroll and go back; each word in it is a button or a field) -->
<section class="post" class:through class:pushing tabindex="-1" aria-label="Letters to send" bind:this={page} bind:clientWidth={wide} bind:clientHeight={high} transition:fade={{ duration: still() ? 0 : OPENS }}
  onkeydown={key} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}
  onclickcapture={(event) => { if (dragged) { event.preventDefault(); event.stopPropagation(); dragged = false; } }}>
  <div class="ground"></div>
  <div class="scroll" class:ends bind:this={scroller} inert={!letters.open} onscroll={() => { ends = atEnd(); }}>
    <div class="sheet" class:alone={letters.open && !!letters.only} bind:this={sheet}>
      <div class="letters">
        {#each shown as letter (letter.id)}
          <article class:lit={letters.only === letter.id}>
            <div class="who">
              <button type="button" class="name" aria-expanded={letter.id in shownMail} title={letter.subject} onclick={() => void mail(letter)}>{nameOf(letter)}</button>
              <span class="acts">
                {#if !letters.only}<button type="button" tabindex="-1" aria-label={`only this: ${nameOf(letter)}`} onclick={() => void does(() => letters.alone(letter))}>only this</button>{/if}
                <button type="button" tabindex="-1" aria-label={`later: ${nameOf(letter)}`} onclick={() => void does(() => letters.later(letter))}>later</button>
                <button type="button" tabindex="-1" aria-label={`delete: ${nameOf(letter)}`} onclick={() => void does(() => letters.remove(letter))}>delete</button>
              </span>
            </div>
            {#if letter.id in shownMail}<p class="mail">{shownMail[letter.id]}</p>{/if}
            <div class="letter" class:writes={writing?.id === letter.id}>
              <p class="words" aria-hidden="true">{#each pieces(letter) as piece, place (place)}{#if piece.at < 0}{piece.text}{:else}<span class="promise" class:pointed={pointed === piece.at} data-at={piece.at}>{piece.text}</span>{/if}{/each}</p>
              <textarea use:grow rows="1" value={letters.text(letter)} aria-label={`Letter to ${nameOf(letter)}`} aria-describedby={`says-${letter.id}`} autocomplete="off"
                onpointerdown={(event) => { before = [event.currentTarget.selectionStart, event.currentTarget.selectionEnd]; }}
                onpointermove={(event) => { const word = event.pointerType === "mouse" && wordAt(event.clientX, event.clientY); pointed = word ? Number(word.dataset.at) : -1; }} onpointerleave={() => { pointed = -1; }}
                onclick={(event) => press(event, letter)} oninput={(event) => typed(event, letter)} onblur={() => { if (writing?.id === letter.id) writing = null; }}></textarea>
              <span class="sr-only" id={`says-${letter.id}`}>{spoken(letter)}</span>
            </div>
            {#if letter.error}<p class="error" role="alert">{letter.error}</p>{/if}
          </article>
        {/each}
        {#if letters.error}<p class="error" role="alert">{letters.error}</p>{/if}
      </div>
      <svg aria-hidden="true">{#each marks.lines as line, place (place)}<path d={line} />{/each}</svg>
      {#each marks.words as word, place (place)}<small class="there" aria-hidden="true" title={word.text} style:left={`${word.x}px`} style:top={`${word.y}px`}>{word.text}</small>{/each}
    </div>
  </div>
  {#if letters.out}
    <button type="button" class="edge" aria-label="Take back the letters on their way" title="Ctrl Z" onpointerdown={grab} onpointermove={drag} onpointerup={release} onpointercancel={release} onclick={() => void letters.pull()}></button>
  {/if}
</section>

<style>
  .post {
    --dark: color-mix(in srgb, var(--ink) 16%, transparent);
    --left: 24cqw;
    position: absolute;
    inset: 0;
    z-index: 5;
    overflow: hidden;
    outline: none;
    touch-action: none;
  }
  .ground {
    position: absolute;
    inset: 0;
    background: var(--solid-void);
    transition: opacity 300ms ease;
  }
  .through {
    pointer-events: none;
  }
  .through .ground {
    opacity: 0;
  }
  .scroll {
    position: absolute;
    inset: 0;
    overflow: hidden auto;
    overscroll-behavior: contain;
    touch-action: pan-y;
  }
  /* At its end a finger pushes the page out. */
  .ends {
    touch-action: none;
  }
  .ends textarea {
    touch-action: none;
  }
  .pushing {
    user-select: none;
  }
  .sheet {
    position: relative;
    min-height: 100%;
    padding: 150px 0 64px;
  }
  .letters {
    width: min(850px, 100cqw - var(--left) - 224px);
    margin-left: var(--left);
    color: var(--dark);
    font: 400 26px / 40px var(--font-ui);
  }
  .alone {
    display: grid;
    align-items: center;
    padding-block: 64px;
  }
  article {
    position: relative;
    margin-bottom: 58px;
    transition: color 150ms;
  }
  .alone article {
    margin: 0;
  }
  article:is(:focus-within, .lit),
  .through article {
    color: var(--ink);
  }
  @media (hover: hover) {
    article:hover {
      color: var(--ink);
    }
  }
  .who {
    position: absolute;
    top: 0;
    right: 100%;
    z-index: 1;
    display: grid;
    justify-items: end;
    padding-right: 40px;
  }
  button {
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
  .name {
    overflow: hidden;
    max-width: calc(var(--left) - 52px);
    color: color-mix(in srgb, var(--ink) 34%, transparent);
    font-size: 15px;
    line-height: 40px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .acts {
    display: flex;
    gap: 16px;
    margin-top: -8px;
    color: var(--muted);
    font-size: 15px;
    line-height: 28px;
    white-space: nowrap;
    opacity: 0;
    transition: opacity 150ms;
    pointer-events: none;
  }
  .who:is(:hover, :focus-within) .acts {
    opacity: 1;
    pointer-events: auto;
  }
  .who:is(:hover, :focus-within) .name,
  .acts button:is(:hover, :focus-visible) {
    color: var(--ink);
  }
  .acts button:focus-visible {
    outline: none;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 6px;
  }
  p {
    margin: 0;
    color: inherit;
    font: inherit;
  }
  .mail {
    margin-bottom: 18px;
    padding-top: 7px;
    color: var(--muted);
    font-size: 17px;
    line-height: 26px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .letter {
    position: relative;
  }
  .words,
  :global(:root:root body) .letter textarea {
    font: 400 26px / 40px var(--font-ui);
    letter-spacing: normal;
    text-align: left;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .promise {
    border-radius: 3px;
    color: var(--ink);
  }
  .pointed {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }
  /* The words are drawn under it: here only the caret and what is marked. */
  :global(:root:root body) .letter textarea {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    box-shadow: none;
    color: transparent;
    caret-color: var(--ink);
    overflow: hidden;
    resize: none;
  }
  .letter textarea::selection {
    background: color-mix(in srgb, var(--ink) 28%, transparent);
    color: transparent;
  }
  .error {
    color: var(--error);
    font-size: 17px;
    line-height: 26px;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    transition: opacity 150ms;
  }
  path {
    fill: none;
    stroke: var(--muted);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-dasharray: 0 6;
  }
  .there {
    position: absolute;
    right: 12px;
    overflow: hidden;
    color: var(--muted);
    font-size: 15px;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
    translate: 0 -50%;
  }
  /* Out, only the last line is left: what joined the letters has gone with them. */
  .through :is(svg, .there) {
    opacity: 0;
  }
  .edge {
    position: absolute;
    top: 0;
    left: var(--left);
    width: min(320px, 100cqw - var(--left));
    height: 44px;
    cursor: grab;
    pointer-events: auto;
    touch-action: none;
  }
  @media (prefers-contrast: more) {
    .post {
      --dark: color-mix(in srgb, var(--ink) 60%, transparent);
    }
    .name {
      color: var(--ink);
    }
  }
  @media (max-width: 760px) {
    .post {
      --left: 20px;
    }
    .letters {
      width: calc(100cqw - 110px);
    }
    .who {
      position: static;
      justify-items: start;
      padding: 0;
    }
  }
</style>
