/**
 * A formula as it was read, taken apart into its signs, and two readings of one formula set against each other: what they
 * differ in is what the hand left open. Two ways to write the same print (`\leq` and `\le`, a space, a brace) are no difference.
 */

/** One part of a line of signs. `tex` of a sign is what it is written with; every part knows its place in the formula. */
export type Part = { at: number; to: number } & (
  | { kind: "sign"; tex: string }
  /** `x` with what hangs on it. */
  | { kind: "script"; base: Part[]; sub: Part[]; sup: Part[] }
  | { kind: "over"; bar: boolean; top: Part[]; bottom: Part[] }
  | { kind: "root"; index: Part[]; body: Part[] }
  /** A dot, a hat or a line over or under something. */
  | { kind: "accent"; mark: string; body: Part[] }
  | { kind: "rows"; rows: Part[][][] }
);
export type Formula = { tex: string; parts: Part[] };

const SAME: Record<string, string> = {
  "\\leq": "\\le", "\\geq": "\\ge", "\\leqslant": "\\le", "\\geqslant": "\\ge", "\\neq": "\\ne", "\\rightarrow": "\\to", "\\longrightarrow": "\\to", "\\leftarrow": "\\gets",
  "\\Longrightarrow": "\\Rightarrow", "\\implies": "\\Rightarrow", "\\Longleftrightarrow": "\\Leftrightarrow", "\\iff": "\\Leftrightarrow", "\\longleftrightarrow": "\\leftrightarrow",
  "\\varepsilon": "\\epsilon", "\\varphi": "\\phi", "\\vartheta": "\\theta", "\\ldots": "\\dots", "\\cdots": "\\dots", "\\dotsc": "\\dots", "\\dotsb": "\\dots", "\\lnot": "\\neg", "\\land": "\\wedge", "\\lor": "\\vee",
  "\\vert": "|", "\\lvert": "|", "\\rvert": "|", "\\mid": "|", "\\Vert": "\\|", "\\lVert": "\\|", "\\rVert": "\\|", "\\parallel": "\\|", "\\lbrace": "\\{", "\\rbrace": "\\}", "\\lbrack": "[", "\\rbrack": "]",
  "\\colon": ":", "\\ast": "*", "\\star": "*", "\\bullet": "\\cdot", "\\centerdot": "\\cdot", "\\triangle": "\\Delta", "\\intop": "\\int", "\\owns": "\\ni", "\\setminus": "\\backslash", "\\smallsetminus": "\\backslash",
  "\\colonequals": ":=", "\\coloneqq": ":=", "−": "-", "–": "-", "·": "\\cdot", "×": "\\times", "∞": "\\infty", "≤": "\\le", "≥": "\\ge", "→": "\\to",
};
/** What says how something is set, not what it is. */
const SPACING = new Set(["\\,", "\\;", "\\:", "\\!", "\\ ", "\\>", "~", "\\quad", "\\qquad", "\\displaystyle", "\\textstyle", "\\scriptstyle", "\\limits", "\\nolimits", "\\left", "\\right", "\\middle",
  "\\big", "\\Big", "\\bigg", "\\Bigg", "\\bigl", "\\bigr", "\\Bigl", "\\Bigr", "\\biggl", "\\biggr", "\\Biggl", "\\Biggr", "\\bigm", "\\strut", "\\thinspace", "\\allowbreak", "\\nonumber"]);
