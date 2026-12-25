// Jobs → Find and Apply: a card's words and its one next step, for every state a form can be left in; dates and reasons.
import assert from "node:assert/strict";
import test from "node:test";
import { byDeadline, fillable, standing } from "../src/lib/jobs/apply.ts";
import { ago, lastRun, runSummary } from "../src/lib/jobs/sources.ts";
import { blocks, dueSoon, reason, shortDate } from "../src/lib/jobs/words.ts";

const job = (extra = {}) => ({ id: 1, is_active: true, fill_state: "unattempted", fill_blocker: null, resume: { id: 1 }, ...extra });
const run = (extra = {}) => ({ running: true, phase: "filling", job_ids: [1, 2], reports: [], observed: [], error: null, opened: [], activity: { job_id: 1, action: "preparing" }, ...extra });
const report = (status, extra = {}) => ({ job_id: 1, status, filled: [], unanswered: [], note: null, error: null, ...extra });
const asked = (id, text, kind = "factual") => ({ id, text, kind, job_ids: [1], choices: [] });
const says = (value) => [value.words, value.next, value.step];

test("a card says where the form stands and offers one next step", () => {
  assert.deepEqual(says(standing(job(), null, [], false)), ["Ready to fill in", "fill", 0]);
  assert.deepEqual(says(standing(job({ resume: null }), null, [], false)), ["Needs a resume", "resume", 0]);
  assert.deepEqual(says(standing(job({ is_active: false }), null, [], false)), ["The posting has closed", "remove", 0]);
  assert.deepEqual(says(standing(job(), run(), [], false)), ["Filling in…", "stop", 1]);
  assert.deepEqual(says(standing(job({ id: 2 }), run(), [], false)), ["Waiting its turn", null, 0]);
  // Filled: open it first, then say you sent it. Only that press marks it sent.
  assert.deepEqual(says(standing(job({ fill_state: "ready" }), null, [], false)), ["Filled in, check it and send", "open", 2]);
  assert.deepEqual(says(standing(job({ fill_state: "ready" }), null, [], true)), ["Filled in, check it and send", "sent", 2]);
  assert.deepEqual(says(standing(job({ fill_state: "blocked", fill_blocker: "unsupported_flow: Greenhouse embed" }), null, [], true)), ["Fill in yourself", "sent", 1]);
  assert.deepEqual(says(standing(job({ fill_state: "blocked", fill_blocker: "login: sign in first" }), null, [], false)), ["Needs you to sign in", "open", 1]);
  assert.deepEqual(says(standing(job({ fill_state: "blocked", fill_blocker: "login: sign in first" }), null, [], true)), ["Needs you to sign in", "again", 1]);
  assert.deepEqual(says(standing(job(), run({ running: false, phase: "completed", reports: [report("blocked", { note: "restart_firefox: lost" })] }), [], false)), ["Firefox has to restart first", "restart", 1]);
  // The restart clears that note, and the form can go on.
  assert.deepEqual(says(standing(job({ fill_state: "blocked" }), run({ running: false, phase: "restarted", reports: [report("blocked")] }), [], false)), ["Ready to go on", "again", 1]);
});

test("a form that stopped half way keeps its tab: open it, do what is left, continue", () => {
  const stopped = (fill_blocker, opened = false, questions = []) => says(standing(job({ fill_state: "partial", fill_blocker }), null, questions, opened));
  for (const [note, words] of [
    ["unsupported: required custom controls need manual completion. Review any fields already filled.", "Some of it is left to you"],
    ["Unsupported application page: no recognized review boundary or safe next step; continue manually.", "Some of it is left to you"],
    ["unsupported: required profile records need manual completion: Education, Experience. Open each section's Add editor", "Left on the form: Education, Experience"],
    ["Resume upload is not verified; review or attach your resume manually.", "Check the resume on the form"],
    ["Page validation errors need your review.", "Some of it is left to you"],
    ["login: this saved account requires manual sign-in", "Needs you to sign in"],
    ["captcha: a CAPTCHA is on the sign-in page", "The site wants to check it's you"],
    ["verification: repeated email challenges need your review.", "The site wants to check it's you"],
    ["consent: the required account terms changed", "Terms to accept on the form"],
    ["consent: the application's own consent, terms or attestation controls stay yours: Terms and Conditions. Tick them yourself if you accept, then continue.", "Left on the form: Terms and Conditions"],
  ]) {
    assert.deepEqual(stopped(note), [words, "open", 1], note);
    assert.deepEqual(stopped(note, true), [words, "again", 1], note);
  }
  // Nothing of yours to do: it only has to go on.
  assert.deepEqual(stopped("The application tab closed or was replaced. Continue filling to reopen this job"), ["It did not finish", "again", 1]);
});

