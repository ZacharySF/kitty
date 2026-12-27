// How good a resume is as a resume, whatever job it is for. The fit score (check.js) asks whether it matches a role; this asks whether it is
// built well: bullets that say what was done and how much, that name the tools used, a contact line and the sections a recruiter looks for,
// and a length that fits what a student can fill.
//
// Two of the five parts are the layout and wording habits from his videos (check.js habits, without the two that this measures more finely).
// The other three are common resume advice and are not measured against interviews or offers; the page says so. Each part is a share
// from 0 to 1, blended under several sets of weights so the page can show a range, as blend.js does for the fit score. No page code here.

import { blend } from "./blend.js";
import { WEAK, habits, workLines } from "./check.js";
import { SKILLS } from "./skills.js";

const GLYPH = /^[•◦▪●○‣∙·*–—-]\s*/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/, PHONE = /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/, PROFILE = /linkedin\.com|github\.com|\bgithub\b|\blinkedin\b/i;
const IRREGULAR = new Set(["built", "led", "ran", "wrote", "made", "drove", "grew", "won", "took", "sold", "taught", "spoke", "began", "chose", "put", "set", "cut", "got", "gave", "found", "kept", "met", "sent", "spent", "shipped", "fixed", "tested", "oversaw"]);
const PATTERNS = Object.values(SKILLS);
const GPA = /\bgpa\b\W{0,3}\d\.\d|\b\d\.\d{1,2}\s*\/\s*4(?:\.0+)?\b|\b\d\.\d{1,2}\s+gpa\b/i;

/** The share of bullet lines with a number, and with a tool named, that earns full marks; and the words a page can hold before it is crowded. Judgements, not measurements. */
export const TARGET = { numbers: 0.4, tools: 0.5, wordsPerPage: 700 };

const share = (n, of) => (of ? n / of : null);
const cap = (v, target) => (v == null ? null : Math.min(1, v / target));

/** Lines of bullets under jobs and projects. A line that opens a bullet: one with a glyph, a first line under a title, or (when the PDF has no such marks) any line starting with a capital. */
function bulletLines(layout) {
  const { lines } = layout, work = workLines(layout).ids;
  const marked = work.filter((i) => lines[i].bullet || lines[i].kind === "lead" || GLYPH.test(lines[i].text));
  const openers = marked.length ? marked : work.filter((i) => /^[A-Z]/.test(lines[i].text));
  return { all: work, openers };
}

/** Whether a bullet opens with a verb for something done: a past tense, or a bare verb for a current job, and not "responsible for". */
function strongOpening(text) {
  const t = text.replace(GLYPH, "");
  if (WEAK.test(t)) return false;
  const word = /^[A-Za-z-]+/.exec(t)?.[0].toLowerCase();
  return !!word && (IRREGULAR.has(word) || (word.length > 3 && /(?:ed|ing)$/.test(word)));
}

/**
 * parts: impact (numbers and strong verbs), specificity (tools named), layout (his habits), completeness, length; each 0..1 or null when
 * there is nothing to judge. checks: the findings the page lists, each { id, ok, good, bad, why, lines }.
 */