/** Letters set another way are the same letters to a hand; those of `LOOKS` print other shapes and stay. */
const FACES = new Set(["\\mathrm", "\\mathit", "\\mathbf", "\\boldsymbol", "\\bm", "\\mathsf", "\\mathtt", "\\mathnormal", "\\text", "\\textrm", "\\textit", "\\textbf", "\\operatorname", "\\mathop", "\\mathrel", "\\mathbin", "\\mathord", "\\mbox"]);
const LOOKS = new Set(["\\mathbb", "\\mathcal", "\\mathscr", "\\mathfrak"]);
const NAMES = new Set(["\\sin", "\\cos", "\\tan", "\\cot", "\\sec", "\\csc", "\\sinh", "\\cosh", "\\tanh", "\\arcsin", "\\arccos", "\\arctan", "\\log", "\\ln", "\\lg", "\\exp", "\\lim", "\\max", "\\min", "\\sup", "\\inf", "\\det", "\\dim", "\\ker", "\\gcd", "\\deg", "\\arg", "\\Pr"]);
const ACCENTS = new Set(["\\dot", "\\ddot", "\\hat", "\\widehat", "\\bar", "\\overline", "\\underline", "\\vec", "\\overrightarrow", "\\tilde", "\\widetilde", "\\check", "\\breve", "\\acute", "\\grave", "\\mathring", "\\overbrace", "\\underbrace"]);
const SAME_ACCENT: Record<string, string> = { "\\widehat": "\\hat", "\\overline": "\\bar", "\\overrightarrow": "\\vec", "\\widetilde": "\\tilde" };
const FRACTIONS = new Set(["\\frac", "\\dfrac", "\\tfrac", "\\cfrac"]), CHOICES = new Set(["\\binom", "\\dbinom", "\\tbinom"]);
/** The letters of a word among the signs, as of `sin`, stand upright. */
const upright = (letters: string) => [...letters].map((letter) => sign(`\\mathrm{${letter}}`));
/** A letter without the face it is set in: an R with a double back is still an R. */
export const bare = (tex: string) => tex.replace(/\\math(?:rm|bb|cal|scr|frak)\{([^{}]*)\}/g, "$1");
const LETTERS = /^\\mathrm\{(.)\}$/;
const TOKEN = /\\[a-zA-Z]+\*?|\\[^a-zA-Z]|\s+|[^\\\s]/gu;

