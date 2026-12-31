<script lang="ts">
  import { untrack } from "svelte";
  import { EXAM, LETTER, onLetter } from "../ink/letter";
  import { printLetter, saveLetter } from "../ink/letterPaper";
  import type { Room } from "../ink/marks";
  import { PAST, piece } from "../ink/piece";
  import { still } from "../motion";
  import { bounds, letterOf, markBox, type Bounds } from "../notesCanvas";
  import OverflowMenu from "../ui/OverflowMenu.svelte";
  import type { Scope } from "./exam";
  import { formulasOf, type Piece } from "./formulas";
  import type { ExamPage } from "./pages";
  import { smallPages } from "./small";

  /**
   * One sheet: every formula of the pages in his own ink, as it is printed. The first time they leave their pages, which
   * stand small beside it, and glide to their places one after another. A press shows where one is from, another goes there.
   */
  let { scope, pages, w, h, paper, go }: { scope: Scope; pages: ExamPage[]; w: number; h: number; paper: string; go: (page: number, room: Room) => void } = $props();
  /** As drawn: a sheet of 600 by 780, and the small pages 190 beside it in a field of 400. */
  const SHEET = { w: 600, h: 780 }, BESIDE = 190, FIELD = { w: 400, h: 706, top: 37 };
  const WAITS = 700, NEXT = 420, GLIDES = 900, ALL = 9000;

  const pieces = $derived(formulasOf(pages));
  const places = $derived(onLetter(pieces.map(({ at, head }) => ({ ...at, head })), EXAM));
  const unit = $derived(Math.min(1, (h - 50) / SHEET.h, (w - 60) / (SHEET.w + BESIDE + FIELD.w)));
  const at = $derived({ x: Math.round((w - (SHEET.w + BESIDE + FIELD.w) * unit) / 2), y: Math.round((h - SHEET.h * unit) / 2) });
  /** Letter paper on the sheet. */
  const scale = $derived((SHEET.w * unit) / LETTER.w);
  const rooms = $derived(pages.map((page) => bounds(page.elements.map(markBox))!));
  const small = $derived(smallPages(rooms, FIELD.w * unit, FIELD.h * unit, 14 * unit).map((one) => ({ ...one, x: one.x + at.x + (SHEET.w + BESIDE) * unit, y: one.y + at.y + FIELD.top * unit })));
  /** A place of a page on its small picture. */
  const onSmall = ({ page, at: { x, y, w, h } }: Piece) => { const i = pages.indexOf(page), k = small[i].scale; return { x: small[i].x + (x - rooms[i].x) * k, y: small[i].y + (y - rooms[i].y) * k, w: w * k, h: h * k, k }; };
  const own = $derived(pieces.map((one, i) => { const { x, y, scale: k } = places[i]; return { x: at.x + x * scale, y: at.y + y * scale, k: k * scale, from: onSmall(one) }; }));

  // ── The first time ───────────────────────────────────────────────────────
  const SEEN = "kitty.exam.sheets";
  /** Once for each exam: it is not a film to sit through again. */
  function first(): boolean {
    const name = `${scope.course} ${scope.to}`;
    try {
      const seen: string[] = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
      if (seen.includes(name)) return false;
      localStorage.setItem(SEEN, JSON.stringify([...seen.slice(-39), name]));
    } catch { /* Then it is the first time every time. */ }
    return !still();
  }
  /** So many of them are at their places or on their way there. */
  let gone = $state(untrack(() => (first() ? 0 : Infinity)));
  $effect(() => {
    if (gone >= pieces.length) return;
    const timer = setTimeout(() => (gone += 1), gone ? Math.min(NEXT, ALL / pieces.length) : WAITS);
    return () => clearTimeout(timer);
  });

  // ── Where one is from ────────────────────────────────────────────────────
  let on = $state.raw<Piece | null>(null);
  function press(event: MouseEvent, one: Piece) {
    event.stopPropagation();
    gone = Infinity;
    if (on !== one) { on = one; return; }
    const { x, y, w, h }: Bounds = one.at;
    go(one.page.id, { l: x, t: y, r: x + w, b: y + h });
  }
  const lead = $derived.by(() => {
    const i = on ? pieces.indexOf(on) : -1;
    if (i < 0) return null;
    const { x, y, k, from } = own[i], [x1, y1] = [x + pieces[i].at.w * k + 8, y + (pieces[i].at.h * k) / 2], y2 = from.y + from.h / 2;
    return { path: `M${x1} ${y1} C${x1 + 120} ${y1} ${from.x - 140} ${y2} ${from.x - 4} ${y2}`, box: from };
  });

  // ── Out of the app ───────────────────────────────────────────────────────
  const letter = () => letterOf("", pieces, EXAM);
  let error = $state("");
  const out = (work: () => Promise<unknown>) => void work().catch((cause: Error) => { error = cause.message; });
  const print = () => out(async () => printLetter(await letter()));
  const save = () => out(async () => saveLetter(`${scope.course} one sheet`, await letter()));
