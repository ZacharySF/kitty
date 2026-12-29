<script lang="ts">
  import { fade } from "svelte/transition";
  import { ICONS } from "../icons";
  import { still } from "../motion";
  import { displayColor } from "../notesCanvas";
  import type { Buttons } from "./buttons.svelte";
  import { chosen } from "./chosen.svelte";
  import { INKS, type Nib } from "./inks";
  import { Trace, svgPath } from "./nibs";
  import { PLACES, type Place } from "./ring";
  import { STRIDE } from "./samples";

  /** What the buttons of the pen show: the ring of pens around the tip, and the sign of the other pen beside it. */
  let { buttons, tool, color, paper }: { buttons: Buttons; tool: string; color: string; paper: string } = $props();
  const OUT = 95, IN = 53, MIDDLE = 74;
  const at = (angle: number, r: number) => { const a = (angle * Math.PI) / 180; return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`; };
  const wedge = ({ from, to }: Place) => `M${at(from, OUT - 0.5)}A${OUT - 0.5} ${OUT - 0.5} 0 0 1 ${at(to, OUT - 0.5)}L${at(to, IN + 0.5)}A${IN + 0.5} ${IN + 0.5} 0 0 0 ${at(from, IN + 0.5)}Z`;
  /** The same small stroke with every pen, pressed as each shows best. */
  const line = (nib: Nib) => svgPath(new Trace(nib, 2.4, 1).update(Float32Array.from({ length: 33 * STRIDE }, (_, i) => {
    const n = Math.floor(i / STRIDE), u = n / 32;
    return [-13 + 26 * u, 4.2 * Math.sin(u * 6.4 - 0.2), nib === "brush" ? 0.16 + 0.62 * Math.sin(u * Math.PI) ** 1.5 : 0.5, 0, 0, n * 15][i % STRIDE];
  }), true).dabs);
  const has = ({ take }: Place) => ("nib" in take ? tool === "pen" && chosen.nib === take.nib : "tool" in take ? tool === take.tool : take.colour === color.toLowerCase());
  /** In 90 ms once he moves. Held still it may yet be a tap, so for its first moments it is hardly there. */
  const opens = (_: Element, { held }: { held: boolean }) => ({ duration: still() ? 0 : held ? 170 : 90, css: (t: number) => {
    const u = held ? Math.max(0, t * 1.9 - 0.9) : t;
    return `opacity: ${u}; scale: ${0.82 + 0.18 * (1 - (1 - u) ** 3)}`;
  } });
</script>

{#if buttons.ring}
  <svg class="ring" viewBox="-95 -95 190 190" width="190" height="190" aria-hidden="true" style:left={`${buttons.ring.x}px`} style:top={`${buttons.ring.y}px`} in:opens={{ held: buttons.ring.held }} out:fade={{ duration: still() ? 0 : 90 }}>
    <path class="ground" fill-rule="evenodd" d="M{-OUT} 0a{OUT} {OUT} 0 1 0 {2 * OUT} 0a{OUT} {OUT} 0 1 0 {-2 * OUT} 0M{-IN} 0a{IN} {IN} 0 1 0 {2 * IN} 0a{IN} {IN} 0 1 0 {-2 * IN} 0" />
    {#if buttons.aim}<path class="aim" d={wedge(buttons.aim)} />{/if}
    <g class="lines"><circle r={OUT - 0.5} /><circle r={IN + 0.5} />{#each [-150, -30, 30, 150] as angle (angle)}<path d="M{at(angle, IN + 7)}L{at(angle, OUT - 7)}" />{/each}</g>
    {#each PLACES as place (place.at)}
      <g transform="translate({at(place.at, MIDDLE)})" class:lit={place === buttons.aim || has(place)}>
        {#if "nib" in place.take}<path class="nib" class:settled={INKS[place.take.nib].settles && place !== buttons.aim} transform="rotate(-28.65)" d={line(place.take.nib)} />
        {:else if "colour" in place.take}
          <rect x="-6" y="-6" width="12" height="12" rx="4" fill={displayColor(place.take.colour, paper)} />
          {#if has(place)}<rect class="around" x="-9.5" y="-9.5" width="19" height="19" rx="6.5" />{/if}
        {:else}<path class="sign" transform="scale(.7083) translate(-12 -12)" d={ICONS[place.take.tool === "lasso" ? "tool-select" : "tool-eraser"]} />{/if}
      </g>
    {/each}
  </svg>
{/if}
{#if buttons.mark}<i class="mark" class:pen={tool !== "highlighter"} aria-hidden="true" style:background={displayColor(color, paper)} style:transform={`translate(${buttons.mark[0] + 9}px, ${buttons.mark[1] - 13}px) rotate(24deg)`}></i>{/if}

<style>
  .ring { position: absolute; z-index: 5; margin: -95px 0 0 -95px; overflow: visible; pointer-events: none; }
  .ground { fill: var(--solid-panel); }
  .aim { fill: color-mix(in srgb, var(--ink) 14%, transparent); }
  .lines { fill: none; stroke: var(--hairline); stroke-width: 1; }
  g:not(.lit) > :is(.nib, .sign) { opacity: 0.62; }
  .nib { fill: var(--ink); }
  .sign { fill: none; stroke: var(--ink); stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
  .around { fill: none; stroke: var(--ink); stroke-width: 1; }
  .mark { position: absolute; top: 0; left: 0; z-index: 5; width: 5px; height: 21px; margin: -10px 0 0 -2px; border-radius: 1px; pointer-events: none; }
  .mark.pen { height: 5px; margin: -2px 0 0 -2px; border-radius: 50%; }
</style>
