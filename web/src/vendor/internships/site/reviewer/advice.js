// Which few things to do first, picked from results that are already worked out. No DOM here, so it can be tested alone.

/** The same advice can come from two places: the layout habits and the quality checks. Keep the habit (it knows the lines) and drop the check. */
const SAME = { impact: "numbers", voice: "verbs" };

/** How much each kind of advice counts against a skill when ranking. Only skills carry a measured gain in points; the others are ordered by this judgement and show no number. */
const WEIGHT = { work: 8, nodegree: 8, otherdegree: 3, habit: 5, check: 4, gpa: 1 };

/** At most this many of the first actions may be skills, so the list covers more than one kind of problem. */
const SKILLS_MAX = 3;

/** The quality checks that do not say the same as one of the habits. */
export function distinct(habits, checks) {
  const have = new Set(habits.map((h) => h.id));
  return checks.filter((c) => !have.has(SAME[c.id]));
}

/** The habits and quality checks that fail, as one list with the duplicates removed. */
export const mergeFixes = (habitFixes, checkFixes) => [...habitFixes, ...distinct(habitFixes, checkFixes)];

/**
 * The actions worth doing first, best first, at most `limit`.
 * gaps: skills not fully there, each with say, share, label, covered, parts. points(x): the score points one more skill is worth, or null.
 * entries: relevance entries, newest first. habits, checks: the failing layout habits and failing quality checks. degree: degreeFit() state.
 * Each action: { kind, key, title, why, points?, lines? }.
 */
export function topActions({ gaps = [], points = () => null, entries = [], habits = [], checks = [], degree = null, text = () => "", limit = 5 }) {
  const all = [];
  for (const x of gaps) {
    const listed = x.parts.every((p) => p.state !== "missing") && x.parts.some((p) => p.state === "listed");
    const gain = x.share || x.label ? points(x) : null;
    all.push({ kind: "skill", key: `skill:${x.say}`, weight: gain ?? 0, points: gain || null,
      title: listed ? `Move ${x.say} from your skills list into a bullet` : `Show ${x.say} in a bullet`,
      why: listed ? "Recruiters skip skills lists, so a skill only there is barely seen. Use it in a bullet under a job or project, if it is true." : `${x.label ? `The posting lists it as ${x.label}.` : x.share ? `${x.share}% of the postings name it.` : "It is on his list."} Add it only if it is true.` });
  }
  entries.forEach((e, i) => {
    if (e.known && e.score >= 0.34) return;
    const name = e.head.length ? text(e.head) : "Bullets with no title line";
    all.push({ kind: "work", key: `work:${i}`, weight: WEIGHT.work - i * 0.01, lines: e.hits,
      title: e.known ? `Show how "${name.length > 50 ? `${name.slice(0, 49)}…` : name}" relates to the role` : `Name the field or tools in "${name.length > 50 ? `${name.slice(0, 49)}…` : name}"`,
      why: e.known ? "Little of it is about this role, so the skills in it count for less. If it does involve this field, say so in its title and bullets." : "Nothing in it says what field it is in, so it is not counted." });
  });
  for (const f of mergeFixes(habits, checks)) {
    const kind = f.id === "gpa" ? "gpa" : habits.includes(f) ? "habit" : "check";
    all.push({ kind, key: `fix:${f.id}`, weight: WEIGHT[kind], lines: f.lines, title: f.bad, why: f.why });
  }
  if (degree?.state === "none") all.push({ kind: "degree", key: "degree", weight: WEIGHT.nodegree, title: "Add your degree, school and finish month", why: "No education section was found." });
  else if (degree?.state === "other") all.push({ kind: "degree", key: "degree", weight: WEIGHT.otherdegree, title: "Show your degree's match in a bullet or project", why: "Your degree is not one they name most. A different degree can still fit if the work shows it." });

  const seen = new Set(), ranked = all.filter((a) => !seen.has(a.key) && seen.add(a.key)).sort((a, b) => b.weight - a.weight);
  const out = [];
  let skills = 0;
  for (const a of ranked) {
    if (out.length === limit) break;
    if (a.kind === "skill" && skills >= SKILLS_MAX) continue;
    if (a.kind === "skill") skills++;
    out.push(a);
  }
  for (const a of ranked) if (out.length < limit && !out.includes(a)) out.push(a);
  return out.map(({ weight, ...a }) => a);
}

const pct = (v) => `${Math.round(v * 100)}%`;
const PART = { requirements: "requirements", visibility: "visibility", relevance: "relevance", clarity: "clarity" };
/**
 * A few plain sentences about a resume, from numbers already worked out, and what the first actions would add together. fit: { score, low, high }. parts: { requirements,
 * visibility, relevance, clarity } as shares or null. quick, usual: the share of the skills that count that a recruiter notices in `seconds.quick` and `seconds.usual`.
 * gaps: skills not fully there; listed: how many of them are only in a skills list. offTopic, entries: jobs or projects about something else than the role, and all of them.
 * actions: topActions() of the first few. Returns { lines: [string], projected: { count, from, to, what } | null }.
 */
export function resumeBrief({ fit, parts, quick, usual, seconds, gaps = 0, listed = 0, offTopic = 0, entries = 0, actions = [] }) {
  const named = Object.keys(PART).filter((k) => parts[k] != null).map((k) => ({ name: PART[k], v: parts[k] })).sort((x, y) => y.v - x.v);
  const best = named.filter((x) => x.v >= 0.75).slice(0, 2), worst = named.filter((x) => x.v < 0.6).slice(-2).reverse();
  const lines = [`Fit ${pct(fit.score)}, likely between ${pct(fit.low)} and ${pct(fit.high)}.${best.length ? ` What works: ${best.map((x) => `${x.name} (${pct(x.v)})`).join(" and ")}.` : ""}${worst.length ? ` What holds it back: ${worst.map((x) => `${x.name} (${pct(x.v)})`).join(" and ")}.` : ""}`];
  if (quick != null && usual != null) lines.push(`A recruiter looking for ${seconds.quick} seconds would notice ${pct(quick)} of the skills that count; in ${seconds.usual} seconds, ${pct(usual)}.`);
  const skillActions = actions.filter((x) => x.kind === "skill" && x.points), gain = skillActions.reduce((t, x) => t + x.points, 0);
  if (gaps) lines.push(`${gaps === 1 ? "One skill" : `${gaps} skills`} this role asks for ${gaps === 1 ? "is" : "are"} missing or only in a skills list${listed ? ` (${listed} only in the list, which recruiters skip)` : ""}.${gain >= 1 ? ` Showing the top ${skillActions.length === 1 ? "one" : skillActions.length} in a bullet, if it is true, adds about ${Math.round(gain)} points to Requirements.` : ""}`);
  if (offTopic && entries) lines.push(`${offTopic} of your ${entries} jobs or projects read as being about something other than this role.`);
  const counted = actions.filter((x) => x.points), total = counted.reduce((t, x) => t + x.points, 0), req = parts.requirements;
  // the points of a skill are points of Requirements (check.js worth), not of Fit, so that is the score the total is added to
  return { lines, projected: req != null && total >= 1 && counted.length > 1 ? { lead: `Showing the top ${counted.length} skills in bullets (${counted.map((x) => `+${Math.round(x.points)}`).join(", ")} points)`, count: counted.length, from: pct(req), to: pct(Math.min(1, req + total / 100)), what: "Requirements" } : null };
}
