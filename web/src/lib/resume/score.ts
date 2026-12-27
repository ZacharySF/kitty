import type { Kit, Reading } from "./kit";
import type { Asked, Finding, Term } from "./types";

/**
 * How well a page fits a role or a posting, how well it is built, and what one more skill would add: the score of
 * kalebtkim/internships on the page as it is drawn. It is a judgement with a range; nothing links it to interviews.
 * Nothing leaves the computer.
 */
export type Bar = { name: string; /** From 0 to 1; null when there is nothing to judge. */ share: number | null; /** Empty when nothing is wrong. */ why: string };
export type Score = { value: number; low: number; high: number; /** What real resumes score beside it. */ beside: string; bars: Bar[] };
export type Fit = Score & { /** What is asked for, the most wanted first. */ lines: Asked[]; /** How many postings were counted; 0 for a single one. */ postings: number };
export type RoleRef = { id: string; name: string; field: string };
/** Something true about the person, and the project or job it is about. */
export type Fact = { id: string; about: string; text: string };
/** What is known beside the drawing: the facts, the part of the page each is about, and what a part is called. */
export type Known = { facts: Fact[]; home: (fact: string) => string | null; title: (key: string) => string | undefined };
const NOTHING: Known = { facts: [], home: () => null, title: () => undefined };

/** How many roles are offered at a time. */
const FEW = 5;
const percent = (share: number): string => `${Math.round(share * 100)}%`;
const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
const ref = (id: string, role: Kit.Role): RoleRef => ({ id, name: role.name, field: role.group });

function beside(kit: typeof Kit, real: { resumes: number; q: number[] } | undefined, value: number, where: string): string {
  return real ? `${capital(kit.beats(real.q, value))} of ${real.resumes} real resumes${where} score lower` : "";
}

const score = ({ kit, layout, scans }: Reading, roles: Record<string, Kit.Role>, id: string, posting: Kit.Posting | null) =>
  kit.scoreRole(layout, scans, roles, id, { posting, clarity: kit.clarity(kit.habits(layout)) });

/** A page against one role: the score, and what it would be with one more skill in the line recruiters read most. */
function judged(reading: Reading, role: Kit.Role, id: string, posting: Kit.Posting | null, title: Known["title"]) {
  const { kit } = reading;
  const scored = score(reading, { [id]: role }, id, posting);
  const { found, rel, relMargin, typical } = scored;
  const { score: value, low, high } = kit.overall(scored, { relevanceGate: relMargin });
  const field = posting ? posting.group : kit.roleField(role);

  const [read] = kit.mostRead(reading.layout, reading.scans, 1);
  const credit = kit.TUNE.FLOOR + (1 - kit.TUNE.FLOOR) * Math.max(0, ...(rel?.entries ?? []).map((entry) => entry.score));
  const gain = (one: Kit.Found): number => {
    const parts = one.parts.map((part) => ({ ...part, state: "shown" as const, lines: read ? [read.line] : [] }));
    const { credited, visible } = kit.totals(found.map((other) => (other === one ? { ...one, parts, covered: 1, present: 1, credit } : other)), reading.scans);
    const requirements = Math.min(1, credited * (posting ? 1 : kit.requirementsScale(field)));
    return kit.overall({ ...scored, requirements, visibility: visible }, { relevanceGate: relMargin }).score - value;
  };

  const called = (entry: Kit.Work): string => title(reading.partOf(entry.head[0]) ?? "") ?? reading.text(entry.head.slice(0, 1));
  const apart = (rel?.entries ?? []).filter((entry) => !entry.known || entry.score < 0.34).map(called);
  const messy = kit.habits(reading.layout).filter((one) => !one.ok).map((one) => said(one.bad));
  const whole: Score = {
    value, low, high, beside: beside(kit, kit.CALIBRATION.fit[field], value, " in this field"),
    bars: [
      { name: "Skills asked for", share: scored.requirements, why: posting ? "Of what the posting names, how much your lines show" : `Of the ${typical} skills a posting usually names, how much your lines show` },
      { name: "Seen in 20 seconds", share: scored.visibility, why: "Of the skills you show, how much a recruiter notices in the usual 20 seconds" },
      { name: "Work of this kind", share: scored.relevance, why: apart.length ? `About something else: ${apart.join("; ")}` : "All of your jobs and projects are about it" },
      { name: "Clean layout", share: scored.clarity, why: messy.join("; ") },
    ],
  };
  return { whole, found, gain };
}

