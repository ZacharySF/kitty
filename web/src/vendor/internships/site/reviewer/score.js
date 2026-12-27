// The parts of a resume's score for one role, from the resume's layout and the simulated recruiters' scans. No page code here, so it can be tested.
//
// What a skill is worth depends on where it sits. A skill in a bullet under a job that is about the role counts in full. The same skill in a bullet
// under a job about something else counts for less, and one that is only in a skills list counts for half (recruiters skip lists, an applicant
// tracking system does not). So a resume cannot score well by listing every skill under a job that has nothing to do with the role.

import { LISTS, NAMES } from "./asked.js";
import { check, degreeFit, degreeScore, totals } from "./check.js";
import { NEEDS } from "./needs.js";
import { relevance } from "./relevance.js";
import { CALIBRATION } from "./calibration.js";
import { skillFind } from "./skills.js";
import { fieldSkills, otherTitles, postingAsked, roleField, roleTitles } from "./target.js";

/**
 * Judgements, in one place so research/resumes/tune.mjs can try others on real resumes.
 * FLOOR: what a skill in a bullet counts for before the job it sits under is considered. LISTED: what one only in a list counts for, where lists count
 * at all. It is low because employers rating hypothetical resumes gave no more interest to ones with four technical skills added to the skills list
 * (between -0.07 and +0.05 on a 10-point scale, standard errors about 0.10, against +0.90 for a prestigious internship; Kessler, Low and Sullivan, 2019,
 * Table 2), and not zero
 * because a tracking system that matches keywords does read a list. FREE: a skills list can earn credit for as many skills as the work shows in bullets,
 * and never fewer than this. MIN: the least % of postings that must name a skill of the role's field for it to count towards Relevance.
 */
export const TUNE = { FLOOR: 0.2, LISTED: 0.25, FREE: 2, MIN: 25 };

/**
 * Relevance as the hold-back reads it: 0 at or below `low` (as unrelated as resumes get), 1 at or above `high` (what a resume plainly about the role
 * scores), between them in proportion. Relevance itself is shown as it is; this is how much of it the score asks for. The two ends are read off real
 * resumes (calibration.js, from research/resumes/calibrate.mjs): `low` is what three in four resumes from other fields reach, `high` what one in four
 * resumes from the field reaches.
 */
export const GATE = CALIBRATION.gate;
export const gate = (relevance) => Math.min(1, Math.max(0, (relevance - GATE.low) / (GATE.high - GATE.low)));

/**
 * How much to scale Requirements for a field so that fields are comparable. A list of what postings ask for is longer and more demanding in some fields
 * than others, so the same resume reads lower for them; the scale makes a resume at the 75th percentile of real resumes in its field show about
 * `reference` whichever field it is. Capped, so a field with few resumes cannot swing it. 1 where nothing was measured.
 */
export const requirementsScale = (field) => CALIBRATION.requirements.scale[field] ?? CALIBRATION.requirements.pooled;

/**
 * The share of real resumes that scored below `value`, from the 21 percentile points `q` (0th, 5th ... 100th), as a percent to the nearest 5. Above all
 * but the top point it says "over 95%": the points cannot tell where in the top 5% a score is.
 */
export const beats = (q, value) => { const n = q.filter((v) => v < value).length * 5; return n >= 100 ? "over 95%" : `${n}%`; };

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Sets `credit` on each result of check(): 0..1, how much of the skill counts. A part in a bullet counts FLOOR plus the rest in proportion to how much the
 * job or project it sits under is about the role (rel, from relevance()); a part only listed counts `listed` (0 where lists do not count, as in his lists).
 * A part of a bundle counts as covered and present do: all of them, or any one for an "any" item.
 * A skill only in a list is believable in proportion to how much the work behind it is about the role: a list of skills over unrelated jobs counts for little.
 */
export function credit(found, rel, listed = TUNE.LISTED) {
  const about = new Map();
  rel?.entries.forEach((e) => [...e.head, ...e.body].forEach((id) => about.set(id, e.score)));
  const bullet = (lines) => (rel ? Math.max(0, ...lines.map((id) => TUNE.FLOOR + (1 - TUNE.FLOOR) * (about.get(id) ?? 0))) : 1);
  listed *= rel ? 0.3 + 0.7 * rel.score : 1;
  for (const r of found) {
    const each = r.parts.map((p) => (p.state === "shown" ? bullet(p.lines) : p.state === "listed" ? listed : 0));
    r.credit = r.any ? Math.max(0, ...each) : mean(each);
  }
  // A skills list cannot earn more than the work backs: only as many skills that are just listed count as there are skills shown in bullets (and at
  // least FREE of them), the ones worth most first. Listing every skill under a job that names two does not add up.
  const shown = found.filter((r) => r.parts.some((p) => p.state === "shown")).length;
  const only = found.filter((r) => r.credit > 0 && !r.parts.some((p) => p.state === "shown")).sort((a, b) => (b.share ?? 1) - (a.share ?? 1));
  only.slice(Math.max(TUNE.FREE, shown)).forEach((r) => { r.credit = 0; });
}

