// What the tests of what Rika shows share: a made-up term in the demo's calendar, a page with the rocket equation, and the asking.
import { meets } from "./classHands.mjs";
import { write } from "./handwriting.js";

/** `days` after the day `from`, both `YYYY-MM-DD`. */
export const after = (from, days) => new Date(Date.parse(`${from}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** A Monday in two or three weeks, and the month after next: nothing of it has begun yet, and it does not touch what the demo has. */
export function termSoon() {
  const now = new Date(), today = now.toISOString().slice(0, 10);
  return { monday: after(today, 14 + ((8 - now.getUTCDay()) % 7)), month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1)).toISOString().slice(0, 7) };
}
/** Classes from `monday` on and four exams in `month` (`YYYY-MM`). */
export async function term(kitty, { monday, month }) {
  const calendars = {};
  for (const [name, color] of [["PHYS 206", "#ee9ab0"], ["MATH 152", "#8ab4f8"], ["ENGR 216", "#f3d27a"], ["CSCE 222", "#86cbb0"], ["ANTH 403", "#f2f2f2"], ["PHIL 330", "#b9b0f0"]])
    calendars[name] = (await kitty.request("/calendar/calendars", { name, color, timezone: "America/Chicago" })).id;
  const add = (title, day, from, to, repeats) => meets(kitty, title, after(monday, day), from, to, { repeats, calendar_id: calendars[title.slice(0, 8)] ?? "personal" });
  await add("PHYS 206", 0, "12:40", "13:30", "MO,WE,FR");
  await add("MATH 152 lab", 0, "11:30", "12:20", "MO,WE");
  await add("MATH 152", 1, "14:20", "15:35", "TU,TH");
  await add("PHIL 330", 0, "15:00", "15:50", "MO,WE,FR");
  await add("ENGR 216", 0, "16:10", "17:00", "MO");
  await add("ENGR 216 lab", 2, "08:00", "10:50", "WE");
  await add("CSCE 222", 1, "09:35", "10:50", "TU,TH");
  await add("ANTH 403", 1, "11:10", "12:25", "TU,TH");
  for (const [title, day, from, to] of [["MATH 152 exam", 11, "18:00", "19:30"], ["PHIL 330 quiz", 12, "15:00", "15:50"], ["PHYS 206 exam", 15, "19:00", "20:30"], ["CSCE 222 exam", 18, "18:00", "19:30"]])
    await meets(kitty, title, `${month}-${day}`, from, to, { repeats: "", calendar_id: calendars[title.slice(0, 8)] });
}
/** A page whose third line is the rocket equation; `{id, line}`. */
export async function rocketPage(kitty) {
  const book = (await kitty.request("/notes/notebooks", { title: "Synthetic" })).id, page = await kitty.request("/notes/pages", { notebook_id: book, title: "Momentum" });
  const lines = ["Impulse is force times time", "Nothing pushes from outside: momentum stays", "The rocket equation: v = u ln(m0 / m)", "Two carts that stick together lose energy", "Bouncing balls give the most impulse"];
  const { page_id } = await kitty.request(`/blocks/page?type=page&number=${page.id}`);
  await kitty.request("/blocks/insert", { page: page_id, blocks: lines.map((text) => ({ type: "text", text })) });
  const { blocks } = await kitty.request(`/blocks/page?type=page&number=${page.id}`);
  return { id: page.id, line: blocks.find((block) => block.text === lines[2]).id };
}
/** Four lines written by hand, and what they say. */
export const INK = ["Rocket in a vacuum", "v = u ln m", "Momentum stays", "Force x time"];
export const ink = () => INK.flatMap((text, i) => write(text, 72, 130 + i * 140, 40, { seed: i + 3 }));

export const homeLine = (page) => page.getByRole("textbox", { name: "Find, write down, plan or ask" });
/** Asks on Home as he does: types, and Enter. */
export async function ask(page, text) {
  await homeLine(page).waitFor();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}
/** All is lit that answers: the veil stands and the last one has come. */
export async function lit(page) {
  await page.locator("[data-shown]").waitFor({ state: "attached" });
  await page.waitForFunction(() => document.querySelector(".veil").getAnimations({ subtree: true }).every((one) => one.playState === "finished"));
}
