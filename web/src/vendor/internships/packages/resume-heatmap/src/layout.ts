/** Turns PDF text into lines, line kinds and resume sections. Units are PDF points, origin top left. */

export type SectionType =
  | "name" | "contact" | "summary" | "education" | "experience" | "projects" | "activities" | "skills";
export type LineKind = "name" | "contact" | "heading" | "role" | "lead" | "text";

export interface Word { text: string; x: number; y: number; w: number; h: number; font: string }
export interface Line {
  words: Word[]; text: string; kind: LineKind; section: number; page: number;
  x: number; y: number; w: number; h: number;
}
export interface Section { type: SectionType; title: string; lines: number[]; words: number }
export interface Page { width: number; height: number; top: number }
export interface Layout { pages: Page[]; lines: Line[]; sections: Section[]; words: number }

/** The parts of pdf.js this needs, so the browser and Node builds both fit. */
export interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number; transform: number[] };
    getTextContent(): Promise<{ items: unknown[] }>;
  }>;
}
interface TextItem { str: string; transform: number[]; width: number; fontName: string }
interface Row { words: Word[]; y: number; h: number }

const PAGE_GAP = 16;
const BULLET = /^[•◦▪●○‣∙·*–—\-➢►]$/;
const HAS_TEXT = /[\p{L}\p{N}]/u;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const DATE = new RegExp(
  `\\b${MONTH},? ?'?\\d{2,4}\\b|\\b(?:19|20)\\d{2}\\b ?(?:[–—-]|to) ?(?:(?:19|20)?\\d{2}\\b|now|present|current)|\\b(?:spring|summer|fall|winter) (?:19|20)\\d{2}\\b|(?:19|20)\\d{2}$`, "i");
const CONTACT = /@|\(?\d{3}\)?[-. ]\d{3}|linkedin|github|https?:|www\.|\.(?:com|dev|io|me|net|org)\b|, [A-Z]{2}\b/;

/** Earlier entries win, so "Research Experience" is experience and "Technical Projects" is projects. */
const HEADINGS: [SectionType, RegExp][] = [
  ["experience", /^(experience|experiences|employment|work|internships?|career)$/],
  ["projects", /^(projects?|research|publications?|portfolio)$/],
  ["education", /^(education|academics?|qualifications)$/],
  ["skills", /^(skills?|technologies|competencies|expertise|proficienc(y|ies)|languages|tools|toolbox)$/],
  ["contact", /^(contact|details)$/],
  ["summary", /^(summary|profile|objective|about|overview)$/],
  ["activities", /^(activities|leadership|awards?|honou?rs|volunteer(ing)?|memberships?|organizations?|extracurriculars?|involvement|certifications?|certificates|interests|hobbies|service|achievements|accomplishments|affiliations|coursework|courses|patents|training|references)$/],
];
const HEADING_FILLER = /^(and|of|the|me|my|professional|relevant|technical|selected|additional|other|key|core|personal|academic|history|background|community|industry|teaching|military|leadership|statement|executive|career|programming|software|areas|honors|in|scholarships|licenses|open|source|notable|recent|student|campus)$/;

function headingType(text: string): SectionType | null {
  const tokens = text.toLowerCase().replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 6) return null;
  if (!tokens.every((t) => HEADING_FILLER.test(t) || HEADINGS.some(([, re]) => re.test(t)))) return null;
  return HEADINGS.find(([, re]) => tokens.some((t) => re.test(t)))?.[0] ?? null;
}

const isCaps = (s: string) => s === s.toUpperCase() && /\p{Lu}{3}/u.test(s);
const total = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