/**
 * layout, scans: the resume and the simulated recruiters' fixations (heatmap.js).
 * found: check() over the role's skills. own: the role's own list, [{ key, find, weight }]. titles, field: patterns for jobs in the role's field (target.js);
 * fieldName: the field, for its skills. list: whether skills only in a list count at all (a postings list: yes; his list: no).
 * degree: 0..1 or null, clarity: 0..1.
 * Returns the parts overall() blends, with relevance's detail and margin.
 */
export function scoreParts(layout, scans, { found, own, titles, field, fieldName, list, degree, clarity, scale = 1 }) {
  const rel = relevance(layout, { titles, field, others: otherTitles(fieldName), skills: fieldSkills(fieldName, own), min: TUNE.MIN });
  credit(found, rel, list ? TUNE.LISTED : 0);
  const t = totals(found, scans);
  return {
    requirements: Math.min(1, t.credited * scale), requirementsRaw: Math.min(1, t.credited), listed: list ? t.present : null, bullets: t.covered, visibility: t.visible, clarity, degree,
    relevance: rel ? rel.score : null, relevanceGate: rel ? gate(rel.score) : null, relMargin: rel ? (gate(rel.high) - gate(rel.low)) / 2 : 0, rel, typical: t.typical,
  };
}

// ---------------------------------------------------------------- roles

/** Every role from the list: his list where he made one, and the roles postings alone define (keys i-… and j-… in asked.js). */
export const LISTED_ROLES = { ...NEEDS };
for (const [k, v] of Object.entries(LISTS)) if (v[5]) { const [kind, group, name, search] = v[5]; LISTED_ROLES[k] = { level: kind, group, name, search, videos: 0, needs: null }; }

/** What the postings behind a role ask for, as a list for check(), and the degree and majors they name. A posting (target.js) is the role "posting". null for a role with no postings list. */
export function askedOf(key, posting = null) {
  if (key === "posting") return postingAsked(posting);
  const a = LISTS[key];
  if (!a) return null;
  const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [NAMES[flat[i * 2]], flat[i * 2 + 1]]);
  return { n: a[0], employers: a[1], parts: pairs(a[2]).map(([name, share]) => ({ name, share, find: skillFind(name) })), majors: pairs(a[3]), degrees: a[4], pooled: !!a[6], citizen: a[7]?.[0] ?? 0, clearance: a[7]?.[1] ?? 0 };
}

/** check() over the postings' list. Each skill is its own item, and asking for one is a share of postings, not a rule. */
export const askedFound = (layout, a) => check(layout, { needs: a.parts.map((p) => ({ say: p.name, share: p.share, label: p.label, parts: [{ name: p.name, find: p.find }] })) });

/**
 * The parts for one role of `roles` (LISTED_ROLES, with the posting first when there is one): the postings' list where there is one, else his.
 * clarity: the share of layout checks that pass, 0..1. found: check() over the role's list, if the caller has it already.
 */
export function scoreRole(layout, scans, roles, key, { posting = null, clarity, found, skillsOnly = false }) {
  const a = askedOf(key, posting), role = roles[key];
  found ??= a ? askedFound(layout, a) : check(layout, NEEDS[key]);
  // Relevance asks about the role's whole field: for a role from the list, the skills of every role in its group that at least a quarter of postings name;
  // for a posting, its own skills (a required one counts in full, a preferred one half) and, if it names a field, that field's.
  // His list counts each of its skills the same.
  const own = a ? a.parts.map((p) => ({ key: p.name, find: p.find, weight: p.share })) : NEEDS[key].needs.filter((n) => !n.extra && !n.ask).flatMap((n) => n.parts.map((p) => ({ key: p.name, find: p.find, weight: 1 })));
  let field = key === "posting" ? { titles: role.titles, field: role.field, fieldName: role.posting.group } : { ...roleTitles(role), fieldName: roleField(role) };
  // For research: judge relevance by skills alone, so a resume labelled by its titles is not also scored by its titles.
  if (skillsOnly) field = { titles: null, field: null, fieldName: field.fieldName };
  return { found, a, ...scoreParts(layout, scans, { found, own, ...field, list: !!a, degree: a ? degreeScore(degreeFit(layout, a)) : null, clarity, scale: a && key !== "posting" ? requirementsScale(field.fieldName) : 1 }) };
}
