import { marks, plain } from "./marks.ts";
import { addressed } from "./parts.ts";
import type { At, Doc, Entry, Group, Line, Page, Section } from "./types";

/**
 * The page as pieces that can be written in, and where each of them stands on its drawing. The rows are those of the PDF:
 * the words come from it with their places, so the sheet on screen breaks its lines where the paper does.
 */
export type Kind = "name" | "headline" | "contact" | "section" | "title" | "org" | "tags" | "url" | "location" | "dates" | "note" | "line" | "item" | "text" | "label" | "skills";
export type Bit = {
  /** Its address as a text. */
  id: string;
  at: At;
  kind: Kind;
  /** As the files have it. */
  text: string;
  /** As it prints. */
  shows: string;
  /** The key of the part it belongs to (`Page.places`, `Finding.key`). */
  part: string;
  section?: Section;
  entry?: Entry;
  group?: Group;
  line?: Line;
};
const HEAD = ["title", "org", "tags", "url", "location"] as const;
const FIELDS = new Set<Kind>([...HEAD, "dates"]);
/** Part of the heading of a project, a job or a school. */
export const inHead = (bit: Bit): boolean => FIELDS.has(bit.kind);
/** A line with other lines around it, which has a place among them. */
export const isLine = (bit: Bit): boolean => bit.kind === "line" || bit.kind === "item";

const address = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, "").trim().replace(/\/+$/, "");

/** Every printed piece in reading order. An empty line is one only while it is `open`: it is not printed. */
export function bits(doc: Doc, open = ""): Bit[] {
  const found: Bit[] = [];
  const add = (kind: Kind, at: At, text: string, part: string, of: Partial<Bit> = {}, shows = plain(text)) => {
    const id = addressed(at);
    if (shows.trim() || id === open) found.push({ id, at, kind, text, shows, part, ...of });
  };
  add("name", doc.top.name, doc.name, "name");
  add("headline", doc.top.headline, doc.headline, "headline");
  for (const one of doc.contact) add("contact", one.at, one.text, "contact");
  for (const section of doc.sections) {
    add("section", section.title_at, section.title, section.key, { section });
    if (section.text) add("text", section.text.at, section.text.value, section.key, { section });
    for (const whole of section.entries) {
      for (const entry of [whole, ...whole.roles]) {
        const of = { section, entry };
        for (const field of HEAD) {
          const value = entry.values[field];
          if (typeof value === "string") add(field, entry.fields[field], value, entry.key, of, field === "url" ? address(value) : plain(value));
          else add(field, entry.fields[field], value.join(", "), entry.key, of);
        }
        add("dates", [...entry.at, "dates"], entry.dates, entry.key, of);
        add("note", entry.fields.note, entry.values.note, entry.key, of);
        for (const line of entry.lines) if (line.on) add("line", line.at, line.text, line.key ?? entry.key, { ...of, line });
      }
    }
    for (const group of section.groups) {
      add("label", [...group.at, "label"], group.label, group.key, { section, group });
      add("skills", [...group.at, "items"], group.items.join(", "), group.key, { section, group });
    }
    for (const line of section.items) add("item", line.at, line.text, line.key ?? section.key, { section, line });
  }
  return found;
}

/** A word of the page, or the part of one that belongs to one bit. */
export type Piece = {
  text: string;
  /** Which bit it prints, -1 for what the look adds: a bullet, a bar between two fields. */
  bit: number;
  /** The bit it stands with: its own, for a bullet the line after it, for a bar the field before it. */
  near: number;
  /** How many printed letters of the bit come before it. */
  from: number;
  font: string;
  size: number;
  x: number;
  w: number;
  /** The space before it: none, one of the typeface, or wider, in points. */
  gap: number;
};
/** Pieces that stand side by side in one row with nothing but spaces between them. */
export type Run = { page: number; x: number; right: number; y: number; size: number; pieces: Piece[] };
export type Laid = {
  bits: Bit[];
  runs: Run[];
  /** For each bit the runs it stands in, in reading order. */
  on: number[][];
  /** For each bit the printed letter every one of its rows begins with. */
  rows: number[][];
};

/** Letters as they are compared: one for one, so places count alike in both texts. */
const folded = (text: string): string => [...text].map((one) => {
  const small = one.toLowerCase();
  return small.length === one.length ? small : one;
}).join("").replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const bare = (text: string): string => folded(text.replace(/\s/g, ""));
const WORDY = /[\p{L}\p{N}]/u;

