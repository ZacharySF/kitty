// Opens a running demo (synthetic data only) for the screenshot scripts, and fills it with a student's week through the
// app's own API: classes, a calendar, study time, notes of every kind and cards. Run it against a throwaway demo.
import { chromium } from "../../web/node_modules/playwright-core/index.mjs";

/** A page signed in with the demo's one-use link, past the first run. `welcome(page)` sees the first screen before that. */
export async function openDemo(link, { viewport, welcome }) {
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(link, { waitUntil: "load" });
  await page.getByRole("dialog").first().waitFor();
  await page.waitForTimeout(2500);
  await welcome?.(page);
  await page.getByRole("button", { name: /^Skip/ }).first().click();
  // Notices would cover a corner of every picture.
  await page.addStyleTag({ content: ".toasts { display: none !important; }" });
  return { browser, page, errors };
}

export async function go(page, hash, settle = 2400) {
  await page.evaluate((hash) => (location.hash = hash), hash);
  await page.waitForTimeout(settle);
}

async function call(path, body) {
  const response = await fetch(`/api${path}`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "X-Kitty-Secret": sessionStorage.getItem("kitty.ui-secret"), "X-Kitty-Request": "1", "Content-Type": "application/json" },
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(`${path}: ${answer.error}`);
  return answer;
}
/** Runs `work(post, given)` inside the page, where the session's secret is. */
const inside = (page, work, given = null) => page.evaluate(`(${work})(${call}, ${JSON.stringify(given)})`);

/** Home as somebody's own board: notes, a link and the page numbered `paper` among the cards. */
export const board = (page, paper) => inside(page, async (post, paper) => {
  const note = async (body, tint) => `quick-${(await post("/quick-notes/create", { body, tint })).id}`;
  const places = {
    ask: [0, 0, 32, 13], [await note("Ask Priya about\nthe lab on Monday", "rose")]: [33, 1, 8, 6], [await note("Groceries\n- rice\n- eggs\n- coffee", "honey")]: [41, 3, 7, 8],
    [await note("Course page https://example.edu", "sky")]: [33, 7, 8, 4], todo: [0, 13, 18, 14], [`page-${paper}`]: [18, 12, 15, 17], study: [33, 11, 15, 13], goals: [33, 24, 15, 10], today: [0, 27, 18, 10],
  };
  const cards = Object.keys(places).filter((id) => id !== "ask");
  await post("/build/preferences", { ui: { home: { mode: "mine", modes: [{ id: "mine", name: "Mine", cards, places }, { id: "work", name: "Work", cards: ["today", "todo", "note", "jobs", "applications", "agents"] }] } } });
}, paper);

