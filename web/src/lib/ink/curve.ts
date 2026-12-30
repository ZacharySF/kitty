/**
 * A formula that was read, as a function of one variable: worked out here, sign by sign, never run as code. Every number in it
 * can be pulled to another one. What is no function of one variable (an equation, a definite integral, two unknowns, a sign it
 * does not know) is null, and no curve is drawn for it.
 */
import { bare, type Part } from "./formula.ts";
import type { XY } from "./shapes.ts";

/** A number in the formula: what it is, how many places it has, and where it stands (as `Part.at` and `Part.to`). */
export type Numeral = { value: number; places: number; at: number; to: number };
export type Fn = (x: number) => number;
export type Curve = {
  variable: string;
  numbers: Numeral[];
  /** The function with these numbers in the places of its own. */
  of(values: readonly number[]): Fn;
  /** The function whose series this begins, if it is one. */
  stands: Fn | null;
};

type Env = { x: number; n: readonly number[]; own: Record<string, number> };
/** A piece of the formula. `poly`: its coefficients, lowest first, where it is a polynomial in `v`. */
type Node = { names: ReadonlySet<string>; at(env: Env): number; poly(env: Env, v: string): number[] | null };
class No extends Error {}
const no = (): never => { throw new No(); };

const NONE: ReadonlySet<string> = new Set();
const union = (...all: Node[]): ReadonlySet<string> => new Set(all.flatMap(({ names }) => [...names]));
const fixed = (node: Node, env: Env, v: string) => (node.names.has(v) ? null : [node.at(env)]);
const plus = (a: number[], b: number[], k = 1) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + k * (b[i] ?? 0));
const times = (a: number[], b: number[]) => { const out = new Array<number>(a.length + b.length - 1).fill(0); a.forEach((p, i) => b.forEach((q, j) => { out[i + j] += p * q; })); return out; };
/** A polynomial higher than this is not looked at as one. */
const HIGHEST = 24;

const constant = (value: number): Node => ({ names: NONE, at: () => value, poly: () => [value] });
const sum = (a: Node, b: Node, k: 1 | -1): Node => ({ names: union(a, b), at: (env) => a.at(env) + k * b.at(env), poly: (env, v) => { const [p, q] = [a.poly(env, v), b.poly(env, v)]; return p && q && plus(p, q, k); } });
const product = (a: Node, b: Node): Node => ({ names: union(a, b), at: (env) => a.at(env) * b.at(env), poly: (env, v) => { const [p, q] = [a.poly(env, v), b.poly(env, v)]; return p && q && p.length + q.length < HIGHEST + 2 ? times(p, q) : null; } });
const quotient = (a: Node, b: Node): Node => ({ names: union(a, b), at: (env) => a.at(env) / b.at(env), poly: (env, v) => { const [p, q] = [a.poly(env, v), fixed(b, env, v)]; return p && q && p.map((c) => c / q[0]); } });
const power = (a: Node, b: Node): Node => ({ names: union(a, b), at: (env) => Math.pow(a.at(env), b.at(env)), poly: (env, v) => {
  const [p, q] = [a.poly(env, v), fixed(b, env, v)];
  if (!p || !q || !Number.isInteger(q[0]) || q[0] < 0 || q[0] * (p.length - 1) > HIGHEST) return fixed(power(a, b), env, v);
  let out = [1];
  for (let i = 0; i < q[0]; i++) out = times(out, p);
  return out;
} });
const applied = (f: Fn, a: Node): Node => ({ names: a.names, at: (env) => f(a.at(env)), poly: (env, v) => fixed(applied(f, a), env, v) });

/** n!, and what goes smoothly through it between the whole numbers. */
function factorial(n: number): number {
  if (Number.isInteger(n)) { if (n < 0 || n > 170) return NaN; let out = 1; for (let i = 2; i <= n; i++) out *= i; return out; }
  if (n < -0.5) return Math.PI / (Math.sin(-Math.PI * n) * factorial(-n - 1));
  const g = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7], t = n + 7.5;
  return Math.sqrt(2 * Math.PI) * t ** (n + 0.5) * Math.exp(-t) * g.slice(1).reduce((all, c, i) => all + c / (n + i + 1), g[0]);
}
const FUNCTIONS: Record<string, Fn> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, cot: (x) => 1 / Math.tan(x), sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, lg: Math.log10, exp: Math.exp,
};
const INVERSE: Record<string, Fn> = { sin: Math.asin, cos: Math.acos, tan: Math.atan, sinh: Math.asinh, cosh: Math.acosh, tanh: Math.atanh };
/** The longest name first: `sinh` is no `sin`. */
const CALLED = Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length);
const CLOSES: Record<string, string> = { "(": ")", "[": "]", "\\{": "\\}" };
const LETTER = /^(?:[A-Za-z]|\\(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|kappa|lambda|mu|nu|xi|rho|sigma|tau|phi|chi|psi|omega|Omega|Phi|Psi|Theta|Lambda|Gamma))$/;
type Called = { name: string; long: number; hangs: (Part & { kind: "script" }) | null };
/** The most terms of a sum without an end. */
const TERMS = 80;

