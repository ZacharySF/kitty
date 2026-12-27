// Reads one job posting for the reviewer from text the visitor pasted. An AI model (Cloudflare Workers AI) picks the skills, degrees and
// field out of the text; the answer is then checked against the text, so a skill the model made up is dropped and a field that the text does
// not support is replaced by the one it does.
//
// The text goes to Workers AI and nowhere else, and nothing is stored. Links are not fetched: most job sites fill in their text with scripts,
// and reading arbitrary links would make this Worker fetch addresses a visitor chose, so the visitor pastes the description instead.

import { ELIGIBILITY, MAJORS } from "./site/reviewer/majors.js";
import { SKILLS as FIELD_SKILLS } from "./site/reviewer/fields.js";
import { SKILLS, skillFind } from "./site/reviewer/skills.js";
import { FIELDS, fieldTitles, plainTitle, termsOf } from "./site/reviewer/target.js";

export const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MIN = 200, MAX_IN = 60_000, MAX_AI = 14_000;

const SKILL_NAMES = Object.keys(SKILLS), MAJOR_NAMES = Object.keys(MAJORS);

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    company: { type: "string" },
    level: { type: "string", enum: ["internship", "full-time"] },
    field: { type: "string" },
    group: { type: "string", enum: FIELDS },
    titleTerms: { type: "array", items: { type: "string" } },
    required: { type: "array", items: { type: "string" } },
    preferred: { type: "array", items: { type: "string" } },
    majors: { type: "array", items: { type: "string" } },
  },
  required: ["title", "level", "field", "group", "titleTerms", "required", "preferred", "majors"],
};

const SYSTEM = `You read one job posting and list what it asks for. Answer with JSON only.
- title, company: as written. level: "internship" for an internship, co-op or summer program, else "full-time".
- field: two to four words for the kind of work ("embedded software", "data analysis", "mechanical design").
- group: the one of these that the job belongs to: ${FIELDS.join("; ")}.
- titleTerms: three to eight lower case words or short phrases that a job or project in this field would carry in its title ("embedded", "firmware", "rtos"). Not words that only say level, like "intern" or "engineer".
- required: skills, tools, languages and methods the posting says are required, minimum or must-have. preferred: those it calls preferred, a plus, nice to have or bonus.
- Name a skill with one of these names when one fits, written exactly as listed; otherwise use its common name (two words at most): ${SKILL_NAMES.join("; ")}.
- Only skills the text names or plainly means. Leave out soft skills, years of experience, degrees and benefits. At most 25 required and 15 preferred.
- majors: the degree fields the posting names, each written exactly as one of: ${MAJOR_NAMES.join("; ")}. None if it names no field.`;

const clean = (s, max = 60) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const unique = (xs) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];

/** How much of the text and title points to a field: a title of one of its kinds of job, and each of its own skills the text names. */
function evidence(field, title, text) {
  return (fieldTitles(field)?.test(plainTitle(title)) ? 3 : 0) + (FIELD_SKILLS[field] ?? []).filter(([name]) => skillFind(name).test(text)).length;
}

/** The model's field if the text supports it about as well as any other, else the field the text supports most; none if the text points nowhere. */
export function fieldOf(guess, title, text) {
  const scores = FIELDS.map((f) => [f, evidence(f, title, text)]).sort((a, b) => b[1] - a[1]), [best, top] = scores[0];
  const own = FIELDS.includes(guess) ? scores.find(([f]) => f === guess)[1] : 0;
  if (top < 2) return FIELDS.includes(guess) ? guess : "";
  return own >= top * 0.5 ? guess : best;
}

/**
 * The model's answer as a posting, with what the text does not support taken out. A skill stays only if the text names it (its pattern for
 * a listed skill, else the words themselves); a required skill that is also preferred counts as required; eligibility comes from the text.
 */
export function verify(answer, text) {
  const strings = (xs, max) => unique((Array.isArray(xs) ? xs : []).map((x) => clean(x)).filter(Boolean)).slice(0, max);
  // The skill's own pattern is strict (it is also what reads a resume), so a posting that writes "C and an RTOS" would fail it; the words as written pass too.
  const literal = (n) => new RegExp(`(?<![\\w+#])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w+#])`, n.length <= 2 ? "" : "i");
  const named = (n) => skillFind(n).test(text) || literal(n).test(text);
  const required = strings(answer?.required, 25).filter(named), taken = new Set(required.map((n) => n.toLowerCase()));
  const preferred = strings(answer?.preferred, 15).filter((n) => !taken.has(n.toLowerCase()) && named(n));
  const title = clean(answer?.title, 120);
  return {
    title, company: clean(answer?.company, 80), level: answer?.level === "internship" ? "internship" : "full-time", field: clean(answer?.field, 60),
    group: fieldOf(answer?.group, title, text),
    titleTerms: unique([...strings(answer?.titleTerms, 8).map((t) => t.toLowerCase()), ...termsOf(title)]).slice(0, 12),
    required, preferred,
    majors: strings(answer?.majors, 8).filter((m) => MAJORS[m]?.test(text)),
    citizen: ELIGIBILITY.citizenship.test(text), clearance: ELIGIBILITY.clearance.test(text),
    chars: text.length,
  };
}

/** Asks the model. `ai` is the Workers AI binding, or a stand-in with run(model, input). null if it fails or says nothing usable. */
async function ask(ai, text) {
  let out;
  try {
    out = await ai.run(MODEL, { messages: [{ role: "system", content: SYSTEM }, { role: "user", content: text.slice(0, MAX_AI) }], response_format: { type: "json_schema", json_schema: SCHEMA }, max_tokens: 1200, temperature: 0 });
  } catch { return null; }
  const answer = out?.response ?? out;
  if (typeof answer === "string") { try { return JSON.parse(answer); } catch { return null; } }
  return answer && typeof answer === "object" ? answer : null;
}

/** body: { text }, the pasted posting. Returns a posting, or { error } in words fit to show. */
export async function readPosting(body, ai) {
  const text = String(body?.text ?? "").trim().slice(0, MAX_IN);
  if (/^https?:\/\/\S+$/i.test(text)) return { error: "That is a link. Open the posting, copy its description and paste the text here." };
  if (text.length < MIN) return { error: "That is too short to be a job posting. Paste the whole description." };
  const answer = await ask(ai, text);
  if (!answer) return { error: "The posting could not be read just now. Try again in a moment." };
  const posting = verify(answer, text);
  if (!posting.required.length && !posting.preferred.length) return { error: "No skills were found in that text. Make sure it is the whole posting, including the requirements." };
  return posting;
}
