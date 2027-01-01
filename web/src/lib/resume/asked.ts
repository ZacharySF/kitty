import type { Bit, Lit } from "./bits.ts";
import { capital, freshName, isProject } from "./parts.ts";
import type { Asked, Doc, Entry, Step } from "./types";

/** What a job asks for: the words the sheet has, as it writes them, and the ones it does not have. */
export type Words = { there: string[]; missing: string[] };
/** How many words are shown beside the sheet at most: what the job must have comes first. */
const MOST = 10;
const ORDER = { must: 0, other: 1, preferred: 2 };

/** `out`: what the person said the posting does not ask for. */
export function wordsOf(lines: Asked[], out: string[] = []): Words {
  const there = new Set<string>();
  const missing = new Set<string>();
  const named = [...lines].sort((a, b) => ORDER[a.want ?? "must"] - ORDER[b.want ?? "must"]).flatMap((line) => line.terms).filter((term) => !out.includes(term.name));
  for (const { name, state, said } of named) {
    if (said?.length) for (const one of said) there.add(one);
    else if (["gap", "bank", "doubt", "unsaid"].includes(state)) missing.add(name);
  }
  return { there: [...there], missing: [...missing].slice(0, MOST) };
}

/** When the `n`th word lights up. */
export const late = (n: number): number => 200 + n * 90;
/** Where these words stand: for each bit the letters to light up, one after the other down the page. */
export function found(list: Bit[], words: string[]): Map<number, Lit[]> {
  const places = new Map<number, Lit[]>();
  let n = 0;
  if (!words.length) return places;
  const longest = [...words].sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_+#°²/.-])(?:${longest.join("|")})(?![\\p{L}\\p{N}_+#])`, "gu");
  list.forEach((bit, i) => {
    if (["name", "contact", "section", "url", "label"].includes(bit.kind)) return;
    const ranges = [...bit.shows.matchAll(pattern)].map((one): Lit => [one.index, one.index + one[0].length, late(n++)]);
    if (ranges.length) places.set(i, ranges);
  });
  return places;
}

const low = (text: string) => text.toLowerCase();
/**
 * The person used `word` and says where or how. The name of a project or a job alone puts the word among its tools;
 * anything more becomes a line there, with the word at its end when they left it out.
 */
export function used(doc: Doc, word: string, answer: string): { steps: Step[]; at: Step["at"] } | null {
  const said = answer.trim().replace(/\s+/g, " ");
  const entries = doc.sections.flatMap((section) => section.entries);
  const names = (entry: Entry) => [entry.title, entry.values.org].filter(Boolean).map(low);
  const named = entries.find((entry) => names(entry).some((name) => name.includes(low(said))));
  if (named) return { steps: [{ do: "set", at: named.fields.tags, value: [...named.values.tags, word] }], at: named.fields.tags };
  const open = entries.filter((entry) => entry.lines.length || !entry.block);
  const home = open.find((entry) => names(entry).some((name) => low(said).includes(name)))
    ?? doc.sections.find((section) => isProject(section))?.entries.find((entry) => open.includes(entry)) ?? open[0];
  if (!home) return null;
  const value = { text: capital(low(said).includes(low(word)) ? said : `${said} (${word})`), from: [] as string[] };
  if (!home.block) return { steps: [{ do: "insert", at: home.bullets, index: home.lines.length, value }], at: [...home.bullets, home.lines.length, "text"] };
  const name = freshName(home.lines);
  const row = home.lines[0].whole.slice(0, -1);
  return { steps: [{ do: "insert", at: row, index: name, value }, { do: "set", at: home.chosen, value: [...home.lines.filter((line) => line.on).map((line) => line.name), name] }], at: [...row, name, "text"] };
}