/** What proves a skill: rather a project that is on the page, rather one that had it as a tool, and rather what was done there than the tool's name. */
function proven({ kit }: Reading, name: string, { facts, home }: Known): Fact | undefined {
  const found = facts.filter((fact) => kit.skillFind(name).test(fact.text));
  const tools = new Set(found.map((fact) => fact.id).filter((id) => !id.includes(".")));
  const rank = ({ id }: Fact) => (home(id) ? 0 : 4) + (tools.has(id.split(".")[0]) ? 0 : 2) + (tools.has(id) ? 1 : 0);
  return found.sort((a, b) => rank(a) - rank(b))[0];
}
/** The row of the skills section that names something. */
const row = (reading: Reading, lines: number[]): string | null => lines.map((line) => reading.partOf(line)).find((key) => key && /\.g\d+$/.test(key)) ?? null;

/** Against what the postings of one kind of job ask for. */
export function fitRole(reading: Reading, id: string, known: Known = NOTHING): Fit {
  const { kit } = reading;
  const { whole, found, gain } = judged(reading, kit.LISTED_ROLES[id], id, null, known.title);
  const postings = kit.askedOf(id)!.n;
  const term = (one: Kit.Found): Term => {
    const { name, state, lines, at } = one.parts[0];
    const { share } = one;
    if (state === "shown") return { name, state, where: reading.text(lines), share };
    if (state === "listed") return { name, state, where: "", share, gain: gain(one), key: row(reading, at ?? []) };
    const proof = proven(reading, name, known);
    return proof ? { name, state: "bank", where: `${proof.about}: ${proof.text}`, share, gain: gain(one), key: known.home(proof.id) } : { name, state: "gap", where: "", share };
  };
  return { ...whole, postings, lines: [...found].sort((a, b) => b.share - a.share).map((one) => ({ text: `${one.share}% of ${postings} postings`, terms: [term(one)] })) };
}

/**
 * Against one posting, which the server read line by line (`match`): its lines, with what each skill to show would add.
 * Null when it names no skill this score knows.
 */
export function fitPosting(reading: Reading, asked: Asked[], job: { title: string; company: string }, known: Known = NOTHING): Fit | null {
  const { kit, layout } = reading;
  const text = asked.map((line) => line.text).join("\n");
  const names = (lines: Asked[]) => Object.keys(kit.SKILLS).filter((name) => lines.some((line) => kit.skillFind(name).test(line.text) || line.terms.some((term) => term.name === name)));
  // Elsewhere in a posting only a line that names a tool is about the work; the rest is about the company.
  const soft = asked.filter((line) => line.want === "preferred" || (line.want === "other" && line.terms.length));
  const posting = kit.verify({
    ...job, level: /\bintern|\bco-?op\b/i.test(job.title) ? "internship" : "full-time",
    required: names(asked.filter((line) => line.want === "must")), preferred: names(soft),
    majors: Object.keys(kit.MAJORS).filter((name) => kit.MAJORS[name].test(text)),
  }, text);
  if (!posting.required.length && !posting.preferred.length) return null;
  const { whole, found, gain } = judged(reading, kit.postingRole(posting), "posting", posting, known.title);

  const same = (name: string) => found.find((one) => one.say === name || kit.skillFind(one.say).test(`${name},`));
  const enriched = (term: Term): Term => {
    if (term.state !== "bank" && term.state !== "listed") return term;
    const one = same(term.name);
    const told = { ...term, gain: one && one.parts[0].state !== "shown" ? gain(one) : undefined };
    if (term.state === "listed") return { ...told, key: row(reading, layout.lines.flatMap((line, i) => (line.text.toLowerCase().includes(term.name.toLowerCase()) ? [i] : []))) };
    // The server names the entry of the facts first: "gauge: Tide Gauge".
    const [entry, about] = term.where.split(/: (.*)/s);
    const proof = (one && proven(reading, one.parts[0].name, known)) ?? known.facts.find((fact) => fact.id.startsWith(`${entry}.`) && fact.text.toLowerCase().includes(term.name.toLowerCase()));
    return { ...told, where: proof ? `${proof.about}: ${proof.text}` : about, key: known.home(proof?.id ?? entry) };
  };
  return { ...whole, postings: 0, lines: asked.map((line) => ({ ...line, terms: line.terms.map(enriched) })) };
}

