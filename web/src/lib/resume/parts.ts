import type { Asked, At, Doc, Entry, Finding, Line, Section, State, Step, Term } from "./types";

/** The same address always gives the same text, so it can name a part. */
export const addressed = (at: At): string => JSON.stringify(at);
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const titled = (id: string): string => id.replace(/\.yaml$/, "").replaceAll("_", " ");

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

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** The point of a finding; the whole of it goes in the tooltip. */
export function brief({ message }: Pick<Finding, "message">): string {
  const what = /^('[^']+') (?:is not in|has no evidence in) /.exec(message)?.[1];
  return what ? `${what} is not in your facts` : capital(message.split(/ \(["“]|(?<=[a-z)'”])[;.] /)[0]);
}
/** Findings the person can settle by saying that the line is true. */
export const UNKNOWN = new Set(["number", "tool", "untraced", "missing-fact", "ownership"]);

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
