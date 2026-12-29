<script lang="ts">
  import { perFrame } from "../pace";

  /**
   * The quiet line at the foot of a drawing page: the time of what plays, thin, or the sound of it as small bars. It is
   * pulled to and fro. It shows only while it means something, and is no part of the page the rest of the time.
   */
  let { label, on, at, bars, live = false, light = false, text, onseek, onhold, onkey }: {
    label: string;
    on: boolean;
    /** Where it stands, 0…1. */
    at: number;
    /** How loud each stretch of a sound is, 0…1; without them it is a line. */
    bars?: readonly number[];
    /** It is being recorded: nothing to pull yet. */
    live?: boolean;
    /** On light paper. */
    light?: boolean;
    /** What a screen reader says of where it stands. */
    text: string;
    onseek: (at: number) => void;
    /** It is held, or let go. */
    onhold?: (held: boolean) => void;
    onkey: (event: KeyboardEvent) => void;
  } = $props();
  const WIDE = 360, HIGH = 34, COLUMNS = 120;
  let canvas = $state<HTMLCanvasElement>(), node = $state<HTMLElement>(), held = $state(false), wide = $state(WIDE);
  export const focus = () => node?.focus({ preventScroll: true });
  $effect(() => {
    if (!canvas || !on) return;
    const ratio = window.devicePixelRatio || 1, ctx = canvas.getContext("2d")!, style = getComputedStyle(canvas), tone = (name: string) => style.getPropertyValue(name).trim();
    if (canvas.width !== Math.round(wide * ratio)) { canvas.width = Math.round(wide * ratio); canvas.height = HIGH * ratio; }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, wide, HIGH);
    const past = tone("--foot-past"), rest = tone("--foot-rest");
    if (!bars) {
      ctx.fillStyle = tone("--foot-track");
      ctx.fillRect(0, 16, wide, 2);
      ctx.fillStyle = rest;
      ctx.fillRect(0, 16, wide * at, 2);
      ctx.fillStyle = past;
      ctx.fillRect(Math.min(wide - 2, wide * at), 10, 2, 14);
      return;
    }
    // A short sound has few of them: they are spread, never wider than a stroke.
    const count = live ? bars.length : COLUMNS, step = wide / COLUMNS;
    for (let i = 0; i < count; i++) {
      const high = Math.max(1, Math.round((live ? bars[i] : (bars[Math.floor((i / COLUMNS) * bars.length)] ?? 0)) * 22));
      ctx.fillStyle = live ? tone("--foot-live") : i / COLUMNS < at ? past : rest;
      ctx.fillRect(i * step, 17 - high / 2, Math.max(1, step - 1), high);
    }
  });
  const seek = perFrame((x: number) => { const box = node!.getBoundingClientRect(); onseek(Math.max(0, Math.min(1, (x - box.left) / box.width))); });
  function press(event: PointerEvent) {
    if (live) return;
    event.preventDefault();
    event.stopPropagation();
    try { node!.setPointerCapture(event.pointerId); } catch { /* Moves outside of it are missed. */ }
    held = true;
    onhold?.(true);
    seek(event.clientX);
  }
  function lift() {
    if (!held) return;
    held = false;
    seek.flush();
    onhold?.(false);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (a slider while there is something to pull) -->
<div class="foot" class:on class:live class:light bind:this={node} bind:clientWidth={wide} role={live ? "img" : "slider"} tabindex={on && !live ? 0 : undefined} aria-label={label} aria-valuemin={live ? undefined : 0} aria-valuemax={live ? undefined : 100}
  aria-valuenow={live ? undefined : Math.round(at * 100)} aria-valuetext={live ? undefined : text} aria-hidden={!on} title={live ? undefined : bars ? "Space pauses" : "Space pauses, ↑ ↓ change the speed"}
  onpointerdown={press} onpointermove={(event) => { if (held) seek(event.clientX); }} onpointerup={lift} onpointercancel={lift} onkeydown={onkey}>
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .foot {
    --foot-track: color-mix(in srgb, var(--subtle) 30%, transparent); --foot-rest: var(--subtle); --foot-past: #beafea; --foot-live: #ef858f;
    position: absolute; bottom: 14px; left: 72px; z-index: 3; width: 360px; height: 34px;
    opacity: 0; pointer-events: none; cursor: ew-resize; touch-action: none; transition: opacity 300ms ease-out;
  }
  .foot.on { opacity: 1; pointer-events: auto; animation: come 300ms ease-out; }
  @keyframes come { from { opacity: 0; } }
  .foot.live { cursor: default; pointer-events: none; }
  .foot.light { --foot-past: #7a5fc7; --foot-live: #c9414f; }
  canvas { display: block; width: 100%; height: 100%; }
  /* Where the tool bar leaves no room beside it, it stands over the bar. */
  @container stage (max-width: 1470px) { .foot { bottom: 62px; left: 50%; width: min(360px, calc(100% - 48px)); translate: -50% 0; } }
</style>
