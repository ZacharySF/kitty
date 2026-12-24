<script lang="ts" module>
  /** Where each grade sends the card: Again ←, Hard ↓, Good →, Easy ↑. */
  const DIRECTIONS: Record<number, [number, number]> = { 1: [-1, 0], 2: [0, 1], 3: [1, 0], 4: [0, -1] };
  /** How long a graded card takes to leave. */
  export const FLY_MS = 160;
  /** How far a drag goes before it grades. */
  const SWIPE = 100;
</script>

<script lang="ts">
  import { typesetHtml } from "../math/tex";
  import { plain } from "./decks";
  import { GRADES } from "./grades";

  /** The card being reviewed. A press turns it; once turned, dragging it past a threshold grades it by direction. */
  let { front, back, revealed, answerFace, flying = 0, onflip, onswipe }: {
    front: string;
    back: string;
    revealed: boolean;
    answerFace: boolean;
    /** The grade this card is leaving with. */
    flying?: number;
    onflip: () => void;
    onswipe: (rating: number) => void;
  } = $props();

  let dx = $state(0), dy = $state(0), dragging = $state(false);
  let start: { x: number; y: number; id: number } | null = null;
  const long = $derived(plain(front + back).length > 260);
  const offset = $derived(flying ? DIRECTIONS[flying].map((step) => step * 48) : [dx, dy]);
  /** The grade a drag points at so far. */
  const lean = $derived(!revealed || flying || Math.hypot(dx, dy) < 24 ? 0 : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : dy < 0 ? 4 : 2);

  function down(event: PointerEvent) {
    if (flying || event.button !== 0 || (event.target as Element).closest("a, audio, video")) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (!start || event.pointerId !== start.id || !revealed) return;
    dragging = true;
    dx = event.clientX - start.x;
    dy = event.clientY - start.y;
  }
  function up() {
    if (!start) return;
    const [x, y] = [dx, dy];
    settle();
    if (Math.hypot(x, y) < 6) onflip();
    else if (Math.max(Math.abs(x), Math.abs(y)) > SWIPE) onswipe(Math.abs(x) > Math.abs(y) ? (x > 0 ? 3 : 1) : y < 0 ? 4 : 2);
  }
  function settle() {
    start = null;
    dragging = false;
    dx = dy = 0;
  }
</script>

<div class="card" data-review-card class:dragging class:flying={!!flying} class:long role="button" tabindex="0"
  aria-label={revealed ? (answerFace ? "Show the question" : "Show the answer") : "Turn the card"} style:translate={`${offset[0]}px ${offset[1]}px`}
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={settle}
  onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); onflip(); } }}>
  <div class="face front" class:away={answerFace} inert={answerFace}>{@html typesetHtml(front)}</div>
  <div class="face back" class:away={!answerFace} inert={!answerFace}>{#if revealed}{@html typesetHtml(back)}{/if}</div>
  {#if lean}<span class="lean" style:color={GRADES[lean - 1].color}>{GRADES[lean - 1].label}</span>{/if}
</div>

<style>
  .card {
    position: relative;
    display: grid;
    width: 100%;
    min-height: min(400px, 100%);
    border: 1px solid var(--hairline);
    border-radius: min(10px, var(--r-panel));
    cursor: pointer;
    touch-action: none;
    user-select: none;
    transition: translate var(--motion-ms, 160ms) var(--motion-ease, ease), opacity var(--motion-ms, 160ms) ease;
  }
  .long {
    touch-action: pan-y;
  }
  .card.dragging {
    cursor: grabbing;
    transition: none;
  }
  .card.flying {
    opacity: 0;
  }
  .face {
    display: block;
    grid-area: 1 / 1;
    align-self: center;
    min-width: 0;
    padding: 40px 48px;
    font-size: calc(var(--fs-title) * 1.6);
    font-weight: 500;
    line-height: 1.4;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
    text-align: center;
    transition: opacity var(--motion-ms, 160ms) ease, translate var(--motion-ms, 160ms) var(--motion-ease, ease);
  }
  .long .face {
    font-size: var(--fs-title);
    font-weight: 400;
    text-align: left;
  }
  .face.away {
    opacity: 0;
    visibility: hidden;
    transition: none;
  }
  .front.away {
    translate: 0 -6px;
  }
  .back.away {
    translate: 0 6px;
  }
  .face :global(p) {
    color: inherit;
  }
  .face :global(img) {
    max-width: 100%;
    max-height: 360px;
  }
  .face :global(audio) {
    max-width: 100%;
  }
  .face :global(hr) {
    margin: 24px 0;
    border: 0;
    border-top: 1px solid var(--hairline);
  }
  .lean {
    position: absolute;
    top: 14px;
    left: 0;
    right: 0;
    font-size: var(--fs-heading);
    font-weight: 600;
    text-align: center;
    pointer-events: none;
  }
  @media (max-width: 600px) {
    .face {
      padding: 24px 20px;
      font-size: calc(var(--fs-title) * 1.3);
    }
  }
</style>
