// Browser fixture for tests/looksGoalsCards.browser.test.mjs. Mounts the Goals and Flashcards
// looks with an in-memory stand-in for the goals and flashcards routes; every record is
// synthetic. `?data=full|empty|error` picks what the routes answer, `?theme=` the theme.
import { mount } from "svelte";
import "@nunera/bracket/styles.css";
import "/src/styles.css";
import "/src/lib/themes/engine.css";
import { installBuild } from "./buildStub.js";
import LooksGoalsCardsHarness from "./LooksGoalsCardsHarness.svelte";

const params = new URLSearchParams(location.search);
const data = params.get("data") ?? "full";

const measure = (id, label, current, target, extra = {}) => ({ id, label, current, target, unit: "", auto: null, computed: false, ...extra });
const goal = (id, title, progress, days_left, measures, status = "active") => ({
  id, title, why: "", target_date: days_left === null ? null : "2027-03-01", status, measures, progress, days_left,
  links_count: 0, suggestions_count: 0, revision: 1, created_at: "2026-09-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
});
const GOALS = [
  goal(1, "Land a summer 2027 internship", 0.4, 90, [measure("a", "Applications sent", 12, 30, { auto: "applications", computed: true })]),
  goal(2, "Finish the frontend deck", 0.75, 12, [measure("b", "Cards written", 90, 120)]),
  goal(3, "Run a half marathon", 0.2, 132, [measure("c", "Training runs", 8, 40)]),
  goal(4, "Read twelve novels", 0.5, null, [], "paused"),
];
const deck = (id, name, due, extra = {}) => ({
  id, name, parent_id: null, archived: 0, revision: 1, due, new: 0, learning: 0, review: due, recall: null, settings: {}, ...extra,
});
const DECKS = [
  deck(1, "CHEM 117", 11, { learning: 3, review: 8 }),
  deck(2, "CHEM 117::Buffers", 4, { parent_id: 1 }),
  deck(3, "Default", 0),
  deck(4, "Frontend", 1, { new: 4, learning: 1, review: 0 }),
  deck(5, "MATH 251", 8, { learning: 1, review: 7 }),
];
const empty = data === "empty";
const overview = {
  decks: empty ? DECKS.map((item) => ({ ...item, due: 0, new: 0, learning: 0, review: 0 })) : DECKS,
  types: [],
  media: [],
  stats: empty
    ? { total: 120, due: 0, new: 0, learning: 0, review: 0, streak: 6, suspended: 0, leeches: 0 }
    : { total: 120, due: 20, new: 4, learning: 5, review: 15, streak: 6, suspended: 0, leeches: 0 },
};
const day = (offset) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const REVIEWED = [22, 31, 18, 26, 0, 41, 24, 35, 29, 16, 33, 45, 21, 38];
const memory = {
  forecast: Array.from({ length: 30 }, (_, offset) => ({ day: day(offset), review: offset === 1 ? 14 : 6, learning: offset === 1 ? 4 : 0 })),
  retention: { decay: 0.5, target: 0.9, stability: null, measured: [] },
  maturity: { new: 4, learning: 5, young: 50, mature: 61 },
  heatmap: Array.from({ length: 182 }, (_, index) => ({ day: day(index - 181), reviews: index >= 168 ? REVIEWED[index - 168] : 0 })),
  streak: 6,
  queue: { learning: 5, review: 15, new: 4, suspended: 0, leeches: 0, buried: 0, seconds_per_card: 22.5 },
};

const calls = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const next = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = new URL(String(input), location.href);
  const path = url.pathname.replace(/^\/api/, "");
  if (!url.pathname.startsWith("/api/goals") && !url.pathname.startsWith("/api/flashcards")) return next(input, init);
  calls.push({ path, method: init.method ?? "GET", query: url.search });
  if (data === "error") return json({ error: "The server is not answering" }, 503);
  if (path === "/goals") return json({ goals: empty ? [] : GOALS });
  if (path === "/flashcards") return json(overview);
  if (path === "/flashcards/stats") return json(memory);
  return json({ error: "API route not found" }, 404);
};

await installBuild();
const theme = params.get("theme");
if (theme) await (await import("/src/lib/build.svelte.ts")).setTheme(theme);
mount(LooksGoalsCardsHarness, { target: document.getElementById("app") });
window.looksHarness = { calls };