/** How far the first letters of a word reach: a comma or a colon at its end is narrower than a letter. */
function wideness(word: { text: string; w: number; size: number }, letters: number): number {
  const mark = /[,:;.)]+$/.exec(word.text)?.[0].length ?? 0;
  const marks = Math.min(mark * 0.3 * word.size, word.w / 2);
  const plain = word.text.length - mark;
  return letters <= plain ? (plain ? ((word.w - marks) * letters) / plain : 0) : word.w - marks + (marks * (letters - plain)) / mark;
}

/** Finds `bits` among the words of a drawing of the same text. */
export function lay(page: Pick<Page, "spans">, list: Bit[]): Laid {
  const words = page.spans.flatMap((words, at) => words.map(([text, x, y, w, size, font]) => ({ page: at, text, x, y: y + 0.8 * size, w, size, font })));
  const text = words.map((word) => folded(word.text)).join("");
  const begins = new Uint8Array(text.length + 1);
  words.reduce((at, word) => ((begins[at] = 1), at + word.text.length), 0);
  const owner = new Int16Array(text.length).fill(-1);
  const starts = new Int32Array(list.length).fill(-1);
  const needles = list.map((bit) => bare(bit.shows));

  /** The first free place of a text from `from` on that does not begin inside a word. */
  const seek = (needle: string, from: number, to = text.length): number => {
    for (let at = text.indexOf(needle, from); needle && at >= 0 && at + needle.length <= to; at = text.indexOf(needle, at + 1)) {
      if (owner[at] < 0 && (begins[at] || !WORDY.test(text[at - 1]))) return at;
    }
    return -1;
  };
  const claim = (i: number, at: number): number => {
    starts[i] = at;
    owner.fill(i, at, at + needles[i].length);
    return at + needles[i].length;
  };
  let here = 0;
  for (let i = 0; i < list.length; i++) {
    if (!inHead(list[i])) {
      const at = seek(needles[i], here);
      if (at >= 0) here = claim(i, at);
      continue;
    }
    // A look sets the fields of a heading in its own order, all of them before what comes next.
    let end = i;
    while (end < list.length && inHead(list[end]) && list[end].entry === list[i].entry) end++;
    let until = text.length;
    for (let next = end; next < list.length; next++) {
      const at = seek(needles[next], here);
      if (at < 0) continue;
      until = at;
      break;
    }
    let last = here;
    for (let field = i; field < end; field++) {
      const at = seek(needles[field], here, until);
      if (at >= 0) last = Math.max(last, claim(field, at));
    }
    here = last;
    i = end - 1;
  }

  const runs: Run[] = [];
  const on: number[][] = list.map(() => []);
  const rows: number[][] = list.map(() => []);
  const seenRow: string[] = list.map(() => "");
  /** For each bit, which printed letter each of its letters without spaces is. */
  const nth = list.map((bit) => Array.from(bit.shows.matchAll(/\S/g), (one) => one.index));
  let at = 0;
  let before: { page: number; y: number; right: number } | null = null;
  for (const word of words) {
    let run = runs.at(-1);
    const gap = before ? word.x - before.right : 0;
    const apart = !before || before.page !== word.page || Math.abs(before.y - word.y) > 0.5 || gap > 0.45 * word.size || gap < -1;
    if (apart) runs.push((run = { page: word.page, x: word.x, right: 0, y: word.y, size: word.size, pieces: [] }));
    for (let from = 0; from < word.text.length;) {
      const bit = owner[at + from];
      let to = from + 1;
      while (to < word.text.length && owner[at + to] === bit) to++;
      const [left, wide] = [wideness(word, from), wideness(word, to) - wideness(word, from)];
      const letter = bit < 0 ? 0 : nth[bit][at + from - starts[bit]];
      run!.pieces.push({ text: word.text.slice(from, to), bit, near: bit, from: letter, font: word.font, size: word.size, x: word.x + left, w: wide, gap: from || apart ? 0 : gap });
      if (bit >= 0) {
        if (on[bit].at(-1) !== runs.length - 1) on[bit].push(runs.length - 1);
        const row = `${word.page} ${Math.round(word.y)}`;
        if (seenRow[bit] !== row) rows[bit].push(letter);
        seenRow[bit] = row;
      }
      from = to;
    }
    run!.right = word.x + word.w;
    at += word.text.length;
    before = { page: word.page, y: word.y, right: word.x + word.w };
  }
  const pieces = runs.flatMap((run) => run.pieces);
  pieces.forEach((piece, i) => {
    if (piece.bit < 0) piece.near = (piece.text === "•" ? pieces[i + 1]?.bit : pieces[i - 1]?.near) ?? -1;
  });
  return { bits: list, runs, on, rows };
}