/** Rough width of a character next to an average one; pdf.js only reports whole-string widths. */
const charWidth = (c: string) => (/[iljtfrI1.,:;'|!()\[\] ]/.test(c) ? 0.6 : /[mwMW@%]/.test(c) ? 1.6 : /[A-Z&]/.test(c) ? 1.3 : 1);

/** Does this row have a clear column gap at x? */
function splitsAt(row: Row, x: number): boolean {
  let left = -Infinity, right = Infinity;
  for (const w of row.words) {
    if (w.x + w.w / 2 < x) left = Math.max(left, w.x + w.w);
    else right = Math.min(right, w.x);
  }
  return left < x && right > x && right - left > Math.max(10, row.h);
}

/** Most common value, weighted by text length. */
function dominant<T>(words: Word[], key: (w: Word) => T): T | undefined {
  const n = new Map<T, number>();
  for (const w of words) n.set(key(w), (n.get(key(w)) ?? 0) + w.text.length);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function toWords(items: TextItem[], view: number[], top: number): Word[] {
  const out: Word[] = [];
  let open = false; // the last word may continue in the next item (kerned LaTeX output)
  for (const it of items) {
    if (!it.str) continue;
    if (!it.str.trim()) { open = false; continue; }
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > Math.abs(a) * 0.1) continue; // rotated text
    const h = Math.hypot(c, d);
    const x0 = view[0] * e + view[2] * f + view[4];
    const base = view[1] * e + view[3] * f + view[5] + top;
    const edge = [0]; // running width up to each character
    for (const ch of it.str.split("")) edge.push(edge.at(-1)! + charWidth(ch));
    const at = (i: number) => (edge[i] / edge.at(-1)!) * it.width;
    for (const m of it.str.matchAll(/\S+/g)) {
      const from = at(m.index);
      const word = { text: m[0], x: x0 + from, y: base - h * 0.8, w: at(m.index + m[0].length) - from, h, font: it.fontName };
      const last = out.at(-1);
      if (open && last && m.index === 0 && Math.abs(last.y + last.h * 0.8 - base) < h * 0.4
        && Math.abs(word.x - last.x - last.w) < h * 0.12 && !BULLET.test(last.text)) {
        last.text += word.text;
        last.w = word.x + word.w - last.x;
      } else out.push(word);
      open = true;
    }
    open = !/\s$/.test(it.str);
  }
  return out;
}

function toRows(words: Word[]): Row[] {
  const rows: Row[] = [];
  const mid = (w: Word) => w.y + w.h * 0.55;
  for (const w of [...words].sort((a, b) => mid(a) - mid(b))) {
    const r = rows.at(-1);
    if (r && Math.abs(r.y - mid(w)) < Math.max(r.h, w.h) * 0.5) { r.words.push(w); r.h = Math.max(r.h, w.h); }
    else rows.push({ words: [w], y: mid(w), h: w.h });
  }
  for (const r of rows) r.words.sort((a, b) => a.x - b.x);
  return rows;
}

/** x of a gutter that splits the page into two columns, if there is one. */
function findGutter(rows: Row[], width: number): number | null {
  const all = total(rows, (r) => r.words.length);
  let best: { x: number; crossing: number } | null = null;
  for (let x = width * 0.2; x <= width * 0.8; x += 3) {
    let crossing = 0, left = 0, right = 0;
    for (const r of rows) {
      if (!splitsAt(r, x)) { crossing++; continue; }
      const l = r.words.filter((w) => w.x < x).length;
      left += l; right += r.words.length - l;
    }
    if (left < all * 0.15 || right < all * 0.2 || crossing > rows.length * 0.15) continue;
    if (!best || crossing < best.crossing) best = { x, crossing };
  }
  return best?.x ?? null;
}

/** A date in a sentence is prose. One on a short line, or set off by a gap, belongs to a job or degree. */
const isDated = (l: { words: Word[]; text: string }) => DATE.test(l.text)
  && (l.words.length <= 8 || l.words.some((w, i, all) => i > 0 && w.x - all[i - 1].x - all[i - 1].w > w.h * 2));

/** Rows in reading order: the left column before the right, restarting at each full-width row. */
function readingOrder(rows: Row[], gutter: number | null): Word[][] {
  if (gutter === null) return rows.map((r) => r.words);
  const out: Word[][] = [];
  let left: Word[][] = [], right: Word[][] = [];
  const flush = () => { out.push(...left, ...right); left = []; right = []; };
  for (const row of rows) {
    const { words } = row;
    if (!splitsAt(row, gutter)) { flush(); out.push(words); continue; }
    const l = words.filter((w) => w.x < gutter), r = words.filter((w) => w.x >= gutter);
    if (l.length) left.push(l);
    if (r.length) right.push(r);
  }
  flush();
  return out;
}

export function buildLayout(pages: Page[], perPage: Word[][]): Layout {
  const everything = perPage.flat();
  const bodySize = dominant(everything, (w) => Math.round(w.h * 2) / 2) ?? 10;
  const bodyFont = dominant(everything, (w) => w.font);

  const lines: (Line & { bullet: boolean; size: number; emphasis: boolean })[] = [];
  perPage.forEach((raw, page) => {
    const rows = toRows(raw);
    for (const all of readingOrder(rows, findGutter(rows, pages[page].width))) {
      const words = all.filter((w) => HAS_TEXT.test(w.text));
      if (!words.length) continue;
      const x = words[0].x, y = Math.min(...words.map((w) => w.y));
      const end = words.at(-1)!;
      lines.push({
        words, text: words.map((w) => w.text).join(" "), kind: "text", section: -1, page, x, y,
        w: end.x + end.w - x, h: Math.max(...words.map((w) => w.y + w.h)) - y,
        bullet: BULLET.test(all[0].text), size: Math.max(...words.map((w) => w.h)), emphasis: words[0].font !== bodyFont,
      });
    }
  });

  const style = (l: (typeof lines)[number]) => `${l.words[0].font}/${l.size.toFixed(1)}/${isCaps(l.text)}`;
  const large = (l: (typeof lines)[number]) => l.size > bodySize * 1.08 || isCaps(l.text);
  const headings = new Map<number, SectionType>();
  lines.forEach((l, i) => {
    const type = !l.bullet && (large(l) || l.emphasis) ? headingType(l.text) : null;
    if (type) headings.set(i, type);
  });
  const first = headings.size ? Math.min(...headings.keys()) : lines.length;
  const styles = new Set([...headings.keys()].map((i) => style(lines[i])));
  lines.forEach((l, i) => { // headings we have no word for, but styled like the ones we know
    if (i > first && !headings.has(i) && !l.bullet && l.words.length <= 5 && large(l) && styles.has(style(l)) && !DATE.test(l.text))
      headings.set(i, "activities");
  });

  const sections: Section[] = [];
  const open = (type: SectionType, title: string) => sections.push({ type, title, lines: [], words: 0 });
  const head = lines.slice(0, first).filter((l) => l.page === 0);
  const biggest = head.length ? head.reduce((a, l) => (l.size > a.size ? l : a)) : null;
  lines.forEach((l, i) => {
    if (i < first) {
      const type: SectionType = l === biggest && l.words.length <= 6 ? "name"
        : CONTACT.test(l.text) && l.words.length < 20 ? "contact" : "summary";
      if (sections.at(-1)?.type !== type) open(type, { name: "Name", contact: "Contact" }[type as string] ?? "Headline");
      l.kind = type === "name" || type === "contact" ? type : l.words.length <= 8 ? "role" : "text";
    } else if (headings.has(i)) {
      open(headings.get(i)!, l.text);
      l.kind = "heading";
    } else {
      const { type } = sections.at(-1)!;
      const prev = lines[i - 1];
      const entries = type !== "skills" && type !== "summary";
      if (entries && !l.bullet && (isDated(l) || (l.emphasis && l.words.length <= 14))) l.kind = "role";
      else if (entries && prev.kind === "role") l.kind = "lead";
    }
    l.section = sections.length - 1;
    sections.at(-1)!.lines.push(i);
    sections.at(-1)!.words += l.words.length;
  });
  return { pages, sections, words: total(lines, (l) => l.words.length), lines: lines.map(({ bullet: _b, size: _s, emphasis: _e, ...l }) => l) };
}

export async function readLayout(doc: PdfDocument): Promise<Layout> {
  const pages: Page[] = [], perPage: Word[][] = [];
  let top = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { width, height, transform } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    perPage.push(toWords(items.filter((i): i is TextItem => typeof (i as TextItem).str === "string"), transform, top));
    pages.push({ width, height, top });
    top += height + PAGE_GAP;
  }
  return buildLayout(pages, perPage);
}
