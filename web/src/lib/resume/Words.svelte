<script lang="ts" module>
  import type { Laid } from "./bits";
  import type { Page } from "./types";

  /** Where each page begins: the next one follows right under the last, without the empty edges between them. */
  export function topsOf(page: Page, laid: Laid): number[] {
    const first = Math.min(...laid.runs.filter((run) => run.page === 0).map((run) => run.y - run.size));
    return page.spans.map((_, at) => at * (page.size[1] - 2 * first + 14));
  }
</script>

<script lang="ts">
  import { cut, type Lit, type Piece } from "./bits";
  import { setting, type Faces } from "./face";

  /** The words of a page where its PDF has them, in points. */
  let { page, laid, tops, faces, tone, without, below = Infinity, by = 0, marks }: {
    page: Page;
    laid: Laid;
    tops: number[];
    faces: Faces;
    /** The class of a word. */
    tone?: (piece: Piece) => string;
    /** Rows that somebody else draws: the open line. */
    without?: number[];
    /** What stands lower than this moves down `by` that much. */
    below?: number;
    by?: number;
    /** Words to light up, by the bit they stand in. */
    marks?: Map<number, Lit[]>;
  } = $props();

  const moved = (y: number) => y + (y > below ? by : 0);
  let pen: CanvasRenderingContext2D | null = null;
  /** A word in another typeface than the paper's is drawn as wide as it prints. */
  function fitted({ text, size, w }: Piece, family: string): string {
    pen ??= document.createElement("canvas").getContext("2d")!;
    pen.font = `${size * 10}px ${family}`;
    return `transform:scaleX(${(w * 10) / pen.measureText(text).width});transform-origin:0 0;`;
  }
  function style(piece: Piece, y: number): string {
    const { family, base, other } = faces.on[piece.font];
    return `left:${piece.x}px;top:${moved(y) - (0.5 + base) * piece.size}px;font-size:${piece.size}px;font-family:${family};${setting(page.look, laid.bits[piece.near]?.kind)}${other ? fitted(piece, family) : ""}`;
  }
</script>

{#each page.rules as rules, at (at)}{#each rules as [left, y, right, thick], i (i)}<hr style={`left:${left}px;top:${moved(tops[at] + y) - thick / 2}px;width:${right - left}px;height:${thick}px`} />{/each}{/each}
{#each laid.runs as run, r (r)}
  {#if !without?.includes(r)}
    {#each run.pieces as piece, i (i)}
      <span class={tone?.(piece)} style={style(piece, tops[run.page] + run.y)} data-bit={piece.bit}>{#each cut(piece.text, piece.from, marks?.get(piece.bit) ?? []) as part, k (k)}{#if part.late !== undefined}<mark style:animation-delay={`${part.late}ms`}>{part.text}</mark>{:else}{part.text}{/if}{/each}{" "}</span>
    {/each}
  {/if}
{/each}

<style>
  span {
    position: absolute;
    line-height: 1;
    white-space: pre;
    transition: color 0.3s, opacity 0.3s;
  }
  hr {
    position: absolute;
    margin: 0;
    border: 0;
    background: currentColor;
    transition: background 0.3s;
  }
  mark {
    background: none;
    color: inherit;
  }
</style>