test("only a required question that can be typed is asked; the rest is named as left on the form", () => {
  const missing = (...items) => job({ fill_state: "partial", fill_blocker: `Required answers or uploads are missing or invalid: ${items.join("; ")}` });
  const questions = [asked(1, "Visa?"), asked(2, "Why us?", "essay"), asked(3, "Name?", "profile"), asked(4, "Gender", "demographic"), asked(5, "Portfolio?")];
  // Portfolio is optional: the form went on without it.
  assert.deepEqual(says(standing(missing("Visa?", "why us? *"), null, questions, false)), ["2 questions need your answer", "answer", 1]);
  assert.deepEqual(standing(missing("Visa?", "Transcript (file upload)"), null, questions, false).questions.map((item) => item.text), ["Visa?"]);
  assert.deepEqual(says(standing(missing("Visa?"), null, [asked(1, "Visa?", "answered"), asked(5, "Portfolio?")], false)), ["Answered, ready to finish", "again", 1]);
  assert.deepEqual(says(standing(missing("Transcript (file upload)", "Gender", "I agree"), null, questions, false)), ["Left on the form: Transcript, self-identification, I agree", "open", 1]);
  assert.deepEqual(says(standing(missing("Transcript (file upload)"), null, questions, true)), ["Left on the form: Transcript", "again", 1]);
  assert.deepEqual(says(standing(missing("A", "B (hidden_target_refused: covered)", "C", "D"), null, [], false)), ["Left on the form: A, B and 2 more", "open", 1]);
  assert.deepEqual(says(standing(job({ fill_state: "partial" }), null, questions, false)), ["Ready to go on", "again", 1]);
});

test("Fill in all takes the forms nothing is asked of you for", () => {
  const cards = [job(), job({ id: 2, resume: null }), job({ id: 3, fill_state: "partial" }), job({ id: 4, fill_state: "ready" })].map((item) => ({ id: item.id, standing: standing(item, null, [], false) }));
  assert.deepEqual(fillable(cards), [1, 3]);
});

test("the nearest deadline comes first and none comes last", () => {
  const jobs = [{ id: 1, deadline_at: null }, { id: 2, deadline_at: "2027-01-10" }, { id: 3, deadline_at: "2027-01-02" }];
  assert.deepEqual(byDeadline(jobs).map((item) => item.id), [3, 2, 1]);
});

test("dates are short, a chosen day stays that day, and a week ahead is soon", () => {
  const now = new Date(2026, 11, 23, 12);
  assert.equal(shortDate("2027-01-02T00:00:00Z", now), "Jan 2");
  assert.equal(shortDate("2028-01-02", now), "Jan 2, 2028");
  assert.deepEqual(["2026-12-22", "2026-12-23", "2026-12-30", "2027-01-02"].map((day) => dueSoon(day, now)), [false, true, true, false]);
});

test("a reason is a sentence, and a rank set by hand gives none", () => {
  const said = (tier_reason, extra = {}) => reason({ tier_reason, eligibility: "eligible", eligibility_reason: null, ...extra });
  assert.equal(said("demo: strong match with your coursework"), "Strong match with your coursework.");
  assert.equal(said("Manually chosen in the website"), "");
  assert.equal(said("fine", { eligibility: "ineligible", eligibility_reason: "asks for a PhD" }), "Asks for a PhD.");
});

test("a posting's text keeps its paragraphs and lists", () => {
  assert.deepEqual(blocks("About us\n\nYou will\n- write\n- test\n\nBye"), [
    { list: false, lines: ["About us"] }, { list: false, lines: ["You will"] }, { list: true, lines: ["write", "test"] }, { list: false, lines: ["Bye"] }]);
});

test("a source's last run and a finished run read as a sentence", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const source = (last_run, extra = {}) => ({ status: "ok", jobs_seen: 12, last_run, ...extra });
  assert.equal(lastRun(source(null, { jobs_seen: null }), now), "Never run");
  assert.equal(lastRun(source("2026-12-23T09:00:00Z"), now), "3 hours ago, 12 jobs");
  assert.equal(lastRun(source("2026-12-22T09:00:00Z", { status: "error" }), now), "Yesterday, failed");
  assert.equal(ago("2026-12-23T11:59:00Z", now), "1 minute ago");
  assert.equal(runSummary({ a: { status: "ok", new: 2 }, b: { status: "error", new: 0 } }), "2 new jobs from 2 sources; 1 did not finish.");
});
