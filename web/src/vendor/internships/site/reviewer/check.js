// Checks a resume's text against one role's list and a few habits he repeats. No page code here, so it can be tested.
//
// His rule: a skill only counts inside a bullet under a job or project. Skill lists and title lines do not count.

import { blend } from "./blend.js";
import { DEGREES, MAJORS } from "./majors.js";

const WORK = new Set(["experience", "projects"]);
const CLUBS = /leadership|activit|extracurricular|involvement|organi[sz]ation|volunteer|member|club|service/i;
const MONTH = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b\.?|\b\d{1,2}\/(?:19|20)?\d{2}\b/i;
const YEAR = /\b(?:19|20)\d{2}\b/;

export const isWork = (s) => WORK.has(s.type) || (s.type === "activities" && CLUBS.test(s.title));

const OUTSIDE = new Set(["name", "contact", "education", "skills"]);
const worked = new WeakMap();
/**
 * The lines that are the body of a resume's work: bullets under jobs and projects, in the order they appear. { ids, set, real }.
 * real: an experience or projects section was recognised. Many resumes do not style their headings in a way the reader can tell from the text
 * (the same size and weight as everything else), so no section is found and every bullet would be called a skills list. Then every line outside
 * education, skills and contact counts as work, instead of reading a resume as having none.
 */
export function workLines(layout) {
  if (worked.has(layout)) return worked.get(layout);
  const real = layout.sections.some(isWork);
  const ids = layout.lines.map((_, i) => i).filter((i) => {
    const line = layout.lines[i], section = layout.sections[line.section];
    if (!section) return false;
    if (real) return isWork(section) && (line.kind === "lead" || line.kind === "text");
    return !OUTSIDE.has(section.type) && line.kind !== "heading" && line.kind !== "name" && line.kind !== "contact";
  });
  const found = { ids, set: new Set(ids), real };
  worked.set(layout, found);
  return found;
}

// Lines joined into one text, so a phrase that wraps is still found, with the way back to the line numbers.
export function joined(layout, ids) {
  let text = "";
  const starts = [];
  for (const id of ids) { starts.push([text.length, id]); text += layout.lines[id].text + " "; }
  return { text, starts };
}
export function linesOf({ text, starts }, pattern) {
  const out = new Set();
  // The end of a line ends a list too: "Python, Rust" is read as if a comma followed, not the next line's first word.
  const one = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  starts.forEach(([from, id], i) => { if (one.test(text.slice(from, (starts[i + 1]?.[0] ?? text.length) - 1) + ",")) out.add(id); });
  for (const m of text.matchAll(new RegExp(pattern.source, pattern.flags.replace("g", "") + "g"))) {
    const end = m.index + Math.max(m[0].length, 1);
    starts.forEach(([from, id], i) => { if (from < end && (starts[i + 1]?.[0] ?? Infinity) > m.index) out.add(id); });
  }
  return [...out];
}

