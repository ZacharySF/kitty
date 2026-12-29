<script lang="ts">
  import { perFrame } from "../pace";

  /** The handle between as it was written and neater: a short line that is pulled from the right edge into the page. */
  let { much, onpull, onhold, onend }: { /** 0 as written … 1 neater. */ much: number; onpull: (much: number) => void; onhold: (held: boolean) => void; onend: () => void } = $props();
  const REACH = 200;
  let node = $state<HTMLElement>(), from = $state.raw<{ x: number; much: number } | null>(null);
  export const focus = () => node?.focus({ preventScroll: true });
  const pull = perFrame((x: number) => { if (from) onpull(Math.max(0, Math.min(1, from.much + (from.x - x) / REACH))); });
  function press(event: PointerEvent) {
    event.preventDefault();
    event.stopPropagation();
    try { node!.setPointerCapture(event.pointerId); } catch { /* Moves outside of it are missed. */ }
    focus();
    from = { x: event.clientX, much };
    onhold(true);
  }
  function lift() {
    if (!from) return;
    pull.flush();
    from = null;
    onhold(false);
  }
  function key(event: KeyboardEvent) {
    const to = { ArrowLeft: much + 0.1, ArrowUp: much + 0.1, ArrowRight: much - 0.1, ArrowDown: much - 0.1, Home: 0, End: 1 }[event.key];
    if (to !== undefined) { onpull(Math.max(0, Math.min(1, to))); onhold(false); } else if (event.key === "Escape" || event.key === "Enter") onend(); else return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<div class="neat" class:held={from} bind:this={node} role="slider" tabindex="0" aria-label="Neater" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(much * 100)} title="As written ↔ neater" style:right={`${much * REACH}px`}
  onpointerdown={press} onpointermove={(event) => { if (from) pull(event.clientX); }} onpointerup={lift} onpointercancel={lift} onkeydown={key}></div>

<style>
  .neat { position: absolute; top: 50%; z-index: 3; display: grid; place-items: center; width: 22px; height: 64px; translate: 0 -50%; cursor: ew-resize; touch-action: none; }
  .neat::before { content: ""; width: 2px; height: 32px; background: var(--subtle); }
  .neat:is(:hover, .held)::before { background: var(--ink); }
</style>