</script>

<svelte:window onkeydown={(event) => { if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "p") { event.preventDefault(); print(); } }} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (a press beside a formula lets go of it, as Escape leaves) -->
<div class="field" onpointerdown={() => (gone = Infinity)} onclick={() => (on = null)}>
  {#each pages as page, i (page.id)}<canvas class="small" aria-hidden="true" style:left={`${small[i].x - PAST}px`} style:top={`${small[i].y - PAST}px`} use:piece={{ elements: page.elements, at: rooms[i], scale: small[i].scale, paper }}></canvas>{/each}
  <section class="sheet" aria-label="Formulas" style:left={`${at.x}px`} style:top={`${at.y}px`} style:width={`${SHEET.w * unit}px`} style:height={`${SHEET.h * unit}px`}>
    <div class="out"><OverflowMenu label="Sheet actions" items={[{ label: "Print…", kbd: "Ctrl P", onselect: print }, { label: "Save as PDF", onselect: save }]} /></div>
  </section>
  {#if error}<p role="alert">{error}</p>{/if}
  {#each pieces as one, i (one)}
    {@const { x, y, k, from } = own[i]}{@const waits = i >= gone}
    <button type="button" class="piece" class:head={one.head} class:waits aria-label={`${one.head ? "Heading" : "Formula"} from ${one.page.title}`} aria-pressed={on === one} style:left={`${x - PAST}px`} style:top={`${y - PAST}px`}
      style:transform={waits ? `translate(${from.x - x}px, ${from.y - y}px) scale(${from.k / k})` : "none"} style:--glides={`${gone === Infinity ? 0 : GLIDES}ms`} onclick={(event) => press(event, one)}>
      <canvas use:piece={{ elements: one.elements, at: one.at, scale: k, paper }}></canvas>
    </button>
  {/each}
  {#if lead}<svg aria-hidden="true"><path d={lead.path} /><rect x={lead.box.x - 3} y={lead.box.y - 3} width={lead.box.w + 6} height={lead.box.h + 6} /></svg>{/if}
</div>

<style>
  .field { position: absolute; inset: 0; }
  canvas { display: block; }
  .small { position: absolute; opacity: 0.5; pointer-events: none; }
  .sheet { position: absolute; box-sizing: border-box; border: 1px solid #2c2c2e; }
  .out { position: absolute; top: 8px; right: 8px; opacity: 0; transition: opacity 160ms ease-out; }
  .field:has(.sheet:is(:hover, :focus-within), .piece:is(:hover, :focus-visible)) .out, .out:has(:global([aria-expanded="true"])) { opacity: 1; }
  .piece { position: absolute; padding: 0; border-radius: 0; background: none; transform-origin: 4px 4px; transition: transform var(--glides) cubic-bezier(0.5, 0, 0.2, 1), opacity var(--glides); }
  .piece.waits { opacity: 0.6; }
  .piece:focus-visible { outline: 1px solid #beafea; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; fill: none; stroke: #beafea; stroke-width: 1; pointer-events: none; }
  p { position: absolute; bottom: 12px; left: 50%; margin: 0; translate: -50% 0; color: var(--subtle); }
</style>
