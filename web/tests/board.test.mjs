import assert from "node:assert/strict";
import { test } from "node:test";
import { allReminders, cardLine, timeline } from "../src/lib/track/board.ts";
import { mailNews } from "../src/lib/track/mail.ts";

const now = new Date(2026, 11, 23, 9, 0);
const at = (...parts) => new Date(...parts).toISOString();
const card = { job_id: 1, company_name: "Acme", title: "Intern", status: "applied", last_activity_at: at(2026, 11, 14, 20), next_action_at: null, has_proposals: false };
const reminder = (fields) => ({ id: 1, job_id: 1, kind: "custom", note: "Due", label: "", due_at: at(2026, 11, 25, 12), ...fields });
const line = (fields, ...reminders) => cardLine({ ...card, ...fields }, reminders, now);

test("a card says what is next, or how long it has been quiet", () => {
  assert.deepEqual(line({}), { text: "9 days", soon: false });
  assert.deepEqual(line({ last_activity_at: at(2026, 11, 23, 1) }), { text: "Today", soon: false });
  assert.deepEqual(line({ status: "oa" }, reminder()), { text: "Due Fri", soon: true });
  assert.deepEqual(line({ status: "oa" }, reminder({ due_at: at(2026, 11, 23, 12) })), { text: "Due today", soon: true });
  assert.deepEqual(line({ status: "interview" }, reminder({ note: "Interview", due_at: at(2026, 11, 28, 14) })), { text: "Mon 2 PM", soon: true });
  assert.equal(line({}, reminder({ note: "Write Sam", due_at: at(2026, 11, 25, 21, 14, 7) })).text, "Write Sam Fri");
  assert.deepEqual(line({ status: "offer" }, reminder({ note: "Answer by", due_at: at(2027, 0, 4, 12) })).text, "Answer by Jan 4, 2027");
  // Weeks away, or another job's: not worth the line yet.
  assert.equal(line({}, reminder({ due_at: at(2027, 1, 4, 12) })).soon, false);
  assert.equal(line({}, reminder({ job_id: 2 })).soon, false);
  assert.equal(line({ has_proposals: true }, reminder()).text, "New email");
  assert.equal(line({ status: "ghosted", has_proposals: true }).text, "No answer");
});

test("the page says what came by email, else that it could not be read", () => {
  const mail = { client_present: true, token_present: true, ready: true, last_check: { started_at: at(2026, 11, 23, 7), error: null }, proposals: [] };
  const failed = { started_at: at(2026, 11, 23, 7), error: "Last check needs attention" };
  assert.equal(mailNews(null), "");
  assert.equal(mailNews(mail), "");
  assert.equal(mailNews({ ...mail, proposals: [{}] }), "1 update from email");
  assert.equal(mailNews({ ...mail, last_check: failed }), "Rika couldn’t read your email");
  assert.equal(mailNews({ ...mail, last_check: failed, proposals: [{}, {}] }), "2 updates from email");
});

test("a follow-up shows from its day on, and only while nothing has come back", () => {
  const followup = (due_at) => reminder({ kind: "followup", note: "7 days after applying", due_at });
  assert.deepEqual(line({}, followup(at(2026, 11, 21, 12))), { text: "Follow up · 9 days", soon: false });
  assert.equal(line({}, followup(at(2026, 11, 26, 12))).text, "9 days");
  // Its text, once you have changed it.
  assert.deepEqual(line({}, { ...followup(at(2026, 11, 21, 12)), note: "Write to Sam" }), { text: "Write to Sam · 9 days", soon: true });
  assert.equal(line({ status: "interview" }, followup(at(2026, 11, 21, 12))).text, "9 days");
});

test("a reminder later today, which the server lists twice, is one", () => {
  const today = reminder({ due_at: at(2026, 11, 23, 20) });
  assert.deepEqual(allReminders({ due: [today], upcoming: [today, reminder({ id: 2 })] }).map((item) => item.id), [1, 2]);
});

test("the timeline leaves out what was proposed or undone", () => {
  const history = [{ id: 1, to_status: "applied" }, { id: 2, to_status: "oa", state: "proposed" }, { id: 3, to_status: "oa" }, { id: 4, to_status: "applied", undoes_event_id: 3 }, { id: 5, to_status: "interview", state: "confirmed" }];
  assert.deepEqual(timeline(history).map((event) => event.id), [1, 5]);
});
