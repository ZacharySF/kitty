<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { api } from "../api";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import { activeModules } from "../modules.svelte";
  import PageActions from "../PageActions.svelte";
  import Popover from "../ui/Popover.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import GradeKeys, { type HeldKey } from "./GradeKeys.svelte";
  import NoteEditor from "./NoteEditor.svelte";
  import Related from "./Related.svelte";
  import ReviewCard, { FLY_MS } from "./ReviewCard.svelte";
  import type { Note, Overview, Reference, Round, RoundCard } from "./types";

  /**
   * One round of cards and nothing else: Space turns the card and grades it Good, 1–4 grade it, Escape leaves.
   * The card can be edited where it is, and the last grade taken back.
   */
  let { round, overview, typing = $bindable(), onchange, onstudy, onreference, onleave }: {
    round: Round;
    overview: Overview;
    /** Whether an answer is typed before the card turns. */
    typing: boolean;
    /** A grade, an undo or an edit changed what is due. */
    onchange: () => Promise<void>;
    /** Practice keeps its queue on the server under this id, so it can go on later. */
    onstudy: (id: string) => void;
    onreference: (reference: Reference) => void;
    onleave: () => void;
  } = $props();
  const pane = useWorkspaceContext();

  let card = $state<RoundCard | null>(null);
  let loaded = $state(false);
  let back = $state("");
  let intervals = $state<{ rating: number; seconds: number }[]>([]);
  let revealed = $state(false);
  let answerFace = $state(false);
  let left = $state(0);
  let done = $state(0);
  let typed = $state("");
  let editing = $state<Note | null>(null);
  let busy = $state(false);
  let error = $state("");
  let flying = $state(0);
  let held = $state<HeldKey>(null);
  let heldToken = 0;
  let shownAt = 0;
  let study = untrack(() => round.study_id);

  async function next() {
    const found = await api<{ card: RoundCard | null; remaining: number; study_id: string | null }>("/flashcards/review", {
      deck_id: round.deck_id, search: round.search, mode: round.mode, study_id: study,
    });
    card = found.card;
    left = found.remaining;
    study = found.study_id;
    if (study) onstudy(study);
    if (card?.typed) typing = true;
    back = typed = "";
    intervals = [];
    revealed = answerFace = false;
    shownAt = Date.now();
    loaded = true;
  }
  /** One request at a time; what went wrong is said above the card. */
  async function run(work: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = "";
    try { await work(); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; loaded = true; }
  }
  onMount(() => void run(next));

  const reveal = () => run(async () => {
    if (!card || revealed) return;
    const answer = await api<{ back: string; intervals: typeof intervals }>("/flashcards/reveal", { token: card.token });
    back = answer.back;
    intervals = answer.intervals;
    revealed = answerFace = true;
  });
  async function grade(rating: number) {
    if (!card || !revealed || busy) return;
    flying = rating;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    await Promise.all([
      new Promise((resolve) => setTimeout(resolve, still ? 0 : FLY_MS)),
      run(async () => {
        await api("/flashcards/grade", { token: card!.token, rating, duration_ms: Math.min(3_600_000, Date.now() - shownAt) });
        done += 1;
        void onchange();
      }),
    ]);
    if (!error) await run(next);
    flying = 0;
  }
  const undo = () => run(async () => {
    await api("/flashcards/undo", {});
    done = Math.max(0, done - 1);
    void onchange();
    await next();
  });
  const edit = () => run(async () => {
    if (card) editing = (await api<{ note: Note }>(`/flashcards/note?id=${card.note_id}`)).note;
  });

  /** Keeps `key` lit until `action` settles, at least long enough to see. */
  async function press(key: HeldKey, action: () => Promise<void>) {
    if (busy || flying) return;
    const token = ++heldToken, pressedAt = performance.now();
    held = key;
    await action();
    setTimeout(() => { if (token === heldToken) held = null; }, Math.max(0, 140 - (performance.now() - pressedAt)));
  }
  /** Each card's answer can be typed at once; Enter turns the card. */
  function ready(field: HTMLInputElement) { if (pane.active) field.focus({ preventScroll: true }); }
  const space = () => void press("space", () => (revealed ? grade(3) : reveal()));
  function flip() {
    if (revealed) answerFace = !answerFace;
    else void press("space", reveal);
  }
  function keydown(event: KeyboardEvent) {
    if (!pane.active || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
    if (document.querySelector("dialog[open], :popover-open")) return;
    const target = event.target as HTMLElement;
    if (target.isContentEditable || target.closest("input, textarea, select")) {
      // The typed answer is checked by turning the card.
      if (event.key === "Enter" && target.closest("[data-typed]")) { event.preventDefault(); target.blur(); void press("space", reveal); }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (editing) editing = null;
      else onleave();
      return;
    }
    // The card takes focus and keeps these keys; any other control has its own.
    if (editing || target.closest("button, a, [role=button]:not([data-review-card])")) return;
    if (event.code === "Space") {
      event.preventDefault();
      space();
    } else if (revealed && /^[1-4]$/.test(event.key)) {
      event.preventDefault();
      void press(Number(event.key), () => grade(Number(event.key)));
    }
  }
</script>

<svelte:window onkeydown={keydown} />
<PageActions>
  <button type="button" class="icon-button" aria-label="Undo last review" title="Undo last review" disabled={busy} onclick={undo}><Icon name="undo" size={16} /></button>
  {#if card && !editing}
    {#if revealed && activeModules.enabled.includes("workspace")}
      <Popover label="Related" placement="bottom-end">
        {#snippet trigger(props)}<button type="button" class="icon-button asks" aria-label="Related" title="Related" {...props}><Icon name="link" size={16} /></button>{/snippet}
        <div class="related"><Related text={`${card?.front}\n${back}`} noteId={card?.note_id} onopen={onreference} /></div>
      </Popover>
    {/if}
    <button type="button" class="icon-button" aria-label="Edit card" title="Edit card" disabled={busy} onclick={edit}><Icon name="edit" size={16} /></button>
  {/if}
</PageActions>

<section class="round" aria-label="Review">
  {#if card || done}
    <div class="progress">
      <span class="meter" role="progressbar" aria-label="This round" aria-valuemin={0} aria-valuemax={done + left} aria-valuenow={done} style:--share={done + left ? done / (done + left) : 1}><i></i></span>
      <span data-left>{left} left</span>
    </div>
  {/if}
  <div class="stage">
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    {#if editing}
      <NoteEditor note={editing} deckId={editing.deck_id} {overview} oncancel={() => (editing = null)} {onreference}
        onsaved={async () => { editing = null; await run(next); void onchange(); }} />
    {:else if card}
      <div class="turn" aria-live="polite">
        {#key card.token}
          <ReviewCard front={card.front} {back} {revealed} {answerFace} {flying} onflip={flip} onswipe={(rating) => void press(rating, () => grade(rating))} />
        {/key}
      </div>
      {#if typing}
        {#key card.token}<input class="typed" data-typed aria-label="Your answer" placeholder="Your answer" autocomplete="off" bind:value={typed} readonly={revealed} use:ready />{/key}
      {/if}
      <GradeKeys {revealed} {intervals} {held} ongrade={(rating) => void press(rating, () => grade(rating))} onspace={space} />
    {:else if loaded && !error}
      <EmptyState title={done ? "Round done" : "Nothing to review"}>
        {#snippet actions()}<button type="button" class="button" onclick={onleave}>Back to decks</button>{/snippet}
      </EmptyState>
    {/if}
  </div>
</section>

<style>
  .round {
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  .progress,
  .stage {
    width: min(100%, 808px);
    margin-inline: auto;
    padding-inline: 24px;
  }
  .progress {
    display: flex;
    align-items: center;
    flex: none;
    gap: 14px;
    padding-top: 20px;
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .progress .meter {
    flex: 1;
    height: 6px;
  }
  .stage {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding-block: 20px 28px;
  }
  .turn {
    display: grid;
    width: 100%;
    min-height: 400px;
  }
  .typed {
    width: min(100%, 420px);
    height: var(--control-h-lg);
    text-align: center;
  }
  .related {
    width: min(360px, calc(100vw - 40px));
    max-height: 420px;
    overflow: auto;
  }
  p {
    margin: 0;
  }
  @media (max-width: 600px) {
    /* The header has no room for it there; the card's editor shows the same. */
    .asks {
      display: none;
    }
    .progress,
    .stage {
      padding-inline: 14px;
    }
    .turn {
      flex: 1;
      min-height: 280px;
    }
    .stage {
      padding-bottom: 14px;
    }
  }
</style>
