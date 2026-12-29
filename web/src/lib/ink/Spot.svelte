<script lang="ts" module>
  import { api } from "../api";
  import type { CanvasElement } from "../notesCanvas";

  type Ink = { strokes: string[]; text: string; latex: string | null; elements: CanvasElement[] };
  /** What was fetched for the list: typing on asks for the same lines again and again. */
  const known = new Map<number, Promise<Ink>>();
  function inkOf(line: number): Promise<Ink> {
    let ink = known.get(line);
    if (!ink) {
      if (known.size > 60) known.clear();
      known.set(line, (ink = api<Ink>(`/notes/hand/spot?line=${line}`)));
      ink.catch(() => known.delete(line));
    }
    return ink;
  }
</script>

<script lang="ts">
  import { bounds, drawInk } from "../notesCanvas";
  import { lookedFor, marksOf } from "./lines";
  import type { HandHit } from "./sought.svelte";

  /** The spot on a page where something was written by hand, small: the word bright, what stands around it dim. */
  let { hit, words }: { hit: HandHit; words: string } = $props();
  const WIDE = 194, HIGH = 56, LINE = 2;
  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    const on = canvas, looked = words;
    if (!on) return;
    let gone = false;
    void inkOf(hit.line).then(({ strokes, text, latex, elements }) => {
      const pen = on.getContext("2d"), own = elements.filter((e) => strokes.includes(e.id)), marks = marksOf(own);
      if (gone || !pen || !marks.length) return;
      const bright = new Set((latex ? marks : lookedFor(marks, text, looked)).map(({ id }) => id)), word = bounds(own.filter((e) => bright.has(e.id)))!, all = bounds(own)!;
      // The word with what stands beside it, as far as it is still to be read.
      const short = all.w < 3.6 * word.w, l = short ? all.x : Math.max(all.x, word.x - 1.2 * word.w), r = all.x + all.w, room = { x: l, y: word.y, w: (short ? r : Math.min(r, word.x + 2.2 * word.w)) - l, h: word.h };
      const ratio = window.devicePixelRatio || 1, scale = Math.min((WIDE - 20) / Math.max(1, room.w), (HIGH - 26) / Math.max(1, room.h)), paper = getComputedStyle(document.documentElement).getPropertyValue("--solid-void").trim();
      on.width = WIDE * ratio;
      on.height = HIGH * ratio;
      pen.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (WIDE / 2 - (room.x + room.w / 2) * scale), ratio * (HIGH / 2 - (room.y + room.h / 2) * scale));
      for (const e of elements) {
        pen.globalAlpha = bright.has(e.id) ? 1 : 0.25;
        // As thick as a fine pen, however small it is.
        drawInk(pen, e.kind === "pen" ? { ...e, width: LINE / scale } : e, paper, scale);
      }
    }, () => { /* The row still opens it. */ });
    return () => { gone = true; };
  });
</script>

<canvas bind:this={canvas} width={WIDE} height={HIGH} aria-hidden="true"></canvas>

<style>
  canvas { display: block; width: 194px; height: 56px; border-radius: 5px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
</style>