export const seed = (page) => inside(page, async (post) => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const pad = (n) => String(n).padStart(2, "0");
  const plus = (days) => { const day = new Date(midnight); day.setDate(day.getDate() + days); return day; };
  const date = (day) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  const at = (days, clock) => { const day = plus(days); const [h, m] = clock.split(":").map(Number); day.setHours(h, m); return day.toISOString(); };
  const monday = -((midnight.getDay() + 6) % 7);

  const classes = {};
  for (const [key, name, color] of [["algebra", "Linear algebra", "#5b8def"], ["optics", "Optics", "#e0a040"], ["algorithms", "Algorithms", "#40a080"]])
    classes[key] = (await post("/study/subjects", { action: "save", name, color })).item.id;
  await post("/study/targets", { action: "save", title: "Study", subject_id: null, period: "weekly", minutes: 720 });
  for (const [title, key, days] of [["Midterm 2", "algebra", 6], ["Final exam", "optics", 13]])
    await post("/study/exams", { action: "save", title, subject_id: classes[key], exam_date: date(plus(days)), timezone: zone, notes: "" });
  for (const [title, key, days, priority] of [["Problem set 7", "algebra", 1, "high"], ["Write up the diffraction lab", "optics", 2, "normal"], ["Prove Dijkstra's invariant", "algorithms", 4, "normal"]])
    await post("/study/tasks", { action: "save", title, subject_id: classes[key], priority, due_date: date(plus(days)), done: false, checklist: [] });
  let session = 0;
  for (const [days, clock, minutes, key] of [[-9, "10:00", 50, "algebra"], [-8, "15:00", 75, "optics"], [-7, "14:00", 50, "algorithms"], [-6, "09:00", 100, "algebra"],
    [-4, "16:00", 50, "optics"], [-3, "10:00", 75, "algorithms"], [-2, "14:00", 100, "algebra"], [-1, "11:00", 50, "optics"], [-1, "16:00", 75, "algebra"]])
    await post("/study/sessions", { request_id: `seed-${session += 1}`, started_at: at(days, clock), duration_seconds: minutes * 60, timezone: zone, subject_id: classes[key] });

  const event = { calendar_id: "personal", timezone: zone, description: "", url: "", rrule: "", exdates: [], privacy: "default", busy: true, reminders: [10],
    attendees: [], attachments: [], event_type: "default", google_options: {}, color: null };
  for (const [title, day, start, end, location, key] of [
    ["Optics lecture", 0, "09:00", "10:30", "Hall B", "optics"], ["Linear algebra", 0, "13:00", "14:30", "Room 204", "algebra"], ["Run", 0, "17:45", "18:30", ""],
    ["Algorithms", 1, "10:00", "11:30", "Hall A", "algorithms"], ["Lunch with Mira", 1, "12:00", "13:00", "Café Rose"], ["Essay writing", 1, "14:00", "16:30", ""],
    ["Optics lab", 2, "09:00", "11:00", "Lab 3", "optics"], ["Dentist", 2, "13:30", "14:15", ""], ["Linear algebra", 3, "13:00", "14:30", "Room 204", "algebra"],
    ["Study group", 3, "16:00", "17:30", "Library"], ["Algorithms", 4, "10:00", "11:30", "Hall A", "algorithms"], ["Climbing", 4, "17:30", "19:00", ""],
    ["Farmers market", 5, "09:00", "10:30", ""], ["Run", 6, "08:00", "09:00", ""], ["Problem set 7", 6, "10:00", "12:00", "", "algebra"]])
    await post("/calendar/events", { ...event, title, location, all_day: false, start: at(monday + day, start), end: at(monday + day, end), subject_id: key ? classes[key] : null });
  await post("/calendar/events", { ...event, title: "Conference", location: "", all_day: true, start: date(plus(monday + 2)), end: date(plus(monday + 4)), subject_id: null });

  // What was written, oldest first: the last one is the page Notes opens on.
  await post("/quick-notes/create", { body: "Ask Mira for the lab photos before Thursday.", tint: "mint" });
  const sheet = await post("/sheets/create", { title: "Problem log", subject_id: classes.algorithms, columns: [
    { name: "Problem", type: "text" }, { name: "Topic", type: "text" }, { name: "Score", type: "number" }] });
  let revision = sheet.revision;
  for (const row of [["Two dice sum to 9", "Counting", 7], ["Expected rolls until a six", "Geometric", 9], ["Broken stick makes a triangle", "Integration", 6], ["Coupon collector", "Linearity", 8]])
    revision = (await post("/sheets/rows/add", { id: sheet.id, revision, cells: Object.fromEntries(sheet.columns.map((column, i) => [column.id, row[i]])) })).revision;
  const nodes = [], edges = [];
  const topic = (id, label, x, y, parent) => { nodes.push({ id, kind: "topic", label, notes: "", x, y }); if (parent) edges.push({ id: `${parent}-${id}`, from: parent, to: id, label: "" }); };
  topic("light", "Light", 80, 220);
  for (const [id, label, y, leaves] of [["waves", "Waves", 90, ["Interference", "Diffraction"]], ["rays", "Rays", 230, ["Lenses", "Mirrors"]], ["photons", "Photons", 360, ["Photoelectric effect"]]]) {
    topic(id, label, 330, y, "light");
    leaves.forEach((leaf, i) => topic(`${id}-${i}`, leaf, 560, y - 30 + i * 62, id));
  }
  await post("/schema/create", { title: "Light", mode: "study", document: { format: "kitty-schema", version: 1, title: "Light", mode: "study", graph: { nodes, edges }, viewport: { x: 40, y: 40, zoom: 1 } } });
  await post("/documents", { title: "Essay outline", format: "markdown", notebook_id: null, content: "## Why storage got cheap\n\nThree shifts, one consequence.\n\n1. Density\n2. Standards\n3. Demand\n" });
  const text = (type, text, children) => ({ type, text, ...(children ? { children } : {}) });
  await post("/blocks/pages/create", { title: "Diffraction", blocks: [
    text("text", "Light bends round an edge when the gap is about as wide as its wavelength."), text("heading_2", "Single slit"),
    text("bulleted_list", "Dark fringes where a·sin θ = mλ"), text("bulleted_list", "The centre is twice as wide as the rest")] });
  const hashing = await post("/blocks/pages/create", { title: "Hash tables and collisions", blocks: [
    text("text", "A hash table trades memory for time: lookup, insert and delete are constant on average."), text("heading_2", "Collisions"),
    text("text", "Two keys can land in the same bucket. There are two families of fixes."), text("bulleted_list", "Separate chaining keeps a list per bucket"),
    text("bulleted_list", "Open addressing probes for the next free slot"), text("heading_2", "Load factor"), text("text", "Resize when it passes 0.75."),
    text("to_do", "Redo problem 4 from the lab"), text("code", "index = hash(key) % len(buckets)")] });
  return { hashing: hashing.number };
});