/** state: "shown" in a bullet, "listed" only where he ignores it, or "missing". lines: where it is shown; at: where it is listed (state "listed" only). */
export function check(layout, role) {
  const ids = layout.lines.map((_, i) => i), section = (i) => layout.sections[layout.lines[i].section];
  const bullets = joined(layout, workLines(layout).ids);
  const everything = joined(layout, ids);
  const education = joined(layout, ids.filter((i) => section(i).type === "education"));
  return role.needs.map((need) => {
    const found = need.parts.map(({ name, find }) => {
      const where = need.where === "education" ? education : need.where === "anywhere" ? everything : bullets;
      const lines = linesOf(where, find), anywhere = lines.length ? lines : linesOf(everything, find);
      return { name, lines, state: lines.length ? "shown" : anywhere.length ? "listed" : "missing", ...(!lines.length && anywhere.length && { at: anywhere }) };
    });
    const shown = found.filter((p) => p.state === "shown").length, there = found.filter((p) => p.state !== "missing").length;
    // covered: in a bullet, which is his rule. present: anywhere on the resume, which is what an applicant tracking system reads.
    return { ...need, parts: found, scored: !need.extra && !need.ask, covered: need.any ? Math.min(shown, 1) : shown / (found.length || 1), present: need.any ? Math.min(there, 1) : there / (found.length || 1) };
  });
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** covered: share of the list in a bullet. present: share of it anywhere on the page. noticed: share a recruiter's eyes land on in the simulated scans. */
const looked = new WeakMap();

/** What a typical posting names, in the list's own units: its skills sorted by share, the top N where N is how many of them a posting names on average. */
function typicalShare(rs) {
  const shares = rs.map((r) => r.share).sort((a, b) => b - a), expected = shares.reduce((a, b) => a + b, 0) / 100;   // shares are percents
  return shares.slice(0, Math.max(1, Math.round(expected))).reduce((a, b) => a + b, 0);
}

/**
 * covered: in a bullet. present: anywhere on the page. noticed: where a recruiter's eyes land in the simulated scans.
 * His own items count equally and each is out of its whole. A postings list is out of what a typical posting names, not of every skill
 * listed: nobody needs them all, so showing as much as a typical posting names scores 100%.
 */
export function totals(results, scans) {
  if (!looked.has(scans)) looked.set(scans, scans.map((s) => new Set(s.map((f) => f.line))));
  const looks = looked.get(scans);
  const seen = (lines) => (looks.length && lines.length ? looks.filter((l) => lines.some((i) => l.has(i))).length / looks.length : 0);
  for (const r of results) {
    r.seen = r.any ? seen(r.parts.flatMap((p) => p.lines)) : mean(r.parts.map((p) => seen(p.lines)));
  }
  const scored = results.filter((r) => r.scored);
  // credit: how much of a skill counts, 0..1, where the page judged where it sits (score.js); else it counts if it is anywhere on the page.
  // visible: of the skills that count, how much is noticed, so a skill that is missing is held against Requirements once and not again here.
  const credit = (r) => r.credit ?? r.present, share = (r) => r.share ?? 1;
  const visible = (rs) => { const total = rs.reduce((a, r) => a + share(r) * credit(r), 0); return total ? rs.reduce((a, r) => a + share(r) * credit(r) * r.seen, 0) / total : 0; };
  // A job posting names exactly what it wants, so its list is out of its whole weight, not out of what a typical posting names.
  if (scored.length && scored.every((r) => r.label)) {
    const whole = scored.reduce((a, r) => a + r.share, 0), of = (f) => scored.reduce((a, r) => a + r.share * f(r), 0) / whole;
    return { covered: of((r) => r.covered), present: of((r) => r.present), noticed: of((r) => r.seen), credited: of(credit), visible: visible(scored), typical: scored.length };
  }
  if (scored.length && scored.every((r) => r.share != null)) {
    const typical = typicalShare(scored), n = Math.max(1, Math.round(scored.reduce((a, r) => a + r.share, 0) / 100)), of = (f) => Math.min(1, scored.reduce((a, r) => a + r.share * f(r), 0) / typical);
    // What counts is the best a typical posting's worth of the list: the N skills worth most to this resume, N being how many a posting names. Long lists of
    // skills each worth little (listed, or under unrelated jobs) therefore cannot add up to the same as a few that are really shown.
    const best = scored.map((r) => r.share * credit(r)).sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0) / typical;
    return { covered: of((r) => r.covered), present: of((r) => r.present), noticed: of((r) => r.seen), credited: Math.min(1, best), visible: visible(scored), typical: n };
  }
  return { covered: mean(scored.map((r) => r.covered)), present: mean(scored.map((r) => r.present)), noticed: mean(scored.map((r) => r.seen)), credited: mean(scored.map(credit)), visible: visible(scored), typical: null };
}

/** How many points of that score one more skill is worth: its share of what a typical posting names. */
export const worth = (results, one) => {
  const scored = results.filter((r) => r.scored);
  if (!scored.length) return 0;
  const out = scored.every((r) => r.label) ? scored.reduce((a, r) => a + r.share, 0) : scored.every((r) => r.share != null) ? typicalShare(scored) : scored.length;
  return Math.round(100 * (one.share ?? 1) / out);
};

