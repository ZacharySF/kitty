<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { bits, lay, together, twin, type Laid, type Lit, type Piece } from "./bits";
  import type { Desk, Sheet } from "./desk.svelte";
  import { faces as load, type Faces } from "./face";
  import Light from "./Light.svelte";
  import Line from "./Line.svelte";
  import { titled, UNKNOWN } from "./parts";
  import { slotOf } from "./slot";
  import { rowsOf, sideBySide, type Row } from "./steps";
  import Under from "./Under.svelte";
  import Words, { topsOf } from "./Words.svelte";

  /**
   * The resume itself, white on black: the whole sheet, one line of it close, or every resume side by side with the
   * lines they share joined by rows of dots. A press on a line opens it; the wheel with Ctrl, or two fingers, steps back.
   */
  let { desk, width, height, marks, facts }: {
    desk: Desk;
    /** The room there is, in pixels. */
    width: number;
    height: number;
    /** The words a job asks for, where they stand on the open sheet. */
    marks: Map<number, Lit[]> | null;
    facts: boolean;
  } = $props();

  /** One drawing, ready to be shown. */
  type Ready = { id: string; sheet: Sheet; laid: Laid; tops: number[]; group: number[]; rows: Row[]; faces: Faces };
  let typefaces = $state.raw<Record<string, Faces>>({});
  const look = (sheet: Sheet) => `${sheet.page.look} ${Object.keys(sheet.page.faces).join()}`;
  $effect(() => {
    for (const sheet of Object.values(desk.sheets)) {
      const name = look(sheet);
      if (untrack(() => typefaces)[name]) continue;
      load(sheet.page).then((found) => (typefaces = { ...typefaces, [name]: found }), (error) => desk.warn(error));
    }
  });
  const made = new WeakMap<Sheet, Omit<Ready, "faces">>();
  function read(id: string): Ready | null {
    const sheet = desk.sheets[id];
    const faces = sheet && typefaces[look(sheet)];
    if (!faces) return null;
    let ready = made.get(sheet);
    if (!ready) {
      const list = bits(sheet.doc);
      const laid = lay(sheet.page, list);
      made.set(sheet, (ready = { id, sheet, laid, tops: topsOf(sheet.page, laid), group: together(list), rows: rowsOf(list) }));
    }
    return { ...ready, faces };
  }
  const ids = $derived((desk.start?.versions ?? []).map((one) => one.id).filter((id) => desk.sheets[id] && !desk.standing[id]?.problem));
  const all = $derived(ids.map(read).filter((one) => one !== null));
  const order = $derived(sideBySide(all.map((one) => one.id), (a, b) => {
    const has = new Set(all.find((one) => one.id === b)!.rows.map((row) => row.key));
    return all.find((one) => one.id === a)!.rows.filter((row) => has.has(row.key)).length;
  }).map((id) => all.find((one) => one.id === id)!));
  const own = $derived(all.find((one) => one.id === desk.id) ?? null);
  const shown = $derived(desk.every ? order : own ? [own] : []);
  const baseOf = (one: Ready, run: number) => one.tops[one.laid.runs[run].page] + one.laid.runs[run].y;

  /* ---- the open line ---- */

  const drawn = $derived(own && desk.openAt >= 0 ? twin(own.laid.bits, desk.pieces, desk.openAt) : -1);
  const before = $derived.by(() => {
    for (let at = desk.openAt - 1; own && at >= 0; at--) {
      const there = twin(own.laid.bits, desk.pieces, at);
      if (there >= 0 && own.laid.on[there].length) return there;
    }
    return -1;
  });
  const slot = $derived(own && desk.piece ? slotOf(own.sheet.page, own.laid, own.tops, desk.piece, drawn >= 0 && own.laid.on[drawn].length ? drawn : -1, before) : null);
  let rows = $state(1);
  let under = $state(0);
  /** How far what stands below the open line makes room for it. */
  const grown = $derived(slot ? (rows - Math.max(slot.rows, 1)) * slot.pitch + (slot.rows ? 0 : slot.y - (before >= 0 ? baseOf(own!, own!.laid.on[before].at(-1)!) : slot.y - slot.pitch)) : 0);
  const push = $derived(slot ? grown + under : 0);
  const words = (text: string) => text.replace(/\s+/g, " ").trim();
  /** The rows of the drawing count once it says the same words as the open line. */
  const breaks = $derived(own && desk.piece && drawn >= 0 && words(own.laid.bits[drawn].shows) === words(desk.piece.shows) && !desk.waiting(desk.piece.at) ? own.laid.rows[drawn] : null);

  /* ---- where the sheets lie ---- */

  const GAP = 32;
  const EDGE = 16;
  let scroll = $state(0);
  let side = $state(0);
  const wide = $derived(own ? own.sheet.page.size[0] - 2 * own.sheet.page.margin : 1);
  const K = $derived(own ? Math.min(height / (0.96 * own.sheet.page.size[1]), (width - 2 * EDGE) / (wide + 20)) : 1);
  /** What is missing for a job stands beside the sheet, so the sheet makes room where the window has none. */
  const centre = $derived(own && marks ? Math.max(wide * K * 0.5 + EDGE, Math.min(width / 2, width - 260 - (own.sheet.page.size[0] * K) / 2)) : width / 2);
  const column = $derived(Math.max(352, (width - 2 * EDGE - GAP * (order.length - 1)) / Math.max(1, order.length)));
  const span = $derived.by(() => {
    const scale = Math.min(column / wide, K);
    return { scale, each: wide * scale, left: Math.max(EDGE, (width - order.length * wide * scale - (order.length - 1) * GAP) / 2) };
  });
  const widest = $derived(span.left * 2 + order.length * span.each + (order.length - 1) * GAP);
  const close = $derived(Math.min(K * 1.74, (width - 2 * EDGE) / (wide + 14)));
  type Spot = { x: number; y: number; k: number };
  function spotOf(one: Ready): Spot {
    const [across] = one.sheet.page.size;
    if (desk.every) {
      const k = span.scale;
      return { x: span.left + order.indexOf(one) * (span.each + GAP) - one.sheet.page.margin * k - side, y: 18 - scroll, k };
    }
    if (slot && desk.sel) return { x: width / 2 - (across / 2) * close, y: height * 0.458 - ((slot.y - slot.pitch / 2 + slot.y + (rows - 1) * slot.pitch + slot.pitch / 2) / 2 - slot.size * 0.3) * close, k: close };
    return { x: centre - (across / 2) * K, y: -scroll, k: K };
  }
  const spots = $derived(new Map(shown.map((one) => [one.id, spotOf(one)])));
  const foot = (one: Ready) => Math.max(...one.laid.runs.map((run) => one.tops[run.page] + run.y)) + (one.sheet.page.fits ? 0 : 20);
  const lowest = $derived(Math.max(0, ...shown.map((one) => (foot(one) + 24) * (desk.every ? span.scale : K) - height + (desk.every ? 18 : 0))));
  $effect(() => {
    void [desk.every, desk.id];
    scroll = side = 0;
  });
  $effect(() => {
    scroll = Math.min(untrack(() => scroll), lowest);
  });

  /* ---- what is lit ---- */

  let hover = $state.raw<{ id: string; bit: number } | null>(null);
  /** The line written in last: it stays lit among the others. */
  let latest = $state("");
  const keyOf = (one: Ready, bit: number) => one.rows.find((row) => row.bits.includes(bit))?.key ?? "";
  $effect(() => {
    if (own && drawn >= 0) latest = untrack(() => keyOf(own, drawn));
  });
  const shares = $derived.by(() => {
    const count = new Map<string, number>();
    for (const one of order) for (const key of new Set(one.rows.map((row) => row.key))) count.set(key, (count.get(key) ?? 0) + 1);
    return count;
  });
  const over = $derived(desk.every ? (hover && keyOf(all.find((one) => one.id === hover!.id) ?? order[0], hover.bit)) || latest : "");
  /** Lines with something to settle, and lines with a wording beside them. */
  const doubts = $derived(new Set(desk.found.filter((one) => one.key && (one.level === "error" || UNKNOWN.has(one.rule)) && one.level !== "info").map((one) => one.key!)));
  function tone(one: Ready): (piece: Piece) => string {
    const { laid, group, rows, sheet } = one;
    const open = one === own && drawn >= 0 ? group[drawn] : -2;
    const near = hover?.id === one.id ? group[hover.bit] : -2;
    if (desk.every) {
      const key = new Map(rows.flatMap((row) => row.bits.map((bit) => [bit, row.key] as const)));
      return ({ near }) => {
        const mine = key.get(near) ?? "";
        return `${mine && shares.get(mine) === 1 ? "own" : ""} ${mine && mine === over ? "now" : ""} ${laid.bits[near]?.id === desk.fresh ? "fresh" : ""}`;
      };
    }
    return (piece) => {
      const bit = laid.bits[piece.near];
      if (!bit) return "";
      const lit = group[piece.near] === (desk.sel ? open : near) && (piece.bit >= 0 || group[piece.near] === open || piece.text === "•");
      const sign = piece.bit < 0 || desk.light ? "" : bit.line?.ideas.length ? "idea" : doubts.has(bit.part) ? "doubt" : "";
      return `${lit ? "lit" : ""} ${sign} ${desk.pointed === bit.part ? "pointed" : ""} ${bit.id === desk.fresh ? "fresh" : ""} ${sheet.page.allowed < sheet.page.pages ? "long" : ""}`;
    };
  }

  /* ---- the rows of dots between them ---- */

  type Join = { key: string; d: string };
  const joins = $derived.by(() => {
    const found: Join[] = [];
    if (!desk.every) return found;
    /** A row's first line of print: where it begins and ends on the stage. */
    const edge = (one: Ready, row: Row) => {
      const { x, y, k } = spots.get(one.id)!;
      const runs = row.bits.flatMap((bit) => one.laid.on[bit]);
      if (!runs.length) return null;
      const top = Math.min(...runs.map((run) => baseOf(one, run)));
      const first = runs.filter((run) => baseOf(one, run) < top + 0.5).map((run) => one.laid.runs[run]);
      const bullet = one.laid.runs[runs[0] - 1]?.pieces[0].text === "•";
      return { left: x + Math.min(...first.map((run) => run.x)) * k - (bullet ? 14 : 7), right: x + Math.max(...first.map((run) => run.right)) * k + 7, y: y + (top - 0.3 * first[0].size) * k };
    };
    order.slice(1).forEach((to, i) => {
      const from = order[i];
      const ends = spots.get(from.id)!.x + (from.sheet.page.margin + wide) * span.scale;
      const begins = spots.get(to.id)!.x + to.sheet.page.margin * span.scale - 4;
      for (const row of from.rows) {
        const there = to.rows.find((one) => one.key === row.key);
        const [a, b] = [edge(from, row), there && edge(to, there)];
        if (!a || !b || b.left - a.right < 6) continue;
        const start = Math.max(a.right, ends - 30);
        const middle = (start + begins) / 2;
        found.push({ key: row.key, d: `M${a.right} ${a.y}H${start}C${middle} ${a.y} ${middle} ${b.y} ${begins} ${b.y}H${b.left}` });
      }
    });
    return found;
  });

  /* ---- pressing, pulling, stepping back ---- */

  let stage: HTMLElement;
  const pen = document.createElement("canvas").getContext("2d")!;
  /** The piece under a point of the stage, and which of its letters. */
  function hit(event: { clientX: number; clientY: number }): { one: Ready; bit: number; caret: number } | null {
    const box = stage.getBoundingClientRect();
    for (const one of shown) {
      const { x, y, k } = spots.get(one.id)!;
      const [px, py] = [(event.clientX - box.left - x) / k, (event.clientY - box.top - y) / k];
      if (px < one.sheet.page.margin - 14 || px > one.sheet.page.margin + wide + 14) continue;
      const near = (run: number) => {
        const top = baseOf(one, run) + (slot && one === own && !desk.every && baseOf(one, run) > slot.end + 0.5 ? push : 0) - 0.3 * one.laid.runs[run].size;
        return Math.abs(top - py);
      };
      const among = one.laid.runs.map((_, run) => run).filter((run) => near(run) < 0.72 * one.laid.runs[run].size && one.laid.runs[run].pieces.some((piece) => piece.near >= 0));
      if (!among.length) continue;
      const row = Math.min(...among.map(near));
      const aside = (run: number) => Math.max(one.laid.runs[run].x - px, px - one.laid.runs[run].right, 0);
      const run = one.laid.runs[among.filter((run) => near(run) < row + 1).sort((a, b) => aside(a) - aside(b))[0]];
      const at = run.pieces.findLastIndex((piece) => piece.x <= px + 0.1);
      const piece = run.pieces[Math.max(0, at)];
      if (piece.bit < 0) return { one, bit: piece.near, caret: piece.text === "•" ? 0 : one.laid.bits[piece.near].shows.length };
      pen.font = `${piece.size * 10}px ${one.faces.on[piece.font].family}`;
      const whole = pen.measureText(piece.text).width || 1;
      const into = (px - piece.x) / piece.w;
      let letters = 0;
      while (letters < piece.text.length && (pen.measureText(piece.text.slice(0, letters)).width + pen.measureText(piece.text.slice(0, letters + 1)).width) / 2 / whole < into) letters++;
      return { one, bit: piece.bit, caret: piece.from + letters };
    }
    return null;
  }
  /** The same piece in the text as it is now: the drawing may be a moment behind. */
  function address(one: Ready, bit: number): string {
    if (one !== own) return one.laid.bits[bit].id;
    return (desk.pieces.find((_, i) => twin(one.laid.bits, desk.pieces, i) === bit) ?? one.laid.bits[bit]).id;
  }
  const inside = (target: EventTarget | null) => target instanceof Element && target.closest("[contenteditable], .under, button, input, label") !== null;
  let drag = $state.raw<{ id: string; bit: number; x: number; y: number; going: boolean } | null>(null);
  let dropped = false;

  function press(event: MouseEvent): void {
    if (inside(event.target) || desk.light) return;
    if (dropped) return void (dropped = false);
    const spot = hit(event);
    if (!spot) {
      if (desk.every) {
        const one = sheetAt(event.clientX);
        if (one) return stepIn(one.id);
      }
      return desk.select(null);
    }
    const id = address(spot.one, spot.bit);
    desk.every = false;
    if (spot.one.id === desk.id) desk.select(id, { caret: spot.caret });
    else void desk.open(spot.one.id, id, spot.caret);
  }
  function down(event: PointerEvent): void {
    if (inside(event.target)) return;
    dropped = false;
    if (event.pointerType === "touch") fingers.set(event.pointerId, event);
    if (!desk.every || event.button || fingers.size > 1) return;
    const spot = hit(event);
    if (spot && shares.get(keyOf(spot.one, spot.bit)) === 1) drag = { id: spot.one.id, bit: spot.bit, x: event.clientX, y: event.clientY, going: false };
  }
  function move(event: PointerEvent): void {
    if (fingers.has(event.pointerId)) pinch(event);
    if (drag && (drag.going || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 6)) {
      const box = stage.getBoundingClientRect();
      if (!drag.going) stage.setPointerCapture(event.pointerId);
      drag = { ...drag, x: event.clientX - box.left, y: event.clientY - box.top, going: true };
      return;
    }
    if (event.pointerType === "touch" || desk.light) return;
    const spot = inside(event.target) ? null : hit(event);
    if (spot?.one.id !== hover?.id || spot?.bit !== hover?.bit) hover = spot && { id: spot.one.id, bit: spot.bit };
  }
  const sheetAt = (x: number): Ready | undefined => {
    const at = Math.floor((x - stage.getBoundingClientRect().left + side - span.left + GAP / 2) / (span.each + GAP));
    return order[Math.max(0, Math.min(order.length - 1, at))];
  };
  function up(event: PointerEvent): void {
    fingers.delete(event.pointerId);
    const pulled = drag;
    drag = null;
    if (!pulled?.going) return;
    dropped = true;
    const to = sheetAt(event.clientX);
    const from = all.find((one) => one.id === pulled.id);
    if (to && from && to.id !== pulled.id) void desk.copyTo(pulled.id, from.laid.bits[pulled.bit], to.id);
  }

  function stepIn(id: string): void {
    desk.every = false;
    if (id !== desk.id) void desk.open(id);
  }
  /** One step back: from a line to its sheet, from there to every sheet. */
  export function stepBack(): boolean {
    if (desk.sel) desk.select(null);
    else if (!desk.every && order.length > 1 && !desk.panel) desk.every = true;
    else return false;
    return true;
  }
  let turned = 0;
  let rested = 0;
  function wheel(event: WheelEvent): void {
    if (inside(event.target) && !event.ctrlKey) return;
    if (!event.ctrlKey) {
      if (desk.sel) return;
      const down = event.shiftKey ? 0 : event.deltaY;
      const right = event.shiftKey ? event.deltaY : event.deltaX;
      scroll = Math.max(0, Math.min(lowest, scroll + down));
      if (desk.every) side = Math.max(0, Math.min(widest - width, side + right));
      return;
    }
    event.preventDefault();
    if (event.timeStamp - rested < 350) return; // the rest of the same turn
    turned += event.deltaY;
    if (Math.abs(turned) < 24) return;
    rested = event.timeStamp;
    zoom(turned > 0, event);
    turned = 0;
  }
  function zoom(out: boolean, at: { clientX: number; clientY: number }): void {
    if (desk.light) return;
    if (out) return void stepBack();
    if (desk.every) {
      const one = sheetAt(at.clientX);
      if (one) stepIn(one.id);
    } else if (!desk.sel) {
      const spot = hit(at);
      if (spot) desk.select(address(spot.one, spot.bit), { caret: spot.caret });
    }
  }
  const fingers = new Map<number, PointerEvent>();
  let apart = 0;
  function pinch(event: PointerEvent): void {
    fingers.set(event.pointerId, event);
    const [a, b] = [...fingers.values()];
    if (!b) return void (apart = 0);
    const now = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    apart ||= now;
    if (now / apart > 0.8 && now / apart < 1.25) return;
    dropped = true; // letting go is no press
    zoom(now < apart, { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
    apart = now;
  }

  /* ---- with the arrows ---- */

  function go(way: "before" | "after" | "up" | "down", column: number): void {
    const one = own!;
    const seen = [...new Set(one.laid.runs.flatMap((run) => run.pieces.map((piece) => piece.bit)))].filter((bit) => bit >= 0);
    const place = (bit: number) => [baseOf(one, one.laid.on[bit][0]), baseOf(one, one.laid.on[bit].at(-1)!)];
    const here = drawn >= 0 && one.laid.on[drawn].length ? drawn : before;
    const at = seen.indexOf(here);
    let to: number | undefined;
    if (way === "before") to = drawn === here ? seen[at - 1] : here;
    else if (way === "after") to = seen[at + 1];
    else if (way === "down") to = seen.find((bit) => place(bit)[0] > place(here)[1] + 1);
    else if (drawn !== here) to = here;
    else {
      const above = seen.filter((bit) => place(bit)[1] < place(here)[0] - 1);
      const row = Math.max(...above.map((bit) => place(bit)[1]));
      to = above.find((bit) => place(bit)[1] > row - 1);
    }
    if (to === undefined) return;
    const { shows } = one.laid.bits[to];
    const begins = way === "up" ? one.laid.rows[to].at(-1)! : 0;
    desk.select(address(one, to), { caret: way === "before" ? shows.length : way === "after" ? 0 : Math.min(shows.length, begins + column) });
  }
  /** The first line of the sheet, or the last: what an arrow opens while none is. */
  export function begin(atEnd: boolean): void {
    const bit = own && (atEnd ? own.laid.bits.findLastIndex((_, i) => own.laid.on[i].length) : own.laid.bits.findIndex((_, i) => own.laid.on[i].length));
    if (own && bit !== null && bit >= 0) desk.select(address(own, bit));
  }
  /** What the paper is made from when it is printed. */
  export const printed = (): (Ready & { spot: Spot }) | null => own && { ...own, spot: { x: width / 2 - (own.sheet.page.size[0] * K) / 2, y: 0, k: K } };
  /** Where the sheet ends at the right, for what stands beside it. */
  export const edge = (): number => (own ? centre + (own.sheet.page.size[0] * K) / 2 : 0);
  onMount(() => () => fingers.clear());
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the arrows, Enter and Escape do the same) -->
<div class="stage" class:close={Boolean(slot && desk.sel)} class:every={desk.every} class:asked={Boolean(marks)} class:light={desk.light} class:pointing={desk.pointed !== null && !desk.sel} role="group" aria-label={desk.every ? "Every resume" : own ? titled(own.id) : "Resume"} bind:this={stage}
  onmousedown={(event) => { if (!inside(event.target)) event.preventDefault(); }} onclick={press} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onpointerleave={() => (hover = null)} onwheel={wheel}>
  {#each shown as one (one.id)}
    {@const { x, y, k } = spots.get(one.id)!}
    {@const mine = one === own && !desk.every}
    {@const { page } = one.sheet}
    {@const last = Math.max(...one.laid.runs.map((run) => one.tops[run.page] + run.y))}
    <div class="sheet" data-sheet={one.id} style={`width:${page.size[0]}px;transform:translate(${x}px,${y}px) scale(${k});--bold:${one.faces.hand[1].family}`} in:fade={{ duration: desk.every ? 250 : 0 }}>
      <Words {page} laid={one.laid} tops={one.tops} faces={one.faces} tone={tone(one)} without={mine && slot ? slot.runs : undefined} below={mine && slot ? (slot.rows ? slot.end : slot.y - 1) : undefined} by={mine ? push : 0} marks={mine && marks ? marks : undefined} />
      {#if page.fits && page.room > 0}<i class="free" style={`left:${page.margin}px;width:${wide}px;top:${last + 0.25 * page.type + 2 + (mine ? push : 0)}px;height:${Math.max(0, page.room - (mine && slot ? rows - slot.rows : 0)) * page.pitch}px;background-size:6px ${page.pitch}px`}></i>{/if}
      {#each one.tops.slice(1) as top (top)}<i class="end" style={`left:${page.margin}px;width:${wide}px;top:${top + 12}px`} title="A new page begins"></i>{/each}
      {#if mine && slot && desk.piece}
        {#key desk.sel!.n}
          <Line {desk} bit={desk.piece} {slot} {page} faces={one.faces} bind:rows {breaks} {go} />
          <div class="under" bind:clientHeight={under} style={`left:${slot.left}px;width:${slot.width}px;top:${slot.y + (rows - 1) * slot.pitch + 0.3 * slot.size}px;font:${slot.size}px/${slot.pitch}px ${one.faces.hand[0].family}`}>
            <Under {desk} bit={desk.piece} place={page.places[desk.piece.part]} {facts} />
          </div>
        {/key}
      {/if}
      {#if mine && desk.light}<Light {desk} tops={one.tops} laid={one.laid} />{/if}
    </div>
  {/each}
  {#if desk.every}
    {#each order as one (one.id)}<h2 style={`left:${spots.get(one.id)!.x + one.sheet.page.margin * span.scale}px;width:${span.each}px;top:${12 - scroll}px`} in:fade={{ duration: 250 }}>{one.sheet.doc.title}</h2>{/each}
    <svg aria-hidden="true" in:fade={{ duration: 200, delay: 200 }}>{#each joins as join, i (i)}<path class:now={join.key === over} d={join.d} />{/each}</svg>
  {/if}
  {#if drag?.going}<div class="fly" style={`left:${drag.x - 60}px;top:${drag.y - 8}px;font-family:${own?.faces.hand[0].family}`}>{all.find((one) => one.id === drag!.id)?.laid.bits[drag.bit].shows}</div>{/if}
</div>

<style>
  .stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    user-select: none;
    touch-action: none;
  }
  .sheet {
    position: absolute;
    left: 0;
    top: 0;
    color: #f5f5f7;
    font-kerning: normal;
    font-variant-ligatures: none;
    text-rendering: geometricPrecision;
    transform-origin: 0 0;
    transition: transform 0.3s cubic-bezier(0.3, 0, 0.2, 1), color 0.3s;
    cursor: text;
  }
  .stage.close .sheet,
  .stage.asked .sheet {
    color: #4a4a4d;
  }
  .stage.pointing .sheet {
    color: #86868b;
  }
  .stage.every .sheet {
    color: #86868b;
  }
  .stage.light .sheet {
    color: #f5f5f7;
    cursor: pointer;
  }
  .stage:not(.every, .light) .sheet :global(.lit),
  .stage .sheet :global(.pointed) {
    color: #f5f5f7;
  }
  .stage:not(.close, .every, .light) .sheet :global(.lit) {
    color: #fff;
    text-shadow: 0 0 5.5px #ffffff70;
  }
  .stage.every .sheet :global(.own) {
    color: #f5f5f7;
    cursor: grab;
  }
  .stage.every .sheet :global(.now) {
    color: #fff;
    text-shadow: 0 0 5px #ffffff60;
  }
  .sheet :global(:is(.idea, .doubt)) {
    text-decoration: underline dotted #7a7a80 0.9px;
    text-underline-offset: 1.6px;
  }
  .sheet :global(.idea) {
    text-decoration-color: #beafea;
  }
  .stage.asked .sheet :global(mark) {
    color: #fff;
    font-family: var(--bold);
    text-shadow: 0 0 6.5px #ffffff66;
    animation: light 0.25s both;
  }
  @keyframes light {
    from {
      color: #4a4a4d;
      text-shadow: none;
    }
  }
  .sheet :global(.fresh) {
    animation: fresh 2.6s;
  }
  .stage.every .sheet :global(.fresh) {
    animation-duration: 1.6s;
  }
  @keyframes fresh {
    0%,
    60% {
      color: #fff;
    }
  }
  .free {
    position: absolute;
    background: radial-gradient(circle at 2px 50%, #3a3a3e 0.95px, transparent 1.35px) 0 0 / 6px 12px;
    transition: height 0.25s, opacity 0.3s;
    pointer-events: none;
  }
  .stage:is(.close, .asked, .light) .free {
    opacity: 0.4;
  }
  .end {
    position: absolute;
    height: 2px;
    background: radial-gradient(circle, #6a6a70 0.95px, transparent 1.2px) 0 0 / 6px 2px;
  }
  .under {
    position: absolute;
    cursor: default;
  }
  h2 {
    position: absolute;
    margin: 0;
    color: #86868b;
    font: 400 15px / 20px var(--font-ui);
    letter-spacing: 0;
    text-align: center;
    pointer-events: none;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  path {
    fill: none;
    stroke: #424247;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-dasharray: 0 6;
    transition: stroke 0.2s;
  }
  path.now {
    stroke: #f5f5f7;
  }
  .fly {
    position: absolute;
    padding: 0 4px;
    background: #000;
    color: #f5f5f7;
    font-size: 10px;
    line-height: 12px;
    white-space: nowrap;
    transform: scale(1.25);
    transform-origin: 0 0;
    pointer-events: none;
  }
</style>
