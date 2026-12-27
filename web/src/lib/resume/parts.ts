import type { Asked, At, Doc, Entry, Finding, Group, Line, Section, Standing, State, Step, Term } from "./types";

/** The same address always gives the same text, so it can name a part. */
export const addressed = (at: At): string => JSON.stringify(at);
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const titled = (id: string): string => id.replace(/\.yaml$/, "").replaceAll("_", " ");

/** A part of a resume that has a place on its page. */
export type Part = { kind: "head" | "line" | "group"; id: string; key: string; line?: Line };
export function printed(doc: Doc): Part[] {
  const found: Part[] = [];
  const line = (one: Line) => {
    if (one.key) found.push({ kind: "line", id: addressed(one.at), key: one.key, line: one });
  };
  for (const section of doc.sections) {
    for (const entry of section.entries) {
      for (const part of [entry, ...entry.roles]) {
        found.push({ kind: "head", id: addressed(part.at), key: part.key });
        part.lines.forEach(line);
      }
    }
    for (const group of section.groups) found.push({ kind: "group", id: addressed(group.at), key: group.key });
    section.items.forEach(line);
  }
  return found;
}

const parts = (doc: Doc): Entry[] => doc.sections.flatMap((section) => section.entries).flatMap((entry) => [entry, ...entry.roles]);
/** The project or job on the page that a fact is about, by its key. */
export function homeOf(doc: Doc, fact: string): string | null {
  const about = (id: string) => id.split(".")[0];
  const names = (entry: Entry) => [...entry.lines.flatMap((line) => line.from), ...(entry.spare ?? []).map((one) => one.id)];
  return parts(doc).find((entry) => names(entry).some((id) => about(id) === about(fact)))?.key ?? null;
}
/** The project or job a part of the page belongs to, else its section. */
export const titleAt = (doc: Doc, key: string): string | undefined => [...parts(doc).reverse(), ...doc.sections].find((one) => `${key}.`.startsWith(`${one.key}.`))?.title;

export const isProject = (section: { title: string }): boolean => /project/i.test(section.title);
export const isSchool = (section: { title: string }): boolean => /education/i.test(section.title);
/** What one more entry of a section is called. */
export const entryWord = (section: { title: string }): string =>
  isProject(section) ? "project" : isSchool(section) ? "school" : /experience|employment|work/i.test(section.title) ? "job" : "entry";

/** Shared projects (or jobs) for this section that the resume does not print yet. */
export function unprinted(doc: Doc, section: Section): Doc["blocks"] {
  const used = new Set(doc.sections.flatMap((one) => one.entries.map((entry) => entry.block)));
  return doc.blocks.filter((block) => !used.has(block.name) && entryWord({ title: block.section }) === entryWord(section));
}

