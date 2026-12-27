// What a resume or a portfolio is judged against when the reader gives a job posting instead of picking a role from the list.
//
// A posting is read by /api/posting (posting.js) into { title, company, level, field, titleTerms, required, preferred, majors, citizen,
// clearance, source }. This turns that into the same shapes the role lists use, so the resume and portfolio checks need no second path.
// No page code here, so it can be tested.

import { skillFind } from "./skills.js";
import { SKILLS as FIELD_SKILLS, SPLIT, TITLES as FIELD_TITLES } from "./fields.js";

/** How much a skill counts: what the posting calls required, or only preferred. */
export const WEIGHT = { required: 1, preferred: 0.5 };

// Words that say what level a job is, not what field, so they cannot tell an embedded role from a web one.
const LEVEL = new Set(["intern", "interns", "internship", "internships", "engineer", "engineers", "engineering", "developer", "developers", "analyst", "associate", "specialist",
  "technician", "assistant", "student", "co-op", "coop", "junior", "senior", "entry", "level", "program", "undergraduate", "graduate", "summer", "fall", "spring", "winter",
  "and", "the", "for", "with", "of", "in", "at", "to", "ii", "iii", "i"]);

/** Lower case words worth telling fields apart by. */
export const termsOf = (text) => [...new Set(String(text ?? "").toLowerCase().split(/[^a-z0-9+#.]+/).map((w) => w.replace(/^\.+|\.+$/g, "")).filter((w) => w.length > 2 && !LEVEL.has(w) && !/^\d+$/.test(w)))];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A pattern for lines that say a job or project is in this field: any term, at the start of a word. null when there are none. */
export const titleFind = (terms) => (terms.length ? new RegExp(`(?<![\\w])(?:${terms.map(escape).join("|")})`, "i") : null);

/** A title as the patterns of research/requirements/titles.mjs read it: lower case, punctuation turned into spaces (+ # / & stay). */
export const plainTitle = (t) => String(t).toLowerCase().replace(/[^a-z0-9+#/&]+/g, " ");

/** The fields (the role groups) that titles and skills are known for. */
export const FIELDS = Object.keys(FIELD_TITLES);

/** A pattern for the kinds of job a field's roles are posted under (a plain title, see plainTitle), or null for a field it does not know. */
export const fieldTitles = (field) => (FIELD_TITLES[field] ? new RegExp(FIELD_TITLES[field]) : null);

/** The field a role chosen from the list belongs to: its group, except that kinds of role cut out of a group (IT support) have a field of their own. */
export const roleField = (role) => SPLIT[role.group]?.[role.search] ?? role.group;

/** A pattern for the kinds of job in every field but this one, so a title can be told apart from one that says nothing either way. */
export function otherTitles(field) {
  const rest = Object.entries(FIELD_TITLES).filter(([name]) => name !== field).map(([, source]) => `(?:${source})`);
  return rest.length ? new RegExp(rest.join("|")) : null;
}

/** The title patterns for a role chosen from the list: the words of its name, and the field's kinds of job. */
export const roleTitles = (role) => ({ titles: titleFind(termsOf(role.name)), field: fieldTitles(roleField(role)) });

/** The skills of a field: those its roles' lists name, at the highest share any gives each, with `own` (a role's own list, [{ key, find, weight }]) kept where it is higher. */
export function fieldSkills(field, own = []) {
  const by = new Map(own.map((s) => [s.key, s]));
  for (const [name, share] of FIELD_SKILLS[field] ?? []) if (!by.has(name) || by.get(name).weight < share) by.set(name, { key: name, find: skillFind(name), weight: share });
  return [...by.values()];
}

/** One item per skill, as check() reads it. share is the weight in percent, so the resume's lists treat it like any posting count. */
export function postingNeeds(posting) {
  const one = (name, label) => ({ say: name, share: WEIGHT[label] * 100, label, parts: [{ name, find: skillFind(name) }] });
  return [...posting.required.map((n) => one(n, "required")), ...posting.preferred.map((n) => one(n, "preferred"))];
}

/** A role entry for the resume page's list of roles. */
export function postingRole(posting) {
  const title = posting.title || "Your job posting";
  return {
    level: posting.level === "internship" ? "intern" : "job", group: "Your job posting", name: posting.company ? `${title}, ${posting.company}` : title,
    search: null, videos: 0, needs: null, posting,
    titles: titleFind([...new Set([...posting.titleTerms.map((t) => t.toLowerCase()), ...termsOf(posting.title)])]), field: fieldTitles(posting.group),
  };
}

/** The shape the resume page reads for a role from the postings' counts, for one posting: every skill is a part with its weight. */
export function postingAsked(posting) {
  return {
    n: 0, employers: 0, posting: true, pooled: false, degrees: [], majors: posting.majors.map((n) => [n, 100]),
    citizen: posting.citizen ? 100 : 0, clearance: posting.clearance ? 100 : 0,
    parts: postingNeeds(posting).map((n) => ({ name: n.say, share: n.share, label: n.label, find: n.parts[0].find })),
  };
}

/**
 * How much of a posting's list is in some text, for a portfolio or a GitHub profile. Each skill counts its weight and the score is the
 * weighted share found, so a page that shows every required skill and no preferred one scores two thirds, not full marks.
 * field: whether the text says what field the job is in. Both are null for a posting that lists nothing to look for.
 */
export function textFit(text, posting, headline = text) {
  const found = [...posting.required.map((name) => [name, "required"]), ...posting.preferred.map((name) => [name, "preferred"])]
    .map(([name, label]) => ({ name, label, weight: WEIGHT[label], hit: skillFind(name).test(text) }));
  const total = found.reduce((a, s) => a + s.weight, 0), titles = titleFind(termsOf([posting.title, ...posting.titleTerms].join(" ")));
  return {
    found, skills: total ? found.reduce((a, s) => a + (s.hit ? s.weight : 0), 0) / total : null,
    field: titles ? titles.test(headline) : null,
  };
}

/** Skills and field as one 0..1 number: three quarters what is shown, a quarter whether the page says what field it is. null if neither can be judged. */
export const roleScore = (fit) => (fit.skills == null ? null : fit.field == null ? fit.skills : 0.75 * fit.skills + 0.25 * (fit.field ? 1 : 0));
