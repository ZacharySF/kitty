import { brief, piles, PILES, points } from "./parts.ts";
import type { Fit, Quality, Score, Todo } from "./score";
import type { Asked, Finding, Term } from "./types";

type Row = { name: string; text: string; gain: string; key: string | null };
/**
 * What the review says about a resume, as the server prints it (core/resume/feedback.py). A row with a `key` gets a number
 * there on the page. `heat`: where simulated recruiters look, a PNG for each page.
 */
export type Feedback = { heading: string; said: string; brief: string[]; scores: ({ name: string } & Score)[]; todo: { title: string; rows: Row[] }[]; rest: { title: string; text: string }[]; heat: string[] };

type Given = { heading: string; said: string; fit: Fit | null; built: Quality; lines: Asked[]; eligibility: string[]; found: Finding[]; first: Todo[]; heat: string[] };
export function feedback({ heading, said, fit, built, lines, eligibility, found, first, heat }: Given): Feedback {
  const { bank, listed, missing, shown } = piles(lines);
  const title = Object.fromEntries(PILES);
  const fixes = (level: Finding["level"]): Row[] => found.filter((one) => one.level === level).map((one) => ({ name: one.key ? one.where : "Whole page", text: brief(one), gain: "", key: one.key }));
  const named = (terms: Term[], beside = ({ share }: Term) => (share === undefined ? "" : `${share}%`)): string => terms.map((term) => `${term.name} ${beside(term)}`.trim()).join(", ");
  const score = (name: string, { value, low, high, beside, bars }: Score) => ({ name, value, low, high, beside, bars });
  const apart = (fit?.work ?? []).filter((one) => one.about !== "yes");
  return {
    heading, said, brief: fit?.brief ?? [], heat,
    scores: [...(fit ? [score("Fit", fit)] : []), score("Quality", built)],
    todo: [
      { title: "Do these first", rows: first.map((one) => ({ name: one.title, text: one.why, gain: points(one.gain), key: one.key })) },
      { title: title.bank, rows: bank.map(({ name, where, gain, key }) => ({ name, text: where, gain: points(gain), key: key ?? null })) },
      { title: "Your work", rows: apart.map((one) => ({ name: one.name, text: one.why, gain: "", key: one.key })) },
      { title: "Fix", rows: fixes("error") }, { title: "Worth a look", rows: fixes("warn") },
    ].filter((part) => part.rows.length),
    rest: [
      { title: title.listed, text: named(listed, (term) => points(term.gain)) }, { title: title.missing, text: named(missing) }, { title: title.shown, text: named(shown) }, { title: "Your degree", text: fit?.degree.said ?? "" },
      { title: "Do you qualify?", text: eligibility.join("\n") }, { title: "Good", text: built.good.join(". ") },
    ].filter((part) => part.text),
  };
}
