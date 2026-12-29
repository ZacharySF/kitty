/**
 * Which strokes make which sign of a formula that was read. The formula says what stands where: something over a bar, an
 * exponent, two lines for an equals sign. So nothing is recognised here, the strokes are only dealt out so that every sign
 * gets what it needs: along a line by the cheapest way to cut it, in a fraction by its bar, on a sign by their height.
 */
import { bare, LARGE, limited, type Part } from "./formula.ts";
import { heightOf, isLevel, isRoot, markOf } from "./marks.ts";
import type { Stroke } from "./neater.ts";

/** The strokes of one sign; of a fraction, a root and an accent those of the bar, the root and the mark themselves. */
export type Placed = { part: Part; of: Stroke[] };
type Dealt = { cost: number; placed: Placed[] };

/** How many strokes a sign takes: at least, mostly, at most. Whatever is not here takes one, or two. */
const STROKES: Record<string, [number, number, number]> = {
  "=": [1, 2, 2], "+": [1, 2, 2], "-": [1, 1, 1], ".": [1, 1, 1], ",": [1, 1, 1], ":": [2, 2, 2], ";": [2, 2, 2], "!": [2, 2, 2], "?": [1, 2, 2], "(": [1, 1, 1], ")": [1, 1, 1], "[": [1, 1, 3], "]": [1, 1, 3], "|": [1, 1, 1], "/": [1, 1, 1],
  "\\{": [1, 1, 2], "\\}": [1, 1, 2], "\\|": [2, 2, 2], "\\langle": [1, 1, 1], "\\rangle": [1, 1, 1], "\\prime": [1, 1, 1], "\\cdot": [1, 1, 1], "\\dots": [2, 3, 3], "\\pm": [2, 3, 3], "\\mp": [2, 3, 3], "\\times": [2, 2, 2], "\\div": [3, 3, 3],
  "\\ne": [2, 3, 3], "\\le": [1, 2, 2], "\\ge": [1, 2, 2], "\\approx": [2, 2, 2], "\\equiv": [2, 3, 3], "\\sim": [1, 1, 1], "\\simeq": [2, 2, 2], "\\cong": [2, 3, 3], "\\to": [1, 2, 3], "\\gets": [1, 2, 3], "\\mapsto": [2, 3, 4], "\\Rightarrow": [2, 3, 4], "\\Leftrightarrow": [2, 4, 5], "\\leftrightarrow": [1, 3, 3],
  "\\int": [1, 1, 2], "\\oint": [1, 2, 2], "\\sum": [1, 1, 3], "\\prod": [1, 3, 3], "\\infty": [1, 1, 2], "\\in": [1, 2, 2], "\\notin": [2, 3, 3], "\\forall": [1, 2, 3], "\\exists": [1, 2, 4], "\\perp": [1, 2, 2], "\\neg": [1, 1, 2], "\\angle": [1, 1, 2],
  i: [1, 2, 2], j: [1, 2, 2], x: [1, 2, 2], X: [1, 2, 2], t: [1, 2, 2], f: [1, 2, 2], k: [1, 2, 3], K: [1, 2, 3], E: [1, 3, 4], F: [1, 2, 3], A: [1, 2, 3], H: [2, 3, 3], I: [1, 2, 3], J: [1, 1, 2], T: [1, 2, 2], M: [1, 1, 3], N: [1, 1, 3], P: [1, 2, 2], B: [1, 2, 3], D: [1, 2, 2], R: [1, 2, 3], G: [1, 1, 3], Y: [1, 2, 3], Q: [1, 2, 2],
  0: [1, 1, 2], 4: [1, 2, 2], 5: [1, 2, 2], 7: [1, 1, 2], "\\pi": [1, 2, 3], "\\theta": [1, 2, 2], "\\Theta": [1, 2, 2], "\\phi": [1, 2, 2], "\\psi": [1, 2, 2], "\\epsilon": [1, 1, 2], "\\tau": [1, 2, 2], "\\Delta": [1, 1, 3], "\\Lambda": [1, 1, 2], "\\Gamma": [1, 1, 2], "\\Pi": [1, 3, 3], "\\Phi": [2, 2, 3], "\\Psi": [2, 2, 3], "\\Xi": [2, 3, 3], "\\Omega": [1, 1, 3], "\\omega": [1, 1, 1],
};
const FEW: [number, number, number] = [1, 1, 2];
const SMALL = new Set([".", ",", "\\cdot", "\\prime"]), THIN = new Set(["1", "l", "|", "I", "/", "(", ")", "[", "]", "\\{", "\\}", "\\langle", "\\rangle", "i", "\\int", "\\prime", "!", ":"]), TALL = new Set(["(", ")", "[", "]", "|", "\\{", "\\}", "\\int", "\\sum", "\\prod", "\\|"]);