export function quality(layout) {
  const { lines, sections, pages } = layout, { all, openers } = bulletLines(layout);
  const numbered = all.filter((i) => /\d/.test(lines[i].text)), named = all.filter((i) => PATTERNS.some((p) => p.test(lines[i].text)));
  const plain = all.filter((i) => !numbered.includes(i)), vague = all.filter((i) => !named.includes(i));
  const weakStart = openers.filter((i) => !strongOpening(lines[i].text));
  const text = lines.map((l) => l.text).join(" ");
  const words = text.split(/\s+/).filter(Boolean).length, perPage = words / Math.max(1, pages.length);
  const has = (type) => sections.some((s) => s.type === type && s.lines.length > 1);
  const email = EMAIL.test(text), reach = PHONE.test(text) || PROFILE.test(text), gpa = GPA.test(text);
  const completeness = [email && reach, has("education"), has("experience") || has("projects"), has("skills")];

  const numbers = cap(share(numbered.length, all.length), TARGET.numbers), verbs = openers.length ? 1 - weakStart.length / openers.length : null;
  const impact = numbers == null ? null : verbs == null ? numbers : (numbers + verbs) / 2;
  const specificity = cap(share(named.length, all.length), TARGET.tools);
  const length = (pages.length <= 1 ? 1 : pages.length === 2 ? 0.4 : 0.1) / 2 + Math.max(0, Math.min(1, 1 - (perPage - TARGET.wordsPerPage) / 500)) / 2;
  const layoutChecks = habits(layout).filter((h) => h.id !== "numbers" && h.id !== "verbs");

  const checks = [
    { id: "impact", ok: numbers == null || numbers >= 1, good: "Bullets carry numbers", bad: `Put a number in more bullets (${numbered.length} of ${all.length} lines have one)`, why: "How many, how fast, how much or how often is what lets a reader weigh the work. Common resume advice, not measured against hiring outcomes.", lines: plain.slice(0, 8) },
    { id: "voice", ok: verbs == null || verbs >= 0.8, good: "Bullets open with what you did", bad: `Open more bullets with what you did (${weakStart.length} of ${openers.length} do not)`, why: "A verb for something done (built, ran, cut) shows your part. “Responsible for” and “helped” do not. Common resume advice, not measured.", lines: weakStart.slice(0, 8) },
    { id: "tools", ok: specificity == null || specificity >= 1, good: "Bullets name the tools used", bad: `Name the tool or method in more bullets (${named.length} of ${all.length} lines name one)`, why: "“Built a data pipeline” says less than “built a data pipeline in Python and Airflow”. Skills named in a bullet are also what a screening tool looks for. Common resume advice, not measured.", lines: vague.slice(0, 8) },
    { id: "complete", ok: completeness.every(Boolean), good: "Contact, education, work and skills are all there", bad: `Missing: ${[!(email && reach) && (email ? "a phone number or a LinkedIn or GitHub link" : "an email address"), !completeness[1] && "education", !completeness[2] && "experience or projects", !completeness[3] && "a skills section"].filter(Boolean).join(", ")}`, why: "A recruiter looks for how to reach you, where you studied and what you have built before anything else.", lines: [] },
    // Advisory: not part of the score, because nothing says what leaving it off costs (every resume in the study listed one).
    { id: "gpa", ok: gpa, good: "A GPA is listed", bad: "No GPA found", why: "Of everything varied on 2,880 hypothetical student resumes that 72 employers rated (Kessler, Low and Sullivan, 2019), GPA moved interest most: one point of GPA was worth about 2.4 prestigious internships. Every resume in that study listed one, so it says nothing about leaving it off; advice for entry-level resumes is to list yours.", lines: [], advisory: true },
    { id: "length", ok: pages.length <= 1 && perPage <= TARGET.wordsPerPage, good: "Fits on one page without crowding", bad: pages.length > 1 ? `${pages.length} pages: cut to one` : `${Math.round(perPage)} words on the page: cut to about ${TARGET.wordsPerPage}`, why: "Most advice for students is one page, and a crowded page gets skimmed. Common resume advice, not measured.", lines: [] },
  ];
  const parts = { impact, specificity, layout: layoutChecks.length ? layoutChecks.filter((h) => h.ok).length / layoutChecks.length : null, completeness: completeness.filter(Boolean).length / completeness.length, length };
  return { parts, checks, layoutChecks, ...blend(parts, WEIGHTS) };
}

/** How the quality score is built. Each set is a way of saying what matters most; the range is the lowest and highest result under them. */
export const WEIGHTS = {
  "the usual": { fit: { impact: 0.30, specificity: 0.15, layout: 0.25, completeness: 0.15, length: 0.15 } },
  "what you did matters most": { fit: { impact: 0.50, specificity: 0.20, layout: 0.10, completeness: 0.10, length: 0.10 } },
  "a clean layout matters most": { fit: { impact: 0.20, specificity: 0.10, layout: 0.45, completeness: 0.15, length: 0.10 } },
  "naming tools matters most": { fit: { impact: 0.20, specificity: 0.40, layout: 0.15, completeness: 0.15, length: 0.10 } },
  "the basics matter most": { fit: { impact: 0.20, specificity: 0.10, layout: 0.20, completeness: 0.30, length: 0.20 } },
};