const texOf = (part?: Part) => (part?.kind === "sign" ? bare(part.tex) : "");
const signs = (parts: readonly Part[]) => parts.map(texOf).join("");
/** A script on one digit or letter counts as that one; `10²` has its square on the 0. */
const baseOf = (part?: Part) => (part?.kind === "script" && part.base.length === 1 ? texOf(part.base[0]) : texOf(part));

class Row {
  #at = 0;
  readonly #parts: readonly Part[];
  readonly #numbers: Numeral[];
  /** Letters that stand for a number of their own here, as the k of a sum. */
  readonly #own: ReadonlySet<string>;
  constructor(parts: readonly Part[], numbers: Numeral[], own: ReadonlySet<string> = NONE) { this.#parts = parts; this.#numbers = numbers; this.#own = own; }
  #next = () => this.#parts[this.#at];
  #sign = () => texOf(this.#next());
  #of = (parts: readonly Part[], own = this.#own) => new Row(parts, this.#numbers, own).whole();
  whole(): Node {
    const all = this.#sum();
    return this.#at < this.#parts.length ? no() : all;
  }
  #sum(end = ""): Node {
    let all: Node | null = null;
    for (let k: 1 | -1 = 1; ; ) {
      const sign = this.#sign();
      if (sign === "+" || sign === "-") { this.#at++; k = sign === "-" ? -1 : k; if (!all || this.#sign() !== "\\dots") { if (["+", "-"].includes(this.#sign())) no(); } }
      else if (all) break;
      // A series that goes on: what is written of it is drawn.
      if (all && this.#sign() === "\\dots") { this.#at++; if (this.#at < this.#parts.length) no(); break; }
      const term = this.#product(end);
      all = all ? sum(all, term, k) : k < 0 ? product(constant(-1), term) : term;
      k = 1;
      if (!["+", "-"].includes(this.#sign())) break;
    }
    return all ?? no();
  }
  /** Something may hang on the bracket that closes: `(x+1)²`. */
  #ends(end: string) { const sign = baseOf(this.#next()); return this.#at >= this.#parts.length || ["+", "-", ")", "]", "\\}"].includes(sign) || (!!end && sign === end); }
  #product(end: string): Node {
    let all = this.#factor(end);
    while (!this.#ends(end)) {
      const sign = this.#sign();
      if (sign === "\\cdot" || sign === "\\times" || sign === "*") { this.#at++; all = product(all, this.#factor(end)); }
      else if (sign === "/" || sign === "\\div" || sign === ":") { this.#at++; all = quotient(all, this.#factor(end)); }
      else all = product(all, this.#factor(end));
    }
    return all;
  }
  /** What a function's name takes without brackets: `sin 2x`, up to the next sign or name. */
  #argument(end: string): Node {
    if (CLOSES[this.#sign()]) return this.#factor(end);
    let all = this.#factor(end);
    while (!this.#ends(end) && !["\\cdot", "\\times", "*", "/", "\\div", ":"].includes(this.#sign()) && !this.#name()) all = product(all, this.#factor(end));
    return all;
  }
  /** The function named here, and how many parts its name takes; `hangs`: what stands on its last letter, or on all of it. */
  #name(): Called | null {
    const first = this.#next();
    if (first?.kind === "script" && first.base.length > 1) { const name = signs(first.base); return FUNCTIONS[name] ? { name, long: 1, hangs: first } : null; }
    let said = "";
    const ends: ((Part & { kind: "script" }) | null)[] = [];
    for (let i = this.#at; i < this.#parts.length && said.length < 6; i++) {
      const part = this.#parts[i], letter = baseOf(part);
      if (!/^[a-z]$/.test(letter)) break;
      said += letter;
      ends.push(part.kind === "script" ? part : null);
      if (part.kind === "script") break;
    }
    const name = CALLED.find((one) => said.startsWith(one));
    return name && ends.slice(0, name.length - 1).every((one) => !one) ? { name, long: name.length, hangs: ends[name.length - 1] } : null;
  }
  #called({ name, long, hangs }: Called, end: string): Node {
    this.#at += long;
    const minus = !!hangs && signs(hangs.sup) === "-1", argue = () => this.#argument(end);
    if (hangs?.sub.length) {
      if (name !== "log" || hangs.sup.length) no();
      const base = this.#of(hangs.sub), of = argue();
      return quotient(applied(Math.log, of), applied(Math.log, base));
    }
    if (minus) return applied(INVERSE[name] ?? no(), argue());
    const raised = hangs?.sup.length ? this.#of(hangs.sup) : null, own = applied(FUNCTIONS[name], argue());
    return raised ? power(own, raised) : own;
  }
  #factor(end: string): Node {
    let all = this.#atom(end);
    while (this.#sign() === "!") { this.#at++; all = applied(factorial, all); }
    return all;
  }
  #atom(end: string): Node {
    if (this.#ends(end)) no();
    const called = this.#name();
    if (called) return this.#called(called, end);
    const part = this.#next(), sign = baseOf(part);
    if (/^\d$/.test(sign) || sign === ".") return this.#number();
    if (part.kind === "script") {
      const base = part.base.length === 1 ? part.base[0] : null;
      if (texOf(base ?? undefined) === "\\sum") return this.#series(part);
      if (CLOSES[Object.keys(CLOSES).find((open) => CLOSES[open] === sign) ?? ""] || sign === "|") no();
      this.#at++;
      let of: Node;
      if (LETTER.test(sign)) of = this.#letter(sign, part.sub);
      else if (part.sub.length) of = no();
      else of = this.#of(part.base);
      return part.sup.length ? power(of, this.#raise(part.sup)) : of;
    }
    this.#at++;
    if (part.kind === "over") return part.bar ? quotient(this.#of(part.top), this.#of(part.bottom)) : no();
    if (part.kind === "root") {
      const body = this.#of(part.body);
      if (!part.index.length) return applied(Math.sqrt, body);
      const index = this.#of(part.index);
      // An odd root goes on below zero.
      return { names: union(body, index), at: (env) => { const [a, n] = [body.at(env), index.at(env)]; return a < 0 && Math.abs(n % 2) === 1 ? -Math.pow(-a, 1 / n) : Math.pow(a, 1 / n); }, poly: (env, v) => (body.names.has(v) || index.names.has(v) ? null : [Math.pow(body.at(env), 1 / index.at(env))]) };
    }
    if (part.kind !== "sign") return no();
    if (CLOSES[sign] || sign === "|") {
      const close = CLOSES[sign] ?? "|", inside = this.#sum(close), last = this.#next();
      if (baseOf(last) !== close) return no();
      this.#at++;
      const held = sign === "|" ? applied(Math.abs, inside) : inside;
      if (last.kind !== "script") return held;
      return last.sub.length ? no() : power(held, this.#raise(last.sup));
    }
    return LETTER.test(sign) ? this.#letter(sign, []) : sign === "\\pi" ? constant(Math.PI) : no();
  }
  #raise(sup: readonly Part[]): Node { return signs(sup).includes("\\prime") ? no() : this.#of(sup); }
  #letter(letter: string, sub: readonly Part[]): Node {
    if (letter === "\\pi" && !sub.length) return constant(Math.PI);
    if (letter === "e" && !sub.length) return constant(Math.E);
    if (sub.some((part) => part.kind !== "sign")) no();
    const name = sub.length ? `${letter}_${signs(sub)}` : letter;
    if (this.#own.has(name)) return { names: NONE, at: (env) => env.own[name], poly: (env) => [env.own[name]] };
    return { names: new Set([name]), at: (env) => env.x, poly: (env, v) => (v === name ? [0, 1] : [env.x]) };
  }
  #number(): Node {
    const from = this.#next().at;
    let text = "", to = from, last: Part = this.#next();
    for (; this.#at < this.#parts.length; ) {
      last = this.#next();
      const sign = baseOf(last);
      if (!(/^\d$/.test(sign) || (sign === "." && !text.includes(".")))) break;
      text += sign;
      to = last.kind === "script" ? last.base[0].to : last.to;
      this.#at++;
      if (last.kind === "script") break;
      last = this.#next();
    }
    // A full stop behind the formula is none of it.
    if (!/\d/.test(text) || text.endsWith(".")) no();
    const i = this.#numbers.push({ value: Number(text), places: text.includes(".") ? text.length - text.indexOf(".") - 1 : 0, at: from, to }) - 1;
    const own: Node = { names: NONE, at: (env) => env.n[i], poly: (env) => [env.n[i]] }, before = this.#parts[this.#at - 1];
    return before.kind !== "script" ? own : before.sub.length ? no() : power(own, this.#raise(before.sup));
  }
  #series({ sub, sup }: Part & { kind: "script" }): Node {
    this.#at++;
    const name = texOf(sub[0]);
    if (!LETTER.test(name) || texOf(sub[1]) !== "=" || !sup.length) no();
    const from = this.#of(sub.slice(2)), endless = signs(sup) === "\\infty", to = endless ? constant(TERMS) : this.#of(sup), own = new Set([...this.#own, name]);
    const begins = this.#at;
    while (!["+", "-", ")", "]", "\\}"].includes(this.#sign()) && this.#at < this.#parts.length) this.#at++;
    const term = this.#of(this.#parts.slice(begins, this.#at), own);
    const each = <T>(env: Env, start: T, add: (all: T, env: Env) => T | null): T | null => {
      const [a, b] = [Math.round(from.at(env)), Math.round(to.at(env))];
      if (!(b - a <= 2000)) return null;
      let all: T | null = start;
      for (let k = a; k <= b && all !== null; k++) all = add(all, { ...env, own: { ...env.own, [name]: k } });
      return all;
    };
    return { names: union(from, to, term),
      at: (env) => {
        let last = 0;
        const all = each(env, 0, (sum, own) => { last = term.at(own); return Number.isFinite(last) || !endless ? sum + last : sum; }) ?? NaN;
        // Without an end it has a sum only where its terms run out.
        return endless && Math.abs(last) > 1e-3 * Math.max(1, Math.abs(all)) ? NaN : all;
      },
      poly: (env, v) => (endless ? null : each<number[]>(env, [0], (all, own) => { const p = term.poly(own, v); return p && plus(all, p); })) };
  }
}

/** `y`, `f(x)`, `y_1`, `T_2(x)`, `dy/dx`: what a formula calls the function it gives. `variable`: what it says it is of. */
function calledIn(side: readonly Part[]): { name: string; variable?: string } | null {
  const [first, ...rest] = side;
  if (!first) return null;
  if (side.length === 1 && first.kind === "over" && first.bar) {
    const [top, bottom] = [signs(first.top), signs(first.bottom)];
    return /^d./.test(top) && /^d./.test(bottom) ? { name: top.slice(1), variable: bottom.slice(1) } : null;
  }
  const letter = baseOf(first);
  if (!LETTER.test(letter) || (first.kind === "script" && signs(first.sup).replaceAll("\\prime", ""))) return null;
  if (!rest.length) return { name: letter };
  const inside = rest.slice(1, -1);
  return texOf(rest[0]) === "(" && texOf(rest[rest.length - 1]) === ")" && inside.length === 1 && LETTER.test(texOf(inside[0])) ? { name: letter, variable: texOf(inside[0]) } : null;
}

/** The function a formula gives, or null. */
export function functionIn(parts: readonly Part[]): Curve | null {
  const sides: Part[][] = [[]];
  let last = "";
  for (const part of parts) {
    const sign = texOf(part);
    if (sign === "=" || sign === "\\equiv") { if (last === ":") sides[sides.length - 1].pop(); sides.push([]); } else sides[sides.length - 1].push(part);
    last = sign;
  }
  // A full stop or a comma at the end belongs to the sentence.
  const tail = sides[sides.length - 1];
  if ([".", ",", ";"].includes(texOf(tail[tail.length - 1]))) tail.pop();
  if (sides.some((side) => !side.length)) return null;
  const names = sides.map(calledIn), called = sides.length > 1 ? names[0] : null;
  if (sides.length > 1 && !called) return null;
  try {
    let found: { variable: string; numbers: Numeral[]; body: Node } | null = null;
    for (const side of called ? sides.slice(1) : sides) {
      const numbers: Numeral[] = [], body = new Row(side, numbers).whole(), free = [...body.names];
      if (free.length !== 1 || (called && (free[0] === called.name || (called.variable && called.variable !== free[0]))) || (found && found.variable !== free[0])) return null;
      found = { variable: free[0], numbers, body };
    }
    if (!found) return null;
    const { variable, numbers, body } = found, only = (called ? sides[sides.length - 1] : sides[0]).length === 1 && !numbers.length && body.poly({ x: 0, n: [], own: {} }, variable)?.length === 2;
    // A letter alone is a letter; `y = x` is a line.
    if (only && !(called && /^[xt]$/.test(variable))) return null;
    const of = (n: readonly number[]): Fn => (x) => body.at({ x, n, own: {} });
    const own = numbers.map(({ value }) => value), terms = body.poly({ x: 0, n: own, own: {} }, variable);
    return { variable, numbers, of, stands: terms && standsFor(terms) };
  } catch (cause) {
    if (cause instanceof No) return null;
    throw cause;
  }
}

/** Functions by their series: coefficient `n`, and how many terms it takes to know it by. */
const SERIES: { f: Fn; term: (n: number) => number; least: number }[] = [
  { f: Math.exp, term: (n) => 1 / factorial(n), least: 3 },
  { f: Math.sin, term: (n) => (n % 2 ? (-1) ** ((n - 1) / 2) / factorial(n) : 0), least: 2 },
  { f: Math.cos, term: (n) => (n % 2 ? 0 : (-1) ** (n / 2) / factorial(n)), least: 2 },
  { f: Math.atan, term: (n) => (n % 2 ? (-1) ** ((n - 1) / 2) / n : 0), least: 2 },
  { f: Math.sinh, term: (n) => (n % 2 ? 1 / factorial(n) : 0), least: 2 },
  { f: Math.cosh, term: (n) => (n % 2 ? 0 : 1 / factorial(n)), least: 3 },
  { f: (x) => Math.log(1 + x), term: (n) => (n ? (-1) ** (n + 1) / n : 0), least: 3 },
  { f: (x) => 1 / (1 - x), term: () => 1, least: 3 },
  { f: (x) => 1 / (1 + x * x), term: (n) => (n % 2 ? 0 : (-1) ** (n / 2)), least: 3 },
  { f: (x) => Math.sqrt(1 + x), term: (n) => { let c = 1; for (let i = 0; i < n; i++) c *= (0.5 - i) / (i + 1); return c; }, least: 3 },
];
/** The function a polynomial is the beginning of, also with its x stretched, turned about or squared. */
export function standsFor(terms: readonly number[]): Fn | null {
  const has = terms.flatMap((c, n) => (Math.abs(c) > 1e-12 ? [n] : []));
  if (has.length < 2) return null;
  for (const m of has.every((n) => n % 2 === 0) ? [1, 2] : [1]) for (const { f, term, least } of SERIES) {
    if (has.length < least) continue;
    for (const k of [1, -1, 2, -2, 3, -3, 0.5, -0.5]) {
      const last = has[has.length - 1] / m;
      let same = true;
      for (let n = 0; n <= last && same; n++) same = Math.abs((terms[n * m] ?? 0) - term(n) * k ** n) < 1e-9;
      if (same) return (x) => f(k * x ** m);
    }
  }
  return null;
}

/** What of the plane is shown. */
export type Window = { x0: number; x1: number; y0: number; y1: number };
const real = Number.isFinite;
/** Halves the way from `a` to `b` as often as it takes; `keep` says whether what it looks for lies in the first half. */
function halved(a: number, b: number, keep: (middle: number) => boolean, times = 40): [number, number] {
  for (let i = 0; i < times; i++) { const middle = (a + b) / 2; if (keep(middle)) b = middle; else a = middle; }
  return [a, b];
}
/** Whether the function jumps between two places, rather than going there steeply; and where. */
function jump(f: Fn, a: number, b: number): [number, number] | null {
  const far = Math.abs(f(b) - f(a));
  // Always the half in which it goes further: a steep way gets shorter with it, a jump does not.
  for (let i = 0; i < 40; i++) {
    const middle = (a + b) / 2, y = f(middle);
    if (!real(y)) return [halved(a, middle, (x) => !real(f(x)))[0], halved(middle, b, (x) => real(f(x)))[1]];
    if (Math.abs(y - f(a)) > Math.abs(f(b) - y)) b = middle; else a = middle;
  }
  return Math.abs(f(b) - f(a)) > far / 2 ? [a, b] : null;
}
/** The least half width there is, as drawn in the lab, and how far out is looked for something to show. */
const HALF = 2.4, FAR = 2000;
/** The window that shows what there is to see: where it crosses the axis, turns, begins, ends or jumps; of many of these the first. */
export function windowOf(f: Fn): Window {
  const N = 2400, at = (i: number) => Math.sinh(((i - N / 2) / (N / 2)) * Math.asinh(FAR * 2)) / 2, seen: number[] = [];
  let [x1, y1, was] = [at(0), f(at(0)), 0], begins = real(y1) ? -Infinity : Infinity;
  for (let i = 1; i <= N; i++) {
    const x = at(i), y = f(x);
    if (real(y) !== real(y1)) { const [, edge] = halved(x1, x, (m) => real(f(m)) === real(y)); seen.push(edge); if (begins === Infinity) begins = edge; was = 0; }
    else if (real(y)) {
      const by = Math.abs(y - y1) > 1e-9 * Math.max(1, Math.abs(y)) ? Math.sign(y - y1) : 0;
      if (y1 && Math.sign(y) !== Math.sign(y1)) seen.push((x + x1) / 2);
      else if (by && was && by !== was) seen.push(x1);
      if (by) was = by;
    }
    [x1, y1] = [x, y];
  }
  const places = seen.map(Math.abs).sort((a, b) => a - b), few = places.length <= 8, far = places.length ? (few ? places[places.length - 1] * 1.35 : places[8] * 1.15) : 0;
  const half = Math.max(HALF, far), left = real(begins) ? begins - 0.12 * (half - Math.min(0, begins)) : -half, right = Math.max(half, real(begins) ? begins + HALF : 0);
  return { x0: Math.max(left, -half - (real(begins) ? 0.12 * half : 0)), x1: right, ...heights(f, Math.max(left, -half), right) };
}
/** From where to where it goes, without what shoots out of it; with the x axis if that is near. */
function heights(f: Fn, from: number, to: number): { y0: number; y1: number } {
  const all = Array.from({ length: 401 }, (_, i) => f(from + ((to - from) * i) / 400)).filter(real).sort((a, b) => a - b);
  if (!all.length) return { y0: -1, y1: 1 };
  const at = (part: number) => all[Math.round((all.length - 1) * part)], span = at(0.93) - at(0.07) || Math.abs(at(0.5)) || 1;
  const whole = (edge: number, inner: number) => (Math.abs(edge - inner) < 0.2 * span ? edge : inner);
  let [low, high] = [whole(all[0], at(0.07)), whole(all[all.length - 1], at(0.93))];
  if (low > 0 && low < 1.5 * (high - low || 1)) low = 0;
  if (high < 0 && -high < 1.5 * (high - low || 1)) high = 0;
  const room = high - low || 1;
  return { y0: low - 0.1 * room, y1: high + (high === 0 ? 0.1 : 0.05) * room };
}
/** A step for the ticks of an axis that is `span` long: 1, 2 or 5 of its kind, about six of them. */
export function stepOf(span: number): number {
  const raw = span / 6, unit = 10 ** Math.floor(Math.log10(raw)), by = raw / unit;
  return unit * (by <= 1 + 1e-9 ? 1 : by <= 2 ? 2 : by <= 5 ? 5 : 10);
}

/** The curve in a picture `wide` by `high`: one line for each piece of it, broken where the function has no value or jumps. */
export function linesOf(f: Fn, { x0, x1, y0, y1 }: Window, wide: number, high: number): XY[][] {
  const sx = (x: number) => ((x - x0) / (x1 - x0)) * wide, sy = (y: number) => Math.max(-4 * high, Math.min(5 * high, high - ((y - y0) / (y1 - y0)) * high)), out: XY[][] = [];
  const steps = Math.max(2, Math.round(wide)), at = (i: number) => x0 + ((x1 - x0) * i) / steps;
  let line: XY[] = [], [px, py] = [x0, f(x0)];
  const put = (x: number, y: number) => line.push([sx(x), sy(y)]), end = () => { if (line.length > 1) out.push(line); line = []; };
  if (real(py)) put(px, py);
  for (let i = 1; i <= steps; i++) {
    const x = at(i), y = f(x);
    if (real(y) && real(py)) {
      const broken = Math.abs(sy(y) - sy(py)) > 0.25 * high ? jump(f, px, x) : null;
      if (broken) { const [a, b] = broken; if (real(f(a))) put(a, f(a)); end(); if (real(f(b))) put(b, f(b)); }
      put(x, y);
    } else if (real(y)) { const [, edge] = halved(px, x, (m) => real(f(m))); put(edge, f(edge)); put(x, y); }
    else if (real(py)) { const [edge] = halved(px, x, (m) => !real(f(m))); put(edge, f(edge)); end(); }
    [px, py] = [x, y];
  }
  end();
  return out;
}
