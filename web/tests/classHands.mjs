// What the tests of a class's page share: a made-up timetable, a page with ink on it, and a slide deck.
import { write } from "./handwriting.js";

export const ZONE = "America/Chicago";
/** A Thursday in the third week of a made-up spring. */
export const at = (time, day = "2027-01-28") => new Date(`${day}T${time}:00-06:00`);
/** An event of the demo's own calendar; `repeats`: its days, "TU,TH", until the semester ends. */
export async function meets(kitty, title, day, from, to, { repeats = "TU,TH", ...more } = {}) {
  return kitty.request("/calendar/events", { title, calendar_id: "personal", timezone: ZONE, all_day: false, start: at(from, day).toISOString(), end: at(to, day).toISOString(), description: "", location: "", url: "",
    rrule: repeats ? `FREQ=WEEKLY;BYDAY=${repeats};UNTIL=${day < "2027-06" ? "20270505" : "20271215"}T060000Z` : "", exdates: [], privacy: "default", busy: true, reminders: [], attendees: [], attachments: [], event_type: "default", google_options: {}, subject_id: null, color: null, ...more });
}
export const empty = { version: 1, grid: true, snap: false, background: "blank", layers: [{ id: "default", name: "Drawing", visible: true, locked: false }], elements: [] };
/** A drawn page in a class (its name, made when there is none), written at that meeting. */
export async function wrote(kitty, { course, meeting, title, elements }) {
  const { subjects } = await kitty.request("/study/subjects"), { notebooks } = await kitty.request("/notes");
  const subject_id = course ? (subjects.find((one) => one.name === course) ?? (await kitty.request("/study/subjects", { action: "save", name: course, color: "#8ab4f8" })).item).id : null;
  const notebook_id = notebooks[0]?.id ?? (await kitty.request("/notes/notebooks", { title: "Notes" })).id;
  const page = await kitty.request("/notes/pages", { notebook_id, title, ...(subject_id ? { subject_id } : {}), ...(meeting ? { meeting: meeting.toISOString() } : {}) });
  await kitty.request(`/notes/pages/${page.id}`, { revision: 1, title, document: { ...empty, elements } });
  return page.id;
}
export const notes = (lines, size = 34) => lines.flatMap((text, i) => write(text, 72, 120 + i * size * 3.4, size, { seed: i + 3 }));
/** A PDF of `words.length` slides, with one word on each, in black on white. */
export function deck(words) {
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${words.length}/Kids[${words.map((_, i) => `${4 + 2 * i} 0 R`).join(" ")}]>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  for (const [i, word] of words.entries()) {
    const drawn = `BT /F 54 Tf 80 400 Td (${word}) Tj ET 80 120 300 200 re S`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 720 540]/Resources<</Font<</F 3 0 R>>>>/Contents ${5 + 2 * i} 0 R>>`, `<</Length ${drawn.length}>>stream\n${drawn}\nendstream`);
  }
  let file = "%PDF-1.4\n";
  const places = objects.map((object, i) => { const place = file.length; file += `${i + 1} 0 obj${object}endobj\n`; return place; });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
  return Buffer.from(file, "latin1");
}