/** The lines in work sections that most simulated recruiters read, most-read first: where a skill gets seen. */
export function mostRead(layout, scans, count = 3) {
  const looks = scans.map((s) => new Set(s.map((f) => f.line)));
  if (!looks.length) return [];
  const body = (i) => workLines(layout).set.has(i);
  return layout.lines.map((_, i) => i).filter(body).map((i) => [i, looks.filter((l) => l.has(i)).length / looks.length])
    .filter(([, p]) => p > 0).sort((a, b) => b[1] - a[1]).slice(0, count).map(([i, p]) => ({ line: i, seen: p, text: layout.lines[i].text }));
}

/** A bullet that opens by naming the job instead of what was done. */
export const WEAK = /^[•◦▪●○‣∙·*–—-]?\s*(?:was |were )?(?:responsible for|worked on|worked with|helped(?: to)?|assisted (?:with|in|on)|participated in|involved in|duties included|tasked with|in charge of)\b/i;

/** Layout and wording habits he brings up in video after video. lines: what to look at, when something is off. */
export function habits(layout) {
  const { lines, sections } = layout, ids = lines.map((_, i) => i);
  const type = (i) => sections[lines[i].section].type;
  const first = (...types) => sections.findIndex((s) => types.includes(s.type));

  const summary = ids.filter((i) => type(i) === "summary" && lines[i].kind === "text");
  const undated = ids.filter((i) => type(i) === "experience" && lines[i].kind === "role" && YEAR.test(lines[i].text) && !MONTH.test(lines[i].text));
  const beside = ids.filter((i) => ids.some((j) => lines[j].page === lines[i].page && lines[j].section !== lines[i].section
    && lines[i].x + lines[i].w < lines[j].x && Math.min(lines[i].y + lines[i].h, lines[j].y + lines[j].h) - Math.max(lines[i].y, lines[j].y) > lines[i].h * 0.4));
  const courses = ids.filter((i) => /\bcourse ?work\b|\brelevant courses\b/i.test(lines[i].text));
  const inWork = workLines(layout), percents = ids.filter((i) => inWork.set.has(i) && lines[i].kind !== "role" && /\d ?%/.test(lines[i].text));
  const school = first("education"), work = first("experience", "projects");
  // Bullets: the lines under a job or project that are not its title line.
  const bullets = inWork.ids;
  const plain = bullets.filter((i) => !/\d/.test(lines[i].text));
  const weak = bullets.filter((i) => WEAK.test(lines[i].text));

  return [
    { id: "education-first", ok: school >= 0 && (work < 0 || school < work), good: "Education is above your work", bad: school < 0 ? "No education section found" : "Move education to the top", why: "He wants it up top for students, so he does not have to go looking for the degree.", video: "ChVzhx5307o", at: 1070, lines: school < 0 ? [] : sections[school].lines },
    { id: "dates", ok: !undated.length, good: "Job dates have months", bad: "Add the month to every job date", why: "2024 to 2025 could be two years or two weeks, and he assumes the worst.", video: "7Wx7Ykxz3pA", at: 930, lines: undated },
    { id: "columns", ok: beside.length < 3, good: "One column", bad: "Use one column", why: "He says no resume should have two.", video: "6mRw4DP_Sgw", at: 783, lines: [] },
    { id: "summary", ok: !summary.length, good: "No summary", bad: "Cut the summary", why: "He skips it unless you are changing careers.", video: "hkE9gYZdoCo", at: 951, lines: summary },
    { id: "coursework", ok: !courses.length, good: "No coursework list", bad: "Cut the coursework", why: "“Relevant coursework is never relevant.”", video: "2CL1UZK34Rs", at: 805, lines: courses },
    // The two below are common resume advice, not from his videos, so they carry no link.
    { id: "numbers", ok: bullets.length < 4 || plain.length / bullets.length <= 0.75, good: "Numbers in your bullets", bad: `Put a number in more bullets (${bullets.length - plain.length} of ${bullets.length} have one)`, why: "The heatmap score counts a result with a number as one of the five things a recruiter takes in. How many, how fast, how much or how often.", lines: plain.slice(0, 8) },
    { id: "verbs", ok: weak.length < 2, good: "Bullets say what you did", bad: "Start bullets with what you did", why: "“Responsible for” and “worked on” name the job, not your part in it. Say what you built, fixed or changed.", lines: weak },
    { id: "percentages", ok: percents.length < 3, good: "Few percentages", bad: `Cut some percentages (${percents.length} lines have one)`, why: "He says they mean little outside sales and management. Other advice disagrees.", video: "otsVp-6_YCs", at: 963, lines: percents },
  ];
}