/** The roles somebody means while typing, best first. */
export const rolesNamed = (kit: typeof Kit, typed: string): RoleRef[] =>
  kit.matches(typed, kit.LISTED_ROLES, "intern").slice(0, FEW).map(({ key, role }) => ref(key, role));

/** The internships this page fits best. Hundreds are scored, so it stops for what else there is to do, and for good when `going` says no. */
export async function bestRoles(reading: Reading, going: () => boolean): Promise<(RoleRef & { value: number })[]> {
  const { kit } = reading;
  const found: (RoleRef & { value: number })[] = [];
  let since = performance.now();
  for (const [id, role] of Object.entries(kit.LISTED_ROLES)) {
    if (role.level !== "intern") continue;
    const scored = score(reading, kit.LISTED_ROLES, id, null);
    found.push({ ...ref(id, role), value: kit.overall(scored, { relevanceGate: scored.relMargin }).score });
    if (performance.now() - since < 10) continue;
    await new Promise((done) => setTimeout(done));
    if (!going()) return [];
    since = performance.now();
  }
  return found.filter((role) => role.value > 0).sort((a, b) => b.value - a.value).slice(0, FEW);
}

/** Habits only some recruiters mind. */
const MINOR = new Set(["summary", "coursework", "percentages", "gpa"]);
/** How lines open is checked word by word already (lint.py). */
const ELSEWHERE = new Set(["voice"]);

/** How well the page is built, whatever the job. */
export function quality(reading: Reading, title: Known["title"] = NOTHING.title): Score & { findings: Finding[] } {
  const { kit } = reading;
  const { score: value, low, high, parts, checks, layoutChecks } = kit.quality(reading.layout);
  const { resumes, q } = kit.CALIBRATION.quality;
  const failed = [...checks, ...layoutChecks].filter((one) => !one.ok);
  const why = (...ids: string[]) => failed.filter((one) => ids.includes(one.id)).map((one) => said(one.bad)).join("; ");
  return {
    value, low, high, beside: beside(kit, { resumes, q }, value, ""),
    bars: [
      { name: "Numbers and verbs", share: parts.impact, why: why("impact", "voice") },
      { name: "Tools named", share: parts.specificity, why: why("tools") },
      { name: "Layout", share: parts.layout, why: why(...layoutChecks.map((one) => one.id)) },
      { name: "The basics", share: parts.completeness, why: why("complete") },
      { name: "Length", share: parts.length, why: why("length") },
    ],
    findings: failed.filter((one) => !ELSEWHERE.has(one.id)).map((one) => {
      const key = reading.partOf(one.lines[0]); // the first place to do it
      const where = key && title(key);
      return { rule: one.id, level: MINOR.has(one.id) ? "info" : "warn", where: where || "Whole page", message: said(one.bad), key: where ? key : null };
    }),
  };
}
/** Its wording with rika!'s word for a bullet. */
const said = (text: string): string => text.replaceAll("bullet", "line");
