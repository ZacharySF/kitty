// Which class is on now, and whether its page may come by itself: the rules, with a set clock.
import assert from "node:assert/strict";
import test from "node:test";
import { codeOf } from "../src/lib/classes/course.ts";
import { before, mayCome, meetingAt, meetingOf, pageOf, titleOf } from "../src/lib/classes/meeting.ts";

const at = (time, day = 28) => new Date(2027, 0, day, ...time.split(":").map(Number)).getTime();
const event = (title, from, to, more = {}) => ({ id: title, title, start: new Date(at(from, more.day)).toISOString(), end: new Date(at(to, more.day)).toISOString(), all_day: false, rrule: "FREQ=WEEKLY;BYDAY=TU,TH",
  occurrence: "", calendar_id: "personal", subject_id: null, attachments: [], event_type: "default", ...more });
const whole = (title, more = {}) => ({ ...event(title, "0:00", "1:00"), start: "2027-01-28", end: "2027-01-29", all_day: true, rrule: "", ...more });
const data = (events, more = {}) => ({ events, subjects: [], calendars: [{ id: "personal", subject_id: null }], ...more });
const math = event("MATH 152", "14:20", "15:35");
const on = (time, events = [math], more) => meetingAt(data(events, more), at(time))?.course ?? null;

test("a course code is a class, with its lab and its recitation; other words are none", () => {
  for (const [title, code] of [["MATH 152", "MATH 152"], ["MATH 152 lab", "MATH 152"], ["ENGR 216 recitation", "ENGR 216"], ["math152", "MATH 152"], ["PHYS-206 Lecture", "PHYS 206"], ["MATH 152-509", "MATH 152"],
    ["MATH 152 homework", null], ["MATH 152 office hours", null], ["Gym", null], ["Room 152", null], ["Call MATH 152", null], ["MATH 1520", null]]) assert.equal(codeOf(title), code, title);
});
test("a class is on from five minutes before it begins until it ends", () => {
  assert.deepEqual(["14:14", "14:15", "14:20", "15:34", "15:35"].map((time) => on(time)), [null, "MATH 152", "MATH 152", "MATH 152", null]);
});
test("only what repeats is a class, unless it has one; an exam, a day off and a cancelled meeting are none", () => {
  assert.equal(on("14:20", [{ ...math, rrule: "" }]), null);
  const subjects = [{ id: 3, name: "Optics", color: "#4c9be8" }];
  assert.equal(on("14:20", [{ ...math, title: "Thursday lecture", subject_id: 3 }], { subjects }), "Optics");
  assert.equal(on("14:20", [{ ...math, title: "Thursday lecture" }], { subjects, calendars: [{ id: "personal", subject_id: 3 }] }), "Optics", "its calendar is the class's");
  assert.equal(on("14:20", [{ ...math, title: "Optics exam", subject_id: 3 }], { subjects }), null);
  assert.equal(on("14:20", [{ ...math, title: "Office hours", subject_id: 3 }], { subjects }), null);
  assert.equal(on("14:20", [{ ...math, title: "Canceled: MATH 152", subject_id: 3 }], { subjects }), null);
  assert.equal(on("14:20", [math, event("MATH 152 Exam 1", "14:20", "15:35", { rrule: "" })]), null, "the exam is in its hour");
  assert.equal(on("14:20", [math, event("MATH 152 Exam 1", "19:30", "21:30", { rrule: "" })]), "MATH 152", "the exam is in the evening");
  const inTokyo = (time) => new Date(at(time) + 9 * 3_600_000).toISOString().replace("Z", "+09:00");
  assert.equal(on("14:20", [math, event("MATH 152 Exam 1", "14:20", "15:35", { rrule: "", start: inTokyo("14:20"), end: inTokyo("15:35") })]), null, "in another time zone too");
  assert.equal(on("14:20", [math, whole("MATH 152 Exam 1")]), null);
  assert.equal(on("14:20", [math, whole("PHYS 206 Test 1")]), "MATH 152", "another class's");
  for (const title of ["Spring break", "Holiday: no classes", "Reading day"]) assert.equal(on("14:20", [math, whole(title)]), null, title);
  assert.equal(on("14:20", [math, whole("Last day to add or drop")]), "MATH 152");
  assert.equal(on("14:20", [math, whole("Final project due")]), "MATH 152");
});
test("what is only about an exam or a class is neither", () => {
  assert.equal(on("14:20", [math, event("MATH 152 Exam 1 review", "14:20", "15:35", { rrule: "" })]), "MATH 152", "a review is held in the class");
  assert.equal(on("14:20", [math, whole("MATH 152 exam grades")]), "MATH 152");
  const subjects = [{ id: 3, name: "Optics", color: "#4c9be8" }];
  for (const title of ["Study group", "Optics quiz", "Optics homework"]) assert.equal(on("14:20", [{ ...math, title, subject_id: 3 }], { subjects }), null, title);
});
test("a class with a longer name is the course whose code is in it", () => {
  const meeting = meetingAt(data([math], { subjects: [{ id: 5, name: "MATH 152: Engineering Math II", color: "#8ab4f8" }] }), at("14:20"));
  assert.deepEqual([meeting.course, meeting.subject, titleOf(meeting)], ["MATH 152", 5, "MATH 152, Jan 28"]);
});
test("a class that is still going on keeps its time from the next one", () => {
  const next = event("PHYS 206", "15:35", "16:25");
  assert.equal(on("15:32", [math, next]), "MATH 152");
  assert.equal(on("15:35", [math, next]), "PHYS 206");
});
test("name and class come from the course, also for its lab; the title has the day", () => {
  const subjects = [{ id: 5, name: "MATH 152", color: "#8ab4f8" }], lab = meetingAt(data([{ ...math, title: "MATH 152 lab" }], { subjects }), at("14:20"));
  assert.deepEqual([lab.course, lab.subject, titleOf(lab)], ["MATH 152", 5, "MATH 152, Jan 28"]);
  assert.equal(meetingAt(data([math]), at("14:20")).subject, null, "it is made with the first stroke");
});
test("only what hangs on this one meeting is its own", () => {
  const attachments = [{ title: "6.2.pdf", url: "https://example.edu/6.2.pdf" }], of = (event) => meetingOf(event, data([event])).attachments;
  assert.deepEqual(of({ ...math, attachments }), []);
  assert.deepEqual(of({ ...math, attachments, is_exception: true }), attachments);
});
test("the page of a meeting is the one that was made for it", () => {
  const meeting = { ...meetingOf(math, data([math])), subject: 5 }, page = (id, start, subject_id = 5) => ({ id, meeting: start, subject_id });
  assert.equal(pageOf(meeting, [page(1, new Date(at("14:20", 26)).toISOString()), page(2, math.start), page(3, math.start, 6)])?.id, 2);
  assert.equal(pageOf(meeting, [page(1, null)]), undefined);
  assert.equal(pageOf({ ...meeting, subject: null }, [page(2, math.start)]), undefined);
});
test("the meeting before is the course's last one, lecture or lab", () => {
  const events = [event("MATH 152", "14:20", "15:35", { day: 26 }), event("MATH 152 lab", "11:30", "12:20", { day: 27 }), event("PHYS 206", "12:40", "13:30", { day: 27 }), math];
  assert.equal(before(meetingOf(math, data(events)), data(events))?.start, new Date(at("11:30", 27)).toISOString());
});

const now = at("14:20"), calm = { now, just: true, touched: now, wrote: 0, typed: 0, busy: false, here: true };
test("the page comes when he comes to the window, or left it alone for a minute", () => {
  assert.equal(mayCome(calm), true);
  assert.equal(mayCome({ ...calm, just: false, touched: now - 5000 }), false, "he is doing something in it");
  assert.equal(mayCome({ ...calm, just: false, touched: now - 60_000 }), true);
  assert.equal(mayCome({ ...calm, here: false }), false, "another window is in front");
});
test("it takes him away from nothing", () => {
  assert.equal(mayCome({ ...calm, busy: true }), false);
  assert.equal(mayCome({ ...calm, wrote: now - 119_000 }), false, "less than two minutes after a stroke");
  assert.equal(mayCome({ ...calm, wrote: now - 120_000 }), true);
  assert.equal(mayCome({ ...calm, typed: now - 59_000 }), false, "he just typed, looked elsewhere and is back");
});