// ---------------------------------------------------------------- the overall score

/** Education against the degrees and majors postings name. state: "match", "other" (a degree they do not name most), "none" (no education found), null (they name no majors). */
export function degreeFit(layout, asked) {
  const { lines, sections } = layout;
  const text = sections.filter((s) => s.type === "education").flatMap((s) => s.lines.map((i) => lines[i].text)).join(" ");
  if (!text) return { state: "none", mine: [], level: [], hit: [] };
  const mine = Object.entries(MAJORS).filter(([, re]) => re.test(text)).map(([n]) => n), named = asked.majors.map(([n]) => n);
  const level = Object.keys(DEGREES).filter((k) => DEGREES[k].test(text)), hit = mine.filter((n) => named.includes(n));
  return { state: !named.length ? null : hit.length ? "match" : "other", mine, level, hit };
}

/** Share of the layout and wording checks that pass. */
export const clarity = (checks) => (checks.length ? checks.filter((h) => h.ok).length / checks.length : 0);

/**
 * How the overall score is built: Requirements and Visibility say how well the resume fits the role; Clarity, the degree and relevance can only
 * hold it back (see blend.js). relevanceGate is how much of the resume's work is about the role (relevance.js) put on a scale where a typical
 * resume for the role is 1 and one that is not about it at all is 0 (score.js), so a resume that names the right skills in work that is about
 * something else cannot score like one whose work is the role.
 */
export const WEIGHTS = {
  "the usual": { fit: { requirements: 0.55, visibility: 0.45 }, polish: { clarity: 0.25, degree: 0.15, relevanceGate: 1 } },
  "what you say matters most": { fit: { requirements: 0.75, visibility: 0.25 }, polish: { clarity: 0.25, degree: 0.15, relevanceGate: 1 } },
  "being seen matters most": { fit: { requirements: 0.35, visibility: 0.65 }, polish: { clarity: 0.25, degree: 0.15, relevanceGate: 1 } },
  "a clean resume matters most": { fit: { requirements: 0.55, visibility: 0.45 }, polish: { clarity: 0.45, degree: 0.15, relevanceGate: 1 } },
  "the degree is a filter": { fit: { requirements: 0.55, visibility: 0.45 }, polish: { clarity: 0.25, degree: 0.35, relevanceGate: 1 } },
  "polish hardly matters": { fit: { requirements: 0.55, visibility: 0.45 }, polish: { clarity: 0.10, degree: 0.05, relevanceGate: 1 } },
  "relevance counts for less": { fit: { requirements: 0.55, visibility: 0.45 }, polish: { clarity: 0.25, degree: 0.15, relevanceGate: 0.5 } },
};

/** parts: requirements, visibility, clarity in 0..1, degree 0..1 or null when postings name no majors, relevanceGate 0..1 or null with no work to judge. Returns 0..1. */
export const overall = (parts, error = {}) => blend(parts, WEIGHTS, error);

/** How much a degree counts: a named degree fully, any other degree half, none found not at all. */
export const degreeScore = (fit) => (fit?.state === "match" ? 1 : fit?.state === "other" ? 0.5 : fit?.state === "none" ? 0 : null);
