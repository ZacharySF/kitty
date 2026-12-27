import { LONG, QUICK, SECONDS, type Kit, type Reading } from "./kit.ts";
import { capital } from "./parts.ts";
import type { Asked, Finding, Term } from "./types";

/**
 * How well a page fits a role or a posting, how well it is built, and what to do about it: the review of
 * kalebtkim/internships on the page as it is drawn. It is a judgement with a range; nothing links it to interviews.
 * Nothing leaves the computer.
 */
export type Bar = { name: string; /** From 0 to 1; null when there is nothing to judge. */ share: number | null; /** Empty when nothing is wrong. */ why: string };
export type Score = { value: number; low: number; high: number; /** What real resumes score beside it. */ beside: string; bars: Bar[] };
/** One thing to do. `gain`: what the fit gains by it. `key`: the part of the resume to do it in. */
export type Todo = { title: string; why: string; gain?: number; key: string | null };
/** One job or project, and how much of it is about the role; `unsaid` when nothing in it says what it is about. */
export type Work = { name: string; about: "yes" | "partly" | "no" | "unsaid"; why: string; key: string | null };
export type Involved = { jobs: string[]; school: string; tasks: string[] };
export type Fit = Score & {
  /** What is asked for, the most wanted first. */
  lines: Asked[];
  /** How many postings were counted; 0 for a single one. */
  postings: number;
  /** What was counted, and when, and at how many employers; empty for a single posting. */
  from: string;
  employers: number;
  /** Of the skills that count, how many a recruiter notices in a first look, in the usual time and in a long one. */
  skim: { quick: number; usual: number; long: number };
  /** Of what is asked for, how much is anywhere on the page, where a program that searches it looks, and how much in a line. */
  onPage: number;
  inLines: number;
  /** The whole of it in a few sentences. */
  brief: string[];
  todo: Todo[];
  work: Work[];
  /** The lines most recruiters read first. */
  read: { text: string; key: string | null }[];
  degree: { fits: Kit.Degree["state"]; said: string };
  /** What they name that no resume can change. */
  eligibility: string[];
  /** What the people who do this work say it is (O*NET). */
  involves: Involved | null;
  /** What the index of kalebtkim/internships calls this kind of job; empty for a posting. */
  search: string;
  /** The skills a posting requires and the ones it prefers. */
  asks: { required: string[]; preferred: string[] };
};
export type Quality = Score & { findings: Finding[]; /** What is right with it. */ good: string[] };
export type Level = Kit.Role["level"];
export type RoleRef = { id: string; name: string; field: string };
/** Something true about the person, and the project or job it is about. */
export type Fact = { id: string; about: string; text: string };
/** What is known beside the drawing: the facts, the part of the page each is about, and what a part is called. */
export type Known = { facts: Fact[]; home: (fact: string) => string | null; title: (key: string) => string | undefined };
const NOTHING: Known = { facts: [], home: () => null, title: () => undefined };