/** What is read as one line of print: how to reach the person, a heading with all its fields, a row of skills. The same number for each of its bits. */
export function together(list: Bit[]): number[] {
  let row = -1;
  return list.map((bit, i) => {
    const before = list[i - 1];
    const joined = before && ((bit.kind === "contact" && before.kind === "contact") || (inHead(bit) && inHead(before) && bit.entry === before.entry) || (bit.kind === "skills" && bit.group === before.group));
    return joined ? row : ++row;
  });
}

/** Which drawn bit the `i`th of the newer text is; -1 when it is not drawn yet. Lines around a new or removed one keep their bits. */
export function twin(drawn: Bit[], now: Bit[], i: number): number {
  const like = (a: Bit | undefined, b: Bit | undefined) => a !== undefined && b !== undefined && a.kind === b.kind && a.shows === b.shows;
  if (drawn.length === now.length) return drawn[i].kind === now[i].kind ? i : -1;
  let front = 0;
  while (like(drawn[front], now[front])) front++;
  if (i < front) return i;
  const off = drawn.length - now.length;
  for (let back = now.length - 1; back >= i; back--) if (!like(drawn[back + off], now[back])) return -1;
  return i + off;
}

/** A number and its unit, which the page never parts (assets/resume.typ). */
const UNIT = /\d[\d.,]* (?:°[CF]|[pnµμmkMG]?(?:A|V|W|Hz|Ω|F|H|s|m|g|J|Pa)|[KMGT]?B|[KMG]?bps|cm|min|h|lbs?|ft|dBm?|psi|rpm|mph)(?![\p{L}\p{N}_])|\d+ [ap]\.m\./gu;
/** The printed letters with a space that holds wherever the page would not end a row. */
export function held(text: string, kind: Kind): string {
  const whole = (part: string) => part.replaceAll(" ", "\u00a0");
  if (kind === "contact" || kind === "url" || kind === "dates") return whole(text);
  if (kind === "skills") return text.replace(/[^,(]+(?:\([^)]*\)[^,(]*)*/g, (item) => (item.trim().length <= 60 ? /^\s*/.exec(item)![0] + whole(item.trimStart()) : item));
  return text.replace(UNIT, whole);
}

/** Letters of a bit to light up: from, up to, and how many milliseconds later. */
export type Lit = [from: number, to: number, late: number];
/** A word cut where letters to light up begin and end; `late` says which part is one of them. */
export function cut(text: string, from: number, ranges: Lit[]): { text: string; late?: number }[] {
  const parts: { text: string; late?: number }[] = [];
  let at = 0;
  for (const [low, high, late] of ranges) {
    const [a, b] = [Math.max(at, low - from), Math.min(text.length, high - from)];
    if (a >= b) continue;
    if (a > at) parts.push({ text: text.slice(at, a) });
    parts.push({ text: text.slice(a, b), late });
    at = b;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** Where a printed letter stands in the text of the files. */
export function inSource(text: string, letter: number): number {
  let printed = 0;
  let at = 0;
  for (const part of marks(text)) {
    const next = text.indexOf(part.text, at);
    if (letter <= printed + part.text.length) return next + letter - printed;
    printed += part.text.length;
    at = next + part.text.length;
  }
  return text.length;
}

/** What somebody typed for the dates of a heading: "Jan 2026 – Present", "2024 to 2025", "Expected May 2029". */
export function spanOf(text: string): { start: string; end: string; expected: boolean } {
  const said = text.trim();
  const rest = said.replace(/^(?:expected|anticipated)\s*:?\s*|\s*\((?:expected|anticipated)\)$/gi, "");
  const [first, second] = rest.split(/\s*[–—]\s*|\s+-+\s+|\s+(?:to|until)\s+/);
  return second === undefined ? { start: "", end: rest, expected: rest !== said } : { start: first.trim(), end: second.trim(), expected: rest !== said };
}