/** A comma list, but not the commas inside brackets: "C, STM32 (HAL, LL)" is two items. */
export const split = (text: string): string[] => text.split(/,(?![^(]*\))/).map((part) => part.trim()).filter(Boolean);
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Text as it prints: `**bold**`, `*italic*` and `[label](url)`; everything else is plain. */
export type Word = { text: string; as?: "b" | "i" | "u" };
export function rich(text: string): Word[] {
  const parts: Word[] = [];
  let at = 0;
  for (const found of text.matchAll(/\*\*(\S(?:.*?\S)?)\*\*|(?<![\w*])\*([^\s*](?:[^*]*[^\s*])?)\*(?![\w*])|\[([^\]]+)\]\((\S+?)\)/g)) {
    if (found.index > at) parts.push({ text: text.slice(at, found.index) });
    parts.push(found[1] ? { text: found[1], as: "b" } : found[2] ? { text: found[2], as: "i" } : { text: found[3], as: "u" });
    at = found.index + found[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
/** Where in the source text the `shown`th printed letter stands: the asterisks are not printed. */
export function sourceCaret(text: string, shown: number): number {
  let at = 0;
  for (let plain = 0; at < text.length && plain < shown; at++) if (text[at] !== "*") plain++;
  return at;
}

/** The words of a suggestion, each marked when the line does not have it yet. */
export function difference(old: string, next: string): { word: string; fresh: boolean }[] {
  const had = new Set(old.split(/\s+/));
  return next.split(/\s+/).map((word) => ({ word, fresh: !had.has(word) }));
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** The point of a finding; the whole of it goes in the tooltip. */
export function brief({ message }: Pick<Finding, "message">): string {
  const what = /^('[^']+') (?:is not in|has no evidence in) /.exec(message)?.[1];
  return what ? `${what} is not in your facts` : capital(message.split(/ \(["“]|(?<=[a-z)'”])[;.] /)[0]);
}
/** Findings the person can settle by saying that the line is true. */
export const UNKNOWN = new Set(["number", "tool", "untraced", "missing-fact", "ownership"]);

/** What a resume's place in the list says, when there is something to say. */
export const trouble = (card: Standing | undefined): string =>
  !card ? "" : card.problem ? "broken" : card.fits === false ? `${card.over} over` : (card.room ?? 0) > 3 ? `${card.room} free` : "";

/* ---- a job held against the page ---------------------------------------------------------------------------- */

export type Pile = "missing" | "bank" | "listed" | "shown";
/** What the person can do something about comes first. */
export const PILES: [Pile, string][] = [["bank", "True, but not on the page"], ["listed", "Only in a list"], ["missing", "Missing"], ["shown", "Shown in a line"]];
/** What a line with it adds to the fit, when that is a point or more. */
export const points = (gain = 0): string => (gain >= 0.005 ? `+${Math.round(gain * 100)}` : "");
const PILE: Partial<Record<State, Pile>> = { gap: "missing", doubt: "missing", unsaid: "missing", bank: "bank", listed: "listed", shown: "shown", either: "shown" };
/** What a job asks for, sorted by what there is to do about it, the most useful first; each term once, with the line that asked for it. */
export function piles(lines: Asked[]): Record<Pile, (Term & { asked: string })[]> {
  const found: Record<Pile, Map<string, Term & { asked: string }>> = { missing: new Map(), bank: new Map(), listed: new Map(), shown: new Map() };
  for (const line of lines) {
    for (const term of line.terms) {
      const pile = PILE[term.state];
      if (pile) found[pile].set(term.name, { ...term, asked: line.text });
    }
  }
  const sorted = ([pile, terms]: [string, Map<string, Term & { asked: string }>]) => [pile, [...terms.values()].sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0))];
  return Object.fromEntries(Object.entries(found).map(sorted));
}

const CLOSEST: [RegExp, string][] = [
  [/embedded|hardware|chip|fpga|firmware/i, "Embedded Software Engineer Intern"], [/quant|trading/i, "Quantitative Developer / Analyst Intern"],
  [/machine|\bml\b/i, "Machine Learning Engineer Intern"], [/\bai\b/i, "AI Engineer Intern"], [/systems|infra|devops|cloud/i, "DevOps / SRE Intern"], [/data/i, "Data Analyst Intern"],
];
/** The recruiter's list closest to what a resume is called. */
export const closestRole = (title: string, roles: string[]): string | undefined =>
  [...CLOSEST.filter(([pattern]) => pattern.test(title)).map(([, name]) => name), "Software Engineer (general) Intern", roles[0]].find((name) => roles.includes(name));

/* ---- every shared line against every resume ------------------------------------------------------------------- */

export type Cell = { names: string[]; entry: Entry; section: Section };
export type Block = { name: string; title: string; job: boolean; lines: Line[] };
export type Board = { docs: Record<string, { doc: Doc; entries: Record<string, Cell> }>; blocks: Block[] };
export function layBoard(docs: Doc[]): Board {
  const board: Board = { docs: {}, blocks: [] };
  const seen = new Set<string>();
  for (const doc of docs) {
    const entries: Record<string, Cell> = {};
    for (const section of doc.sections) {
      for (const entry of section.entries) {
        if (!entry.block) continue;
        entries[entry.block] = { names: entry.lines.filter((line) => line.on).map((line) => line.name), entry, section };
        if (seen.has(entry.block)) continue;
        seen.add(entry.block);
        board.blocks.push({ name: entry.block, title: entry.title, job: !isProject(section), lines: entry.lines });
      }
    }
    board.docs[doc.id] = { doc, entries };
  }
  board.blocks.sort((a, b) => Number(a.job) - Number(b.job));
  return board;
}
/** The step that prints a shared line in one more resume, or in one fewer; a sentence when it cannot be done. */
export function flipped(board: Board, id: string, block: string, line: string, on: boolean): Step | string {
  const { doc, entries } = board.docs[id];
  const cell = entries[block];
  const names = on ? [...(cell?.names ?? []), line] : (cell?.names ?? []).filter((name) => name !== line);
  if (!cell) {
    const section = doc.sections.find((one) => isProject(one) && !one.shared);
    return section ? { do: "insert", at: section.entries_at, index: section.entries.length, value: { use: block, lines: names } } : "That resume has no projects section.";
  }
  if (names.length) return { do: "set", at: cell.entry.chosen, value: names };
  return cell.section.entries.length > 1 ? { do: "remove", at: cell.entry.at } : "A section needs at least one.";
}

/* ---- the order of the sections --------------------------------------------------------------------------------- */

const known = (section: Section) => section.title.trim().toLowerCase();
/** The moves that put `doc`'s sections in the order `like` has them. A section only `doc` has keeps its place. */
export function sameOrder(like: Doc, doc: Doc): Step[] {
  const order = new Map(like.sections.map((section, i) => [known(section), i]));
  const now = doc.sections.map(known);
  const shared = now.filter((title) => order.has(title)).sort((a, b) => order.get(a)! - order.get(b)!);
  const wanted = now.map((title) => (order.has(title) ? shared.shift()! : title));
  const steps: Step[] = [];
  wanted.forEach((title, to) => {
    const from = now.indexOf(title, to);
    if (from === to) return;
    steps.push({ do: "move", at: [doc.id, "sections"], from, to });
    now.splice(to, 0, ...now.splice(from, 1));
  });
  return steps;
}

/** A name for a new shared line that no other line of its project has. */
export function freshName(lines: Line[]): string {
  const taken = new Set(lines.map((line) => line.name));
  let n = 1;
  while (taken.has(`line_${n}`)) n++;
  return `line_${n}`;
}
export const allLines = (doc: Doc): { entry: Entry | null; line: Line }[] => doc.sections.flatMap((section) => [
  ...section.entries.flatMap((entry) => [entry, ...entry.roles]).flatMap((entry) => entry.lines.map((line) => ({ entry, line }))),
  ...section.items.map((line) => ({ entry: null, line })),
]);
export type { Group };