type Raw = Part extends infer P ? (P extends unknown ? Omit<P, "at" | "to"> : never) : never;
class Reader {
  #tokens: string[]; #next = 0;
  constructor(tex: string) { this.#tokens = (tex.match(TOKEN) ?? []).filter((token) => token.trim() && !SPACING.has(token)).map((token) => SAME[token] ?? token); }
  get done() { return this.#next >= this.#tokens.length; }
  /** Parts until one of `ends`, which is taken. */
  line(...ends: string[]): Raw[] {
    const out: Raw[] = [];
    while (!this.done) {
      const token = this.#tokens[this.#next++];
      if (ends.includes(token)) { this.last = token; break; }
      if (token === "&" || token === "\\\\") continue;
      if (token === "}" || token === "$") continue;
      if (token === "^" || token === "_" || token === "'") this.#hang(out, token);
      else out.push(...this.#one(token));
    }
    return out;
  }
  last = "";
  /** What a command takes: a group, or the next sign. */
  #argument(): Raw[] {
    const token = this.#tokens[this.#next++];
    return token === undefined ? [] : token === "{" ? this.line("}") : this.#one(token);
  }
  #plain(): string {
    let text = "";
    if (this.#tokens[this.#next] !== "{") return this.#tokens[this.#next++] ?? "";
    for (this.#next++; !this.done && this.#tokens[this.#next] !== "}"; ) text += this.#tokens[this.#next++];
    this.#next++;
    return text;
  }
  #one(token: string): Raw[] {
    if (token === "{") return this.line("}");
    if (token === ":=") return [sign(":"), sign("=")];
    if (token === "\\|") return [sign("\\|")];
    if (token === "\\pmod" || token === "\\bmod" || token === "\\mod") return upright("mod");
    if (FACES.has(token) || token === "\\operatorname*") {
      const body = this.#argument(), word = body.length > 1 && body.every((part) => part.kind === "sign" && /^\p{L}$/u.test(part.tex));
      return word ? upright(body.map((part) => (part.kind === "sign" ? part.tex : "")).join("")) : body;
    }
    if (LOOKS.has(token)) { const body = this.#argument(); return body.map((part) => (part.kind === "sign" ? sign(`${token}{${part.tex}}`) : part)); }
    if (NAMES.has(token)) return upright(token.slice(1));
    if (FRACTIONS.has(token) || CHOICES.has(token)) {
      const over: Raw = { kind: "over", bar: FRACTIONS.has(token), top: this.#argument() as Part[], bottom: this.#argument() as Part[] };
      return over.bar ? [over] : [sign("("), over, sign(")")];
    }
    if (token === "\\sqrt") {
      let index: Raw[] = [];
      if (this.#tokens[this.#next] === "[") { this.#next++; index = this.line("]"); }
      return [{ kind: "root", index: index as Part[], body: this.#argument() as Part[] }];
    }
    if (ACCENTS.has(token)) return [{ kind: "accent", mark: SAME_ACCENT[token] ?? token, body: this.#argument() as Part[] }];
    if (token === "\\not") { const [first, ...rest] = this.#argument(); return first?.kind === "sign" ? [sign(first.tex === "=" ? "\\ne" : first.tex === "\\in" ? "\\notin" : `\\not${first.tex}`), ...rest] : []; }
    if (token === "\\stackrel" || token === "\\overset" || token === "\\underset") { const small = this.#argument(), base = this.#argument(); return [{ kind: "script", base: base as Part[], sub: (token === "\\underset" ? small : []) as Part[], sup: (token === "\\underset" ? [] : small) as Part[] }]; }
    if (token === "\\begin") return this.#rows(this.#plain());
    if (token === "\\end") { this.#plain(); return []; }
    return [sign(token)];
  }
  #rows(name: string): Raw[] {
    if (name.startsWith("array") && this.#tokens[this.#next] === "{") this.#plain();
    const rows: Raw[][][] = [[]];
    while (!this.done) {
      const cell = this.line("&", "\\\\", "\\end");
      if (cell.length || this.last === "&") rows[rows.length - 1].push(cell);
      if (this.last === "\\\\") rows.push([]);
      if (this.last === "\\end" || this.done) { if (this.last === "\\end") this.#plain(); break; }
    }
    const [open, close] = ({ pmatrix: ["(", ")"], bmatrix: ["[", "]"], vmatrix: ["|", "|"], Vmatrix: ["\\|", "\\|"], cases: ["\\{", ""] } as Record<string, string[]>)[name.replace("*", "")] ?? ["", ""];
    const body: Raw = { kind: "rows", rows: rows.filter((row) => row.length) as Part[][][] };
    return [...(open ? [sign(open)] : []), body, ...(close ? [sign(close)] : [])];
  }
  /** Hangs an exponent or an index on what came last. */
  #hang(out: Raw[], token: string) {
    const more = token === "'" ? [sign("\\prime")] : this.#argument(), side = token === "_" ? "sub" : "sup", last = out.pop(), base = last ? [last] : [];
    // On a word as `lim` it hangs on all of it.
    if (lettered(last)) while (lettered(out[out.length - 1])) base.unshift(out.pop()!);
    const to: Raw & { kind: "script" } = last?.kind === "script" && !(last[side].length && side === "sub") ? last : { kind: "script", base: base as Part[], sub: [], sup: [] };
    to[side] = [...to[side], ...more] as Part[];
    out.push(to);
  }
}
const sign = (tex: string): Raw => ({ kind: "sign", tex });
const lettered = (part?: Raw) => part?.kind === "sign" && LETTERS.test(part.tex);

/** The formula written out one way, each part with its place in it. */
class Writer {
  tex = "";
  row(parts: Raw[]): Part[] { return parts.map((part) => this.#part(part)); }
  #group(parts: Raw[], open = "{", close = "}"): Part[] { this.tex += open; const out = this.row(parts); this.tex += close; return out; }
  #part(part: Raw): Part {
    const at = this.tex.length, done = <T extends object>(own: T) => ({ ...own, at, to: this.tex.length });
    if (part.kind === "sign") {
      // A command ends before a letter.
      this.tex += /^\\[a-zA-Z]+$/.test(part.tex) ? `${part.tex} ` : part.tex;
      return done(part);
    }
    if (part.kind === "script") {
      const base = part.base.length === 1 && part.base[0].kind === "sign" ? this.row(part.base) : this.#group(part.base);
      const sub = part.sub.length ? this.#group(part.sub, "_{") : [], sup = part.sup.length ? this.#group(part.sup, "^{") : [];
      return done({ kind: part.kind, base, sub, sup });
    }
    if (part.kind === "over") return done({ kind: part.kind, bar: part.bar, top: this.#group(part.top, part.bar ? "\\frac{" : "\\genfrac{}{}{0pt}{}{"), bottom: this.#group(part.bottom) });
    if (part.kind === "root") return done({ kind: part.kind, index: part.index.length ? this.#group(part.index, "\\sqrt[", "]") : ((this.tex += "\\sqrt"), []), body: this.#group(part.body) });
    if (part.kind === "accent") return done({ kind: part.kind, mark: part.mark, body: this.#group(part.body, `${part.mark === "\\bar" && part.body.length > 1 ? "\\overline" : part.mark}{`) });
    this.tex += "\\begin{matrix}";
    const rows = part.rows.map((row, y) => { if (y) this.tex += "\\\\"; return row.map((cell, x) => { if (x) this.tex += "&"; return this.row(cell); }); });
    this.tex += "\\end{matrix}";
    return done({ kind: part.kind, rows });
  }
}
export function parsed(tex: string): Formula {
  const writer = new Writer(), parts = writer.row(new Reader(tex).line());
  return { tex: writer.tex, parts };
}

/** What two readers took one place for: `at` and `to` say where in the first one's formula, which has the first of the choices there. */
export type Doubt = { at: number; to: number; choices: [string, string] };
/** Where `other` differs from `one`: nothing where they are the same print. */
export function doubts(one: Formula, other: Formula): Doubt[] {
  const out: Doubt[] = [], a = (part: Part) => bare(one.tex.slice(part.at, part.to)), b = (part: Part) => bare(other.tex.slice(part.at, part.to));
  const between = (mine: Part[], theirs: Part[]) => { out.push({ at: mine[0].at, to: mine[mine.length - 1].to, choices: [one.tex.slice(mine[0].at, mine[mine.length - 1].to), other.tex.slice(theirs[0].at, theirs[theirs.length - 1].to)] }); };
  /** Both have something there, or both have nothing: then only what is in it can differ. */
  const alike = (p: Part[], q: Part[]) => !p.length === !q.length;
  const pair = (p: Part, q: Part) => {
    if (a(p) === b(q)) return;
    if (p.kind === "script" && q.kind === "script" && alike(p.sub, q.sub) && alike(p.sup, q.sup) && alike(p.base, q.base)) { row(p.base, q.base); row(p.sub, q.sub); row(p.sup, q.sup); }
    else if (p.kind === "over" && q.kind === "over" && p.bar === q.bar && alike(p.top, q.top) && alike(p.bottom, q.bottom)) { row(p.top, q.top); row(p.bottom, q.bottom); }
    else if (p.kind === "root" && q.kind === "root" && alike(p.index, q.index) && alike(p.body, q.body)) { row(p.index, q.index); row(p.body, q.body); }
    else if (p.kind === "accent" && q.kind === "accent" && p.mark === q.mark && alike(p.body, q.body)) row(p.body, q.body);
    else if (p.kind === "rows" && q.kind === "rows" && p.rows.length === q.rows.length && p.rows.every((cells, y) => cells.length === q.rows[y].length && cells.every((cell, x) => alike(cell, q.rows[y][x])))) p.rows.forEach((cells, y) => cells.forEach((cell, x) => row(cell, q.rows[y][x])));
    else between([p], [q]);
  };
  const row = (mine: Part[], theirs: Part[]) => {
    const [n, m] = [mine.length, theirs.length], same = mine.map((p) => theirs.map((q) => a(p) === b(q)));
    const most = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) most[i][j] = same[i][j] ? most[i + 1][j + 1] + 1 : Math.max(most[i + 1][j], most[i][j + 1]);
    for (let i = 0, j = 0; i < n || j < m; ) {
      if (i < n && j < m && same[i][j] && most[i][j] === most[i + 1][j + 1] + 1) { i++; j++; continue; }
      let [p, q] = [i, j];
      while (p < n && !(q < m && same[p][q] && most[p][q] === most[p + 1][q + 1] + 1) && most[p + 1][q] === most[p][q]) p++;
      while (q < m && !(p < n && same[p][q]) && most[p][q + 1] === most[p][q]) q++;
      if (p === i && q === j) { p = Math.min(n, i + 1); q = Math.min(m, j + 1); }
      if (p - i === q - j) for (let k = 0; k < p - i; k++) pair(mine[i + k], theirs[j + k]);
      // One of them saw nothing there: what stands beside it goes along, so that both have something to show.
      else if (p === i || q === j) { if (!trivial(mine.slice(i, p), theirs.slice(j, q))) { if (i && j) between(mine.slice(i - 1, p), theirs.slice(j - 1, q)); else if (p < n && q < m) between(mine.slice(i, p + 1), theirs.slice(j, q + 1)); } }
      else between(mine.slice(i, p), theirs.slice(j, q));
      [i, j] = [p, q];
    }
  };
  /** A full stop or a comma that only one of them saw. */
  const trivial = (p: Part[], q: Part[]) => [...p, ...q].every((part) => part.kind === "sign" && [".", ",", ";"].includes(part.tex));
  row(one.parts, other.parts);
  return out.sort((p, q) => p.at - q.at);
}
/** The formula with `doubt` settled for its second choice, and where the other doubts are now. */
export function settled(tex: string, doubt: Doubt, others: readonly Doubt[]): { tex: string; others: Doubt[] } {
  const by = doubt.choices[1].length - (doubt.to - doubt.at);
  return { tex: tex.slice(0, doubt.at) + doubt.choices[1] + tex.slice(doubt.to), others: others.map((one) => (one.at >= doubt.to ? { ...one, at: one.at + by, to: one.to + by } : one)) };
}

/** The parts of a formula that have ink of their own: its signs, the bars of its fractions, its roots and accents. */
export function* inked(parts: readonly Part[]): Generator<Part> {
  for (const part of parts) {
    if (part.kind === "sign") { yield part; continue; }
    if (part.kind === "over" ? part.bar : part.kind === "root" || part.kind === "accent") yield part;
    for (const row of part.kind === "script" ? [part.base, part.sub, part.sup] : part.kind === "over" ? [part.top, part.bottom] : part.kind === "root" ? [part.index, part.body] : part.kind === "accent" ? [part.body] : part.rows.flat()) yield* inked(row);
  }
}
/**
 * The formula as KaTeX sets it. With `named`, every part that has ink is wrapped in a class that `named` gives it, so the
 * print of each can be found; a large sign with limits cannot be wrapped alone, so there it is the whole of it.
 */
export function printed(parts: readonly Part[], named?: (part: Part) => string): string {
  const own = (part: Part, tex: string) => (named ? `\\htmlClass{${named(part)}}{${tex}}` : tex);
  const row = (all: readonly Part[]): string => all.map((part, i) => {
    if (part.kind === "sign") {
      // A word stands a little apart from the signs around it.
      const word = LETTERS.test(part.tex), beside = (other?: Part) => other?.kind === "sign" && (LETTERS.test(other.tex) || BRACKETS[other.tex] || other.tex === ",");
      const gap = (at: number) => (word && all[at] && !beside(all[at]) ? "\\," : "");
      return gap(i - 1) + own(part, `${sized(all, i)}${part.tex}`) + (/^\\[a-zA-Z]+$/.test(part.tex) ? " " : "") + gap(i + 1);
    }
    if (part.kind === "script") {
      const base = part.base[0], large = part.base.length === 1 && base.kind === "sign" && LARGE.has(base.tex), hangs = (part.sub.length ? `_{${row(part.sub)}}` : "") + (part.sup.length ? `^{${row(part.sup)}}` : "");
      return large ? own(base, `${base.tex} ${hangs}`) : limited(part.base) ? `\\mathop{${row(part.base)}}\\limits ${hangs}` : `{${row(part.base)}}${hangs}`;
    }
    if (part.kind === "over") return part.bar ? own(part, `\\frac{${row(part.top)}}{${row(part.bottom)}}`) : `\\genfrac{}{}{0pt}{}{${row(part.top)}}{${row(part.bottom)}}`;
    if (part.kind === "root") return own(part, `\\sqrt${part.index.length ? `[${row(part.index)}]` : ""}{${row(part.body)}}`);
    if (part.kind === "accent") return own(part, `${part.mark === "\\bar" && part.body.length > 1 ? "\\overline" : part.mark}{${row(part.body)}}`);
    return `\\begin{matrix}${part.rows.map((cells) => cells.map(row).join("&")).join("\\\\")}\\end{matrix}`;
  }).join("");
  return `\\displaystyle ${row(parts)}`;
}
/** What a bracket closes, or opens. */
export const BRACKETS: Record<string, string> = { "(": ")", "[": "]", "\\{": "\\}", "|": "|", "\\|": "\\|", "\\langle": "\\rangle", ")": "(", "]": "[", "\\}": "\\{", "\\rangle": "\\langle" };
/** How high something stands: 0 a line of signs, 1 a fraction, 2 and 3 more. */
const highOf = (part: Part): number => (part.kind === "over" ? 1 + Math.max(0, ...[...part.top, ...part.bottom].map(highOf)) : part.kind === "rows" ? Math.min(3, part.rows.length) : part.kind === "root" ? Math.max(0, ...part.body.map(highOf)) : part.kind === "script" ? Math.max(0, ...part.base.map(highOf)) : 0);
/** A bracket is as high as what stands in it. */
function sized(all: readonly Part[], i: number): string {
  const own = all[i], tex = own.kind === "sign" ? own.tex : "", other = BRACKETS[tex];
  if (!other) return "";
  let high = 0;
  const until = (step: 1 | -1) => {
    let most = 0;
    for (let at = i + step, open = 1; at >= 0 && at < all.length; at += step) {
      const part = all[at], base = part.kind === "script" && part.base.length === 1 ? part.base[0] : part;
      if (base.kind === "sign") { if (base.tex === other) open--; else if (base.tex === tex) open++; if (!open) return most; }
      most = Math.max(most, highOf(part));
    }
    // It has no other: it goes with what stands right beside it.
    const near = all[i + step];
    return near ? highOf(near) : 0;
  };
  high = other === tex ? Math.max(highOf(all[i + 1] ?? own), highOf(all[i - 1] ?? own)) : until(")]\\}\\rangle".includes(tex) ? -1 : 1);
  return ["", "\\Big", "\\bigg", "\\Bigg"][Math.min(3, high)];
}
/** Whether a word's limit stands under it. */
export const limited = (base: readonly Part[]) => base.length > 1 && ["lim", "max", "min", "sup", "inf"].includes(base.map((part) => (part.kind === "sign" ? bare(part.tex) : "")).join(""));
/** Signs whose limits stand over and under them. */
export const LARGE = new Set(["\\sum", "\\prod", "\\int", "\\oint", "\\iint", "\\iiint", "\\bigcup", "\\bigcap", "\\bigoplus", "\\bigotimes", "\\coprod"]);
/** What a formula says in plain letters, as it is looked for: `F=mg`, `sin(x)`, `alpha`. */
export function spoken(parts: readonly Part[]): string {
  const row = (all: readonly Part[]): string => all.map((part) => {
    if (part.kind === "sign") return bare(part.tex).replace(/^\\([a-zA-Z]+)$/, " $1 ").replace(/^\\/, "");
    if (part.kind === "script") return row(part.base) + row(part.sub) + row(part.sup);
    if (part.kind === "over") return part.bar ? `${row(part.top)}/${row(part.bottom)}` : `${row(part.top)} ${row(part.bottom)}`;
    if (part.kind === "root") return ` sqrt ${row(part.body)}`;
    return part.kind === "accent" ? row(part.body) : part.rows.map((cells) => cells.map(row).join(" ")).join(" ");
  }).join("");
  return row(parts).replace(/\s+/g, " ").trim();
}