/** How many roles are offered while somebody types, and how many of the most-read lines are named. */
const FEW = 8;
const FIRST = 2;
const percent = (share: number): string => `${Math.round(share * 100)}%`;
/** Its wording with rika!'s word for a bullet; "he" is the recruiter whose videos the habits come from. */
const said = (text: string): string => text.replaceAll("bullet", "line").replaceAll("Bullet", "Line").replace(/^He (?=wants|says|skips)/, "One recruiter ").replace("and he assumes", "and a recruiter assumes");
const listed = (names: string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

function beside(kit: typeof Kit, real: { resumes: number; q: number[] } | undefined, value: number, where: string): string {
  return real ? `${capital(kit.beats(real.q, value))} of ${real.resumes} real resumes${where} score lower` : "";
}

const scored = (reading: Reading, roles: Record<string, Kit.Role>, id: string, posting: Kit.Posting | null) =>
  reading.kit.scoreRole(reading.layout, reading.scans(), roles, id, { posting, clarity: reading.kit.clarity(reading.kit.habits(reading.layout)) });

/** What proves a skill: rather a project that is on the page, rather one that had it as a tool, and rather what was done there than the tool's name. */
function proven({ kit }: Reading, name: string, { facts, home }: Known): Fact | undefined {
  const found = facts.filter((fact) => kit.skillFind(name).test(fact.text));
  const tools = new Set(found.map((fact) => fact.id).filter((id) => !id.includes(".")));
  const rank = ({ id }: Fact) => (home(id) ? 0 : 4) + (tools.has(id.split(".")[0]) ? 0 : 2) + (tools.has(id) ? 1 : 0);
  return found.sort((a, b) => rank(a) - rank(b))[0];
}
/** The row of the skills section that names something. */
const row = (reading: Reading, lines: number[]): string | null => lines.map((line) => reading.partOf(line)).find((key) => key && /\.g\d+$/.test(key)) ?? null;

const ABOUT: [number, Work["about"]][] = [[0.67, "yes"], [0.34, "partly"], [0, "no"]];

/** The degree they name against the one on the page. */
function schooling(kit: typeof Kit, reading: Reading, asked: Kit.AskedOf, posting: boolean): Fit["degree"] {
  const { state, hit } = kit.degreeFit(reading.layout, asked);
  if (state === null) return { fits: state, said: "" };
  const majors = asked.majors.slice(0, 4).map(([name, share]) => (posting ? name : `${name} ${share}%`)).join(", ");
  const verdict = { match: `Your degree is one they name: ${hit.join(", ")}.`, other: "Your degree is not one they name most. Show the match in a line.", none: "No education section found." }[state];
  const bachelors = !posting && asked.degrees[0] ? ` ${asked.degrees[0]}% of those that name a degree ask for a bachelor's.` : "";
  return { fits: state, said: `${verdict}${majors ? ` ${posting ? "It names" : "Most named"}: ${majors}.` : ""}${bachelors}` };
}

/** What O*NET says the work is. */
function involved(kit: typeof Kit, id: string): Involved | null {
  const work = kit.WORK[kit.WORK_ID[id]];
  if (!work) return null;
  const [jobs, , school, tasks] = work;
  return { jobs, tasks, school: school ? `${school[0]} (${school[1]}%); ${school[2]}% have a bachelor's or more` : "" };
}

/** A page against one role: the score, what it would be with one more skill in the line recruiters read most, and what to do. */
function judged(reading: Reading, roles: Record<string, Kit.Role>, id: string, posting: Kit.Posting | null, known: Known) {
  const { kit, layout } = reading;
  const score = scored(reading, roles, id, posting);
  const { found, a: asked, rel, relMargin, typical } = score;
  const range = kit.overall(score, { relevanceGate: relMargin });
  const field = posting ? posting.group : kit.roleField(roles[id]);
  const works = rel?.entries ?? [];

  const [first] = kit.mostRead(layout, reading.scans(), 1);
  const credit = kit.TUNE.FLOOR + (1 - kit.TUNE.FLOOR) * Math.max(0, ...works.map((entry) => entry.score));
  /** The fit with these skills shown there. */
  const shown = (ones: Kit.Found[]): number => {
    const put = (one: Kit.Found): Kit.Found => ({ ...one, parts: one.parts.map((part) => ({ ...part, state: "shown" as const, lines: first ? [first.line] : [] })), covered: 1, present: 1, credit });
    const { credited, visible } = kit.totals(found.map((one) => (ones.includes(one) ? put(one) : one)), reading.scans());
    return kit.overall({ ...score, requirements: Math.min(1, credited * (posting ? 1 : kit.requirementsScale(field))), visibility: visible }, { relevanceGate: relMargin }).score;
  };
  const gain = (one: Kit.Found): number => shown([one]) - range.score;

  // `totals` leaves how many notice each skill on the skills, so the usual time comes last.
  const [quick, long, usual] = [QUICK, LONG, SECONDS].map((seconds) => kit.totals(found, reading.scans(seconds)).visible);

  const called = (entry: Kit.Work): string => (entry.head.length ? known.title(reading.partOf(entry.head[0]) ?? "") ?? reading.text(entry.head) : "Lines without a title");
  const work: Work[] = works.map((entry) => ({
    name: called(entry), key: reading.partOf(entry.head[0] ?? entry.body[0]),
    about: entry.known ? ABOUT.find(([from]) => entry.score >= from)![1] : "unsaid",
    why: entry.known
      ? [entry.title === true && "Its title fits.", entry.title === false && "Its title does not.", `${percent(entry.lines)} of its lines name a skill of the field.`].filter(Boolean).join(" ")
      : "Nothing in it says what field it is in. Name the tools or the field.",
  }));

  const gaps = found.filter((one) => one.covered < 1).sort((a, b) => b.share - a.share);
  const proof = new Map(gaps.map((one) => [one, proven(reading, one.parts[0].name, known)]));
  // With facts to go by, a skill none of them proves is nothing to do: it stands among what is missing.
  const doable = known.facts.length ? gaps.filter((one) => one.parts[0].state === "listed" || proof.get(one)) : gaps;
  const [habits, { checks }] = [kit.habits(layout), kit.quality(layout)];
  const [bad, failed] = [habits, checks].map((all) => all.filter((one) => !one.ok));
  const actions = kit.topActions({
    gaps: doable, points: (one) => kit.worth(found, one), entries: works, habits: bad, checks: failed, degree: kit.degreeFit(layout, asked),
    text: (head) => called(works.find((entry) => entry.head === head)!),
  });
  const skill = (key: string) => doable.find((one) => key === `skill:${one.say}`)!;
  const todo: Todo[] = actions.map(({ kind, key, title, why, lines }) => {
    if (kind === "skill") {
      const one = skill(key);
      const [fact, { state, at }] = [proof.get(one), one.parts[0]];
      const list = row(reading, at ?? []);
      const now = state === "missing" ? "" : list ? "Only in your skills list. " : "Only in a title. ";
      return { title: `Show ${one.say} in a line`, why: fact ? `${now}${fact.about}: ${fact.text}` : now ? `${now}Use it under the job or project where you did it.` : said(why), gain: gain(one), key: (fact && known.home(fact.id)) ?? list };
    }
    return { title: said(title), why: said(why), key: kind === "work" ? work[Number(key.split(":")[1])].key : reading.partOf(lines?.[0]) };
  });

  const off = work.filter((one) => one.about !== "yes").length;
  const only = gaps.filter((one) => one.parts[0].state === "listed").length;
  const brief = kit.resumeBrief({ fit: range, parts: score, quick, usual, seconds: { quick: QUICK, usual: SECONDS }, gaps: gaps.length, listed: only, offTopic: off, entries: work.length, actions: [] }).lines.map(said);
  const top = actions.filter((one) => one.kind === "skill").map((one) => skill(one.key));
  const then = top.length ? shown(top) : 0;
  if (percent(then) > percent(range.score) || then - range.score >= 0.005) {
    const at = brief.findIndex((line) => line.includes("missing or only in a skills list"));
    brief[at] += ` Showing ${listed(top.map((one) => one.say))} in ${top.length === 1 ? "a line" : "lines"} takes the fit from ${percent(range.score)} to about ${percent(then)}.`;
  }

  const those = (...kinds: Work["about"][]): string => work.filter((one) => kinds.includes(one.about)).map((one) => one.name).join("; ");
  const [little, partly] = [those("no", "unsaid"), those("partly")];
  const messy = bad.map((one) => said(one.bad));
  const whole: Omit<Fit, "lines" | "postings" | "from" | "employers" | "asks" | "search"> = {
    value: range.score, low: range.low, high: range.high, beside: beside(kit, kit.CALIBRATION.fit[field], range.score, " in this field"),
    bars: [
      { name: "Requirements", share: score.requirements, why: `${posting ? "Of what the posting names" : `Of the ${typical} skills a posting usually names`}, how much your lines show. A program that searches the whole page finds ${percent(score.listed ?? 0)} of the list; ${percent(score.bullets)} is in a line.` },
      { name: "Visibility", share: score.visibility, why: `Of the skills you show, how much a recruiter notices in the usual ${SECONDS} seconds.` },
      { name: "Relevance", share: score.relevance, why: [little && `Little about this role: ${little}`, partly && `Partly: ${partly}`].filter(Boolean).join(". ") || "All of your jobs and projects are about it" },
      { name: "Clarity", share: score.clarity, why: messy.join("; ") },
      { name: "Skim score", share: quick, why: `What a recruiter notices in a first look of ${QUICK} seconds. In ${SECONDS} seconds ${percent(usual)}, in ${LONG} seconds ${percent(long)}. It is not part of the fit.` },
    ],
    skim: { quick, usual, long }, onPage: score.listed ?? 0, inLines: score.bullets, brief, todo, work,
    read: [...new Set(kit.mostRead(layout, reading.scans(), 4 * FIRST).map((one) => reading.partOf(one.line)))].slice(0, FIRST).map((key) => ({ key, text: key ? reading.text(reading.rows[key]).replace(/^[•◦▪●○‣∙·*–—-]\s*/, "") : "" })),
    degree: schooling(kit, reading, asked, posting !== null),
    eligibility: posting ? [] : [[asked.citizen, "U.S. citizenship or export control"], [asked.clearance, "a security clearance"]].filter(([share]) => Number(share) >= 15).map(([share, what]) => `${share}% of the postings mention ${what}`),
    involves: involved(kit, id),
  };
  return { whole, found, gain, proof };
}

/** Against what the postings of one kind of job ask for. */
export function fitRole(reading: Reading, id: string, known: Known = NOTHING): Fit {
  const { kit } = reading;
  const { whole, found, gain, proof } = judged(reading, kit.LISTED_ROLES, id, null, known);
  const { n, employers, pooled } = kit.askedOf(id)!;
  const term = (one: Kit.Found): Term => {
    const { name, state, lines, at } = one.parts[0];
    const { share, seen } = one;
    if (state === "shown") return { name, state, where: reading.text(lines), share, seen, key: reading.partOf(lines[0]) };
    const fact = proof.get(one);
    if (state === "listed") return { name, state, where: "", share, gain: gain(one), key: row(reading, at ?? []) ?? (fact ? known.home(fact.id) : null) };
    return fact ? { name, state: "bank", where: `${fact.about}: ${fact.text}`, share, gain: gain(one), key: known.home(fact.id) } : { name, state: "gap", where: "", share };
  };
  const kind = pooled ? "" : kit.LISTED_ROLES[id].level === "intern" ? "internship " : "full-time ";
  const counted = new Date(`${kit.BUILT}T12:00`).toLocaleDateString("en", { month: "long", year: "numeric" });
  return {
    ...whole, postings: n, asks: { required: [], preferred: [] }, search: kit.LISTED_ROLES[id].search ?? "",
    from: `${n.toLocaleString("en")} ${kind}postings, ${counted}`, employers,
    lines: [...found].sort((a, b) => b.share - a.share).map((one) => ({ text: `${one.share}% of ${n} postings`, terms: [term(one)] })),
  };
}

/**
 * Against one posting, which the server read line by line (`match`): its lines, with what each skill to show would add.
 * `without` are skills it does not really ask for. Null when it names no skill this score knows.
 */
export function fitPosting(reading: Reading, asked: Asked[], job: { title: string; company: string }, known: Known = NOTHING, without: string[] = []): Fit | null {
  const { kit, layout } = reading;
  const text = asked.map((line) => line.text).join("\n");
  const names = (lines: Asked[]) => Object.keys(kit.SKILLS).filter((name) => !without.includes(name) && lines.some((line) => kit.skillFind(name).test(line.text) || line.terms.some((term) => term.name === name)));
  // Elsewhere in a posting only a line that names a tool is about the work; the rest is about the company.
  const soft = asked.filter((line) => line.want === "preferred" || (line.want === "other" && line.terms.length));
  const posting = kit.verify({
    ...job, level: /\bintern|\bco-?op\b/i.test(job.title) ? "internship" : "full-time",
    required: names(asked.filter((line) => line.want === "must")), preferred: names(soft),
    majors: Object.keys(kit.MAJORS).filter((name) => kit.MAJORS[name].test(text)),
  }, text);
  if (!posting.required.length && !posting.preferred.length) return null;
  const { whole, found, gain, proof } = judged(reading, { posting: kit.postingRole(posting) }, "posting", posting, known);

  const same = (name: string) => found.find((one) => one.say === name || kit.skillFind(one.say).test(`${name},`));
  const enriched = (term: Term): Term => {
    const one = same(term.name);
    const part = one?.parts[0];
    if (term.state !== "bank" && term.state !== "listed") return part?.state === "shown" ? { ...term, seen: one!.seen, key: reading.partOf(part.lines[0]) } : term;
    const told = { ...term, gain: one && part!.state !== "shown" ? gain(one) : undefined };
    if (term.state === "listed") return { ...told, key: row(reading, layout.lines.flatMap((line, i) => (line.text.toLowerCase().includes(term.name.toLowerCase()) ? [i] : []))) };
    // The server names the entry of the facts first: "gauge: Tide Gauge".
    const [entry, about] = term.where.split(/: (.*)/s);
    const fact = (one && proof.get(one)) ?? known.facts.find((fact) => fact.id.startsWith(`${entry}.`) && fact.text.toLowerCase().includes(term.name.toLowerCase()));
    return { ...told, where: fact ? `${fact.about}: ${fact.text}` : about, key: known.home(fact?.id ?? entry) };
  };
  const wanted = (term: Term) => !without.some((name) => name === term.name || kit.skillFind(name).test(`${term.name},`));
  return {
    ...whole, postings: 0, from: "", employers: 0, search: "", asks: { required: posting.required, preferred: posting.preferred },
    lines: asked.map((line) => ({ ...line, terms: line.terms.filter(wanted).map(enriched) })),
  };
}

/* ---- choosing a role ---- */

const placed = (kit: typeof Kit, id: string, role: Kit.Role): RoleRef => {
  const kind = kit.subgroup(role);
  return { id, name: role.name, field: kind === "Other" ? role.group : `${role.group}, ${kind}` };
};
const ofLevel = (kit: typeof Kit, level: Level): [string, Kit.Role][] => Object.entries(kit.LISTED_ROLES).filter(([, role]) => role.level === level);

/** The roles somebody means while typing, best first. */
export const rolesNamed = (kit: typeof Kit, typed: string, level: Level): RoleRef[] =>
  kit.matches(typed, kit.LISTED_ROLES, level).slice(0, FEW).map(({ key, role }) => placed(kit, key, role));

function grouped(roles: [string, Kit.Role][], by: (role: Kit.Role) => string): [string, [string, Kit.Role][]][] {
  const groups = new Map<string, [string, Kit.Role][]>();
  for (const one of roles) {
    const name = by(one[1]);
    const group = groups.get(name);
    if (group) group.push(one);
    else groups.set(name, [one]);
  }
  return [...groups];
}
export type Field = { name: string; kinds: { name: string; roles: RoleRef[] }[] };
/** Every role under its field and its kind. */
export function browse(kit: typeof Kit, level: Level): Field[] {
  return grouped(ofLevel(kit, level), (role) => role.group).map(([name, roles]) => {
    const order = kit.subgroups(name);
    const kinds = grouped(roles, kit.subgroup).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
    return { name, kinds: kinds.map(([kind, own]) => ({ name: kind, roles: own.map(([id, role]) => ({ id, name: role.name, field: name })) })) };
  });
}

/** Every role of a level, the ones this page fits best first. It stops for what else there is to do, and for good when `going` says no. */
export async function rolesByFit(reading: Reading, level: Level, going: () => boolean): Promise<(RoleRef & { value: number })[]> {
  const { kit } = reading;
  const found: (RoleRef & { value: number })[] = [];
  let since = performance.now();
  for (const [id, role] of ofLevel(kit, level)) {
    const score = scored(reading, kit.LISTED_ROLES, id, null);
    found.push({ ...placed(kit, id, role), value: kit.overall(score, { relevanceGate: score.relMargin }).score });
    if (performance.now() - since < 10) continue;
    await new Promise((done) => setTimeout(done));
    if (!going()) return [];
    since = performance.now();
  }
  return going() ? found.sort((a, b) => b.value - a.value) : [];
}

/** What the usual names of a resume mean among the roles, the most particular first. */
const CALLED: [RegExp, string][] = [
  [/verif/i, "i-verification"], [/fpga/i, "i-fpga"], [/chip|asic|silicon|\brtl\b|vlsi|\b[cg]pu\b|computer arch/i, "i-rtl"], [/embedded|firmware/i, "embedded"], [/quant|trading/i, "quant"],
  [/machine learning|\bml\b/i, "ml"], [/\bai\b/i, "ai"], [/infrastructure|platform/i, "i-platform"], [/\bsystems?\b/i, "i-syssoft"], [/software|developer/i, "software"], [/hardware|electronics/i, "electronics"],
];
const words = (text: string): string[] => text.toLowerCase().match(/[a-z]{4,}/g) ?? [];
/**
 * What to hold a resume against until somebody says: the internship it is called after, else the best-fitting of those
 * that share a word with its name, else the one it fits best. Scores of different roles say little about each other, so
 * the name goes first.
 */
export async function startingRole(reading: Reading, title: string, going: () => boolean): Promise<RoleRef | undefined> {
  const { kit } = reading;
  const called = CALLED.find(([pattern, id]) => pattern.test(title) && id in kit.LISTED_ROLES)?.[1];
  if (called) return placed(kit, called, kit.LISTED_ROLES[called]);
  const fits = await rolesByFit(reading, "intern", going);
  const own = new Set(words(title));
  return fits.find((role) => words(role.name).some((word) => own.has(word))) ?? fits[0];
}

/* ---- the page itself ---- */

/** Habits only some recruiters mind. */
const MINOR = new Set(["summary", "coursework", "percentages", "gpa"]);
/** How lines open is checked word by word already (lint.py). */
const ELSEWHERE = new Set(["voice"]);

/** How well the page is built, whatever the job. */
export function quality(reading: Reading, title: Known["title"] = NOTHING.title): Quality {
  const { kit } = reading;
  const { score: value, low, high, parts, checks, layoutChecks } = kit.quality(reading.layout);
  const { resumes, q } = kit.CALIBRATION.quality;
  const failed = [...checks, ...layoutChecks].filter((one) => !one.ok);
  const why = (...ids: string[]) => failed.filter((one) => ids.includes(one.id)).map((one) => said(one.bad)).join("; ");
  const right = [...layoutChecks, ...kit.distinct(layoutChecks, checks)].filter((one) => one.ok);
  return {
    value, low, high, beside: beside(kit, { resumes, q }, value, ""),
    bars: [
      { name: "Numbers and verbs", share: parts.impact, why: why("impact", "voice") },
      { name: "Tools named", share: parts.specificity, why: why("tools") },
      { name: "Layout", share: parts.layout, why: why(...layoutChecks.map((one) => one.id)) },
      { name: "The basics", share: parts.completeness, why: why("complete") },
      { name: "Length", share: parts.length, why: why("length") },
    ],
    good: right.map((one) => said(one.good)),
    findings: failed.filter((one) => !ELSEWHERE.has(one.id)).map((one) => {
      const key = reading.partOf(one.lines[0]); // the first place to do it
      const where = key && title(key);
      return { rule: one.id, level: MINOR.has(one.id) ? "info" : "warn", where: where || "Whole page", message: said(one.bad), key: where ? key : null };
    }),
  };
}