const needs = (tex: string) => STROKES[tex] ?? FEW;
const add = (a: number[], b: number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
function countOf(part: Part): number[] {
  const all = (row: Part[]) => row.reduce((sum, one) => add(sum, countOf(one)), [0, 0, 0]);
  if (part.kind === "sign") return part.tex.startsWith("\\mathbb") ? [1, 2, 4] : needs(bare(part.tex));
  if (part.kind === "script") return [part.base, part.sub, part.sup].map(all).reduce(add);
  if (part.kind === "over") return [part.top, part.bottom].map(all).reduce(add, part.bar ? [1, 1, 1] : [0, 0, 0]);
  if (part.kind === "root") return [part.index, part.body].map(all).reduce(add, [1, 1, 2]);
  if (part.kind === "accent") return add(part.mark === "\\ddot" ? [1, 2, 2] : part.mark === "\\vec" ? [1, 1, 3] : [1, 1, 1], all(part.body));
  return part.rows.flat().map(all).reduce(add, [0, 0, 0]);
}

const none = (parts: Part[]): Dealt => ({ cost: 5 * parts.length, placed: [] });
const both = (...all: Dealt[]): Dealt => ({ cost: all.reduce((sum, one) => sum + one.cost, 0), placed: all.flatMap((one) => one.placed) });
const bySide = (strokes: Stroke[]) => [...strokes].sort((a, b) => a.cx - b.cx), byHeight = (strokes: Stroke[]) => [...strokes].sort((a, b) => a.cy - b.cy);
const without = (all: Stroke[], some: Stroke[]) => all.filter((stroke) => !some.includes(stroke));

class Dealer {
  /** How high this hand writes. */
  readonly tall: number;
  constructor(strokes: Stroke[]) { this.tall = heightOf(strokes) || 1; }

  row(parts: Part[], strokes: Stroke[]): Dealt {
    if (!parts.length) return { cost: 4 * strokes.length, placed: [] };
    if (!strokes.length) return none(parts);
    if (parts.length === 1) return this.one(parts[0], strokes);
    const all = bySide(strokes), n = all.length, limits = parts.map(countOf);
    // How far the strokes so far reach, and where the rest begin: a cut through one of them costs.
    const reach = new Float64Array(n + 1).fill(-Infinity), rest = new Float64Array(n + 1).fill(Infinity);
    for (let i = 0; i < n; i++) reach[i + 1] = Math.max(reach[i], all[i].r);
    for (let i = n - 1; i >= 0; i--) rest[i] = Math.min(rest[i + 1], all[i].l);
    const cut = (at: number) => (at <= 0 || at >= n ? 0 : Math.max(-0.8, Math.min(3, ((reach[at] - rest[at]) / this.tall) * 1.6)));
    let last: (Dealt | null)[] = Array.from({ length: n + 1 }, (_, j) => (j ? null : { cost: 0, placed: [] }));
    parts.forEach((part, i) => {
      const next: (Dealt | null)[] = Array.from({ length: n + 1 }, () => null), most = limits[i][2] + 2;
      for (let from = 0; from <= n; from++) {
        const before = last[from];
        if (!before) continue;
        for (let to = from; to <= Math.min(n, from + most); to++) {
          const own = to === from ? none([part]) : this.one(part, all.slice(from, to)), cost = before.cost + own.cost + (to > from ? cut(to) : 0);
          if (!next[to] || cost < next[to]!.cost) next[to] = { cost, placed: [...before.placed, ...own.placed] };
        }
      }
      last = next;
    });
    // Strokes nobody claimed.
    let best: Dealt = none(parts);
    for (let j = 0; j <= n; j++) if (last[j] && last[j]!.cost + 4 * (n - j) < best.cost + (j ? 0 : 1e6)) best = { ...last[j]!, cost: last[j]!.cost + 4 * (n - j) };
    return best;
  }

  #known = new Map<Part, Map<string, Dealt>>();
  one(part: Part, strokes: Stroke[]): Dealt {
    if (part.kind === "sign") return { cost: this.#sign(bare(part.tex), strokes), placed: [{ part, of: strokes }] };
    let known = this.#known.get(part);
    if (!known) this.#known.set(part, (known = new Map()));
    const key = strokes.map((stroke) => stroke.id).join(" ");
    let found = known.get(key);
    if (!found) {
      const [least, , most] = countOf(part), off = Math.max(0, least - strokes.length, strokes.length - most);
      // Far from what it needs: not looked into.
      found = off > 3 ? { cost: 5 * off, placed: [{ part, of: strokes }] } : this.#made(part, strokes);
      known.set(key, found);
    }
    return found;
  }

  #sign(tex: string, strokes: Stroke[]): number {
    const { tall } = this, [least, mostly, most] = needs(tex), n = strokes.length, box = markOf(strokes.flatMap((stroke) => stroke.line)), size = Math.max(box.w, box.h);
    let cost = n < least ? 2.5 * (least - n) : n > most ? 3 * (n - most) : 0.5 * Math.abs(n - mostly);
    const levels = strokes.filter(isLevel).length, small = size < 0.32 * tall;
    if (tex === "-") cost += levels === 1 && n === 1 ? -0.5 : 3;
    else if (tex === "=") cost += (n === 2 ? Math.max(0, strokes[0].l - strokes[1].r, strokes[1].l - strokes[0].r) ? 3 : 0 : 1.5) + 1.5 * (n - levels) - (levels === 2 ? 0.8 : 0);
    else if (levels === n && !small && !["\\to", "\\gets", "\\dots", "\\sim", "\\equiv"].includes(tex)) cost += 2.5;
    if (SMALL.has(tex)) cost += size > 0.75 * tall ? 3 : size > 0.45 * tall ? 0.8 : -0.4;
    else if (tex !== "-" && tex !== "\\dots" && small) cost += 2.5;
    if (THIN.has(tex)) { if (box.w > 0.75 * box.h && !SMALL.has(tex)) cost += 1.5; } else if (!SMALL.has(tex) && box.h > 2.6 * box.w && n === 1) cost += 1;
    if (TALL.has(tex) && box.h < 0.8 * tall) cost += 1.5;
    // One sign's strokes touch or nearly do.
    const sorted = [...strokes].sort((a, b) => a.l - b.l);
    let end = sorted[0].r;
    for (const stroke of sorted.slice(1)) { cost += Math.max(0, stroke.l - end) / tall * (tex === "\\dots" ? 0.3 : 3); end = Math.max(end, stroke.r); }
    return cost + Math.max(0, box.w / tall - (tex.length > 1 ? 2.6 : 1.8)) * 1.5;
  }

  #made(part: Exclude<Part, { kind: "sign" }>, strokes: Stroke[]): Dealt {
    const { tall } = this;
    const own = (of: Stroke[], cost = 0): Dealt => ({ cost: of.length ? cost : 5, placed: of.length ? [{ part, of }] : [] });
    if (part.kind === "over") {
      if (!part.bar) return this.#split(byHeight(strokes), (top, bottom) => both(this.row(part.top, top), this.row(part.bottom, bottom)));
      const bars = strokes.filter(isLevel).sort((a, b) => b.w - a.w).slice(0, 3), all = bars.length ? bars : [...strokes].sort((a, b) => b.w - a.w).slice(0, 1);
      return least(all.map((bar) => { const others = without(strokes, [bar]); return both(this.row(part.top, others.filter((one) => one.cy < bar.cy)), own([bar], bars.length ? 0 : 2), this.row(part.bottom, others.filter((one) => one.cy >= bar.cy))); }));
    }
    if (part.kind === "root") {
      const roots = strokes.filter((stroke) => isRoot(stroke, tall)), root = (roots.length ? roots : strokes).reduce((a, b) => (b.w > a.w ? b : a)), others = without(strokes, [root]);
      if (!part.index.length) return both(own([root], roots.length ? 0 : 1.5), this.row(part.body, others));
      const index = others.filter((one) => one.cx < root.l + 0.3 * root.w && one.cy < root.cy);
      return both(own([root]), this.row(part.index, index), this.row(part.body, without(others, index)));
    }
    if (part.kind === "accent") {
      const under = part.mark === "\\underline" || part.mark === "\\underbrace", high = byHeight(strokes), n = part.mark === "\\ddot" ? 2 : 1;
      const wide = part.mark === "\\bar" || under ? high.filter(isLevel) : [], mark = wide.length ? [under ? wide[wide.length - 1] : wide[0]] : under ? high.slice(-n) : high.slice(0, n);
      return both(own(mark), this.row(part.body, without(strokes, mark)));
    }
    if (part.kind === "rows") {
      const rows = part.rows, high = byHeight(strokes), gaps = high.slice(1).map((one, i) => ({ at: i + 1, gap: one.cy - high[i].cy })).sort((a, b) => b.gap - a.gap).slice(0, rows.length - 1).map(({ at }) => at).sort((a, b) => a - b);
      return both(...rows.map((cells, y) => this.row(cells.flat(), high.slice(gaps[y - 1] ?? 0, y < rows.length - 1 ? (gaps[y] ?? high.length) : high.length))));
    }
    // A sign and what hangs on it.
    const base = part.base[0], big = part.base.length === 1 && base?.kind === "sign" && LARGE.has(base.tex), all = bySide(strokes);
    const hangs = (of: Stroke[]): Dealt => {
      const others = without(strokes, of), room = of.length ? markOf(of.flatMap((stroke) => stroke.line)) : null, middle = room ? room.cy : 0, off = (rows: Stroke[], up: boolean) => (room ? rows.reduce((sum, one) => sum + Math.max(0, up ? one.cy - middle + 0.1 * room.h : middle - 0.1 * room.h - one.cy) / tall, 0) * 2.5 : 0);
      const [held, high] = [this.row(part.base, of), byHeight(others)];
      if (!part.sub.length) return { ...both(held, this.row(part.sup, others)), cost: held.cost + this.row(part.sup, others).cost + off(others, true) };
      if (!part.sup.length) return { ...both(held, this.row(part.sub, others)), cost: held.cost + this.row(part.sub, others).cost + off(others, false) };
      return this.#split(high, (up, down) => { const dealt = both(held, this.row(part.sub, down), this.row(part.sup, up)); return { ...dealt, cost: dealt.cost + off(up, true) + off(down, false) }; });
    };
    // What stands under a word as `lim` is what its line of letters leaves.
    if (limited(part.base) && !part.sup.length) return this.#split(byHeight(strokes), (of, under) => both(this.row(part.base, of), this.row(part.sub, under)));
    if (big) return least([...strokes].sort((a, b) => b.h * b.w - a.h * a.w).slice(0, 3).map((stroke) => hangs([stroke])));
    const [low, , top] = part.base.map(countOf).reduce(add, [0, 0, 0]), ways: Dealt[] = [];
    for (let k = Math.max(1, low - 1); k <= Math.min(all.length, top + 1); k++) {
      const of = all.slice(0, k), after = all.slice(k), end = Math.max(...of.map((one) => one.r)), begins = Math.min(...after.map((one) => one.l));
      const dealt = hangs(of);
      ways.push({ ...dealt, cost: dealt.cost + (after.length ? Math.max(0, Math.min(2.5, ((end - begins) / tall) * 1.2)) : 0) });
    }
    return ways.length ? least(ways) : none([part]);
  }
  /** The cheapest way to part strokes that stand one over the other. */
  #split(high: Stroke[], deal: (top: Stroke[], bottom: Stroke[]) => Dealt): Dealt {
    return least(Array.from({ length: high.length + 1 }, (_, k) => { const dealt = deal(high.slice(0, k), high.slice(k)); return k && k < high.length ? { ...dealt, cost: dealt.cost - Math.min(1, (high[k].cy - high[k - 1].cy) / this.tall) } : dealt; }));
  }
}
const least = (all: Dealt[]) => all.reduce((a, b) => (b.cost < a.cost ? b : a));

/** The strokes of each sign of a formula, in the order it is read; a stroke that fits nowhere is with none. */
export function placesOf(parts: Part[], strokes: Stroke[]): Placed[] {
  return new Dealer(strokes).row(parts, strokes).placed;
}
/** The strokes of what stands at `at` to `to` of the formula. */
export const strokesAt = (placed: Placed[], at: number, to: number): Stroke[] => placed.filter(({ part }) => part.at >= at && part.to <= to).flatMap(({ of }) => of);
