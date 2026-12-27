import { brief, piles, PILES, points } from "./parts.ts";
import type { Fit, Score } from "./score";
import type { Asked, Finding, Term } from "./types";

type Row = { name: string; text: string; gain: string; key: string | null };
/** What the Match tab says about a resume, as the server prints it (core/resume/feedback.py). A row with a `key` gets a number there on the page. */
export type Feedback = { heading: string; said: string; scores: ({ name: string } & Score)[]; todo: { title: string; rows: Row[] }[]; rest: { title: string; text: string }[] };

type Given = { heading: string; said: string; fit: Fit | null; built: Score; lines: Asked[]; eligibility: string[]; found: Finding[] };
export function feedback({ heading, said, fit, built, lines, eligibility, found }: Given): Feedback {
  const { bank, listed, missing, shown } = piles(lines);
  const title = Object.fromEntries(PILES);
  const todo = (terms: Term[]): Row[] => terms.map(({ name, state, where, gain, key }) => ({ name, text: state === "bank" ? where : "", gain: points(gain), key: key ?? null }));
  const fixes = (level: Finding["level"]): Row[] => found.filter((one) => one.level === level).map((one) => ({ name: one.where, text: brief(one), gain: "", key: one.key }));
  const named = (terms: Term[]): string => terms.map(({ name, share }) => (share === undefined ? name : `${name} ${share}%`)).join(", ");
  const score = (name: string, { value, low, high, beside, bars }: Score) => ({ name, value, low, high, beside, bars });
  return {
    heading, said,
    scores: [...(fit ? [score("Fit", fit)] : []), score("Quality", built)],
    todo: [
      { title: title.bank, rows: todo(bank) }, { title: title.listed, rows: todo(listed) },
      { title: "Fix", rows: fixes("error") }, { title: "Worth a look", rows: fixes("warn") },
    ].filter((part) => part.rows.length),
    rest: [{ title: title.missing, text: named(missing) }, { title: title.shown, text: named(shown) }, { title: "Do you qualify?", text: eligibility.join("\n") }].filter((part) => part.text),
  };
}
