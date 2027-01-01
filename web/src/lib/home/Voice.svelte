<script lang="ts">
  import { onMount } from "svelte";
  import { subjectOf } from "../calendar/palette";
  import { still } from "../motion";
  import { rika } from "../rika/session.svelte";
  import { upNext } from "../upNext.svelte";
  import { drawVoice } from "./voice";

  /** His voice over the page while `held` (voice.ts), in the colours of his classes; there only as long as it is seen. */
  let { held, foot, ongone }: { held: boolean; /** How far its line stands from the foot of the page, in px; null: where the large line is. */ foot: number | null; ongone: () => void } = $props();
  let canvas: HTMLCanvasElement;
  onMount(() => {
    const { subjects = [] } = upNext.sources.calendar ?? {}, classes = subjects.slice(0, 6).map((one) => subjectOf({ subject_id: one.id }, subjects)!.color);
    /** A colour as the theme has it, for a canvas that knows no variables. */
    const drawn = (color: string) => { canvas.style.color = color; return getComputedStyle(canvas).color; };
    const { clientWidth: w, clientHeight: h } = canvas;
    return drawVoice(canvas, { w, h, y: foot === null ? h * 0.475 : h - foot, colours: (classes.length > 1 ? classes : [1, 2, 4, 5].map((n) => `var(--tile-${n})`)).map(drawn), level: rika.loudness, held: () => held, still: still(), done: ongone });
  });
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas {
    position: absolute;
    inset: 0;
    z-index: 2;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
</style>
