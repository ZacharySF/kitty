// How a person reaches the calendar's page in the browser tests: what stands on it, the line and the pill at its foot, a drag.
import assert from "node:assert/strict";

/** Local `YYYY-MM-DD`, `offset` days from today. */
export const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Another day of this week, for a drag to the side. */
export const beside = () => (new Date().getDay() === 0 ? -1 : 1);
export async function until(check, what) {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}
export const view = (page, name) => page.getByRole("region", { name: name === "Year" ? "Year overview" : `${name} calendar`, exact: true });
/** An event or a to-do on the page. */
export const block = (page, title) => page.locator(".sheet").getByRole("group", { name: title, exact: true });
/** Takes the pointer to where nothing is: at the left edge, where it starts, the bar would come. */
export const idle = (page) => page.mouse.move(640, 3);
/** What stands open, grown from where it was pressed. */
export const card = (page, name = "Event") => page.getByRole("dialog", { name, exact: true });
/** Writes over a line of what stands open, and leaves it. */
export async function rewrite(page, label, text, name) {
  await card(page, name).getByLabel(label, { exact: true }).fill(text);
  await card(page, name).getByLabel(label, { exact: true }).blur();
}
/** Presses beside it, in the page's empty corner, and waits until it is small again. */
export async function away(page, name) {
  const { x, y, width } = await page.locator(".main").boundingBox();
  await page.mouse.click(x + width - 6, y + 4);
  await card(page, name).waitFor({ state: "detached" });
}
export const line = (page) => page.getByRole("textbox", { name: "Write what you want" });
export const pill = (page) => page.getByRole("toolbar", { name: "Calendar tools" });
export const faint = (page) => page.locator(".thing.faint");
/** Writes on the page itself, whatever has the focus, and presses Enter. */
export async function say(page, text) {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}
/** Goes to a view and waits until the page has come to rest on it. */
export async function show(page, name) {
  if (["Day", "Week", "Month"].includes(name)) await pill(page).getByRole("button", { name, exact: true }).click();
  else await say(page, name.toLowerCase());
  await page.getByRole("region", { name: { Year: "Year overview", Agenda: "Agenda", Plan: "Day plan" }[name] ?? `${name} calendar`, exact: true }).waitFor();
  await atRest(page);
}
export const atRest = (page) => page.waitForFunction(() => !document.querySelector(".rest.away") && !document.querySelector(".main canvas:not([hidden])"));
/** Presses an item of the pill's ⋯. */
export async function menu(page, name) {
  await pill(page).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("dialog", { name: "More", exact: true }).getByRole("button", { name }).click();
}
/** The point of the window `hour` o'clock on `day` lies at; without an hour, the row for whole days. */
export const spot = (page, day, hour) => page.evaluate(([day, hour]) => {
  const { left, top } = document.querySelector(`.sheet [data-date="${day}"]`)?.getBoundingClientRect() ?? document.querySelector(".sheet .day").getBoundingClientRect();
  if (hour === undefined) return [left + 30, top + 30];
  const at = [...document.querySelectorAll("[data-hour]")].map((node) => [Number(node.dataset.hour), node.getBoundingClientRect().top + 8]);
  const [[a, y], [b, z]] = [at[0], at.at(-1)];
  return [left + 30, y + ((hour - a) * (z - y)) / (b - a) + 1];
}, [day, hour]);
export const settled = (page) => page.waitForFunction(() => !document.querySelector(".dragging"));
/** Drags `source` with the mouse, by its name's first letters, to a point. */
export async function dragTo(page, source, [x, y], { drop = true, from } = {}) {
  let box;
  if (!from) {
    // Right after a drop the thing can measure 0,0 for a moment, before it is laid out again.
    await until(async () => ((box = await source.boundingBox()), box && box.height > 0), "its source is laid out");
  }
  const [a, b] = from ?? [box.x + 34, box.y + Math.min(10, box.height / 2)];
  await page.mouse.move(a, b);
  await page.mouse.down();
  await page.mouse.move((a + x) / 2, (b + y) / 2, { steps: 4 });
  await page.mouse.move(x, y, { steps: 4 });
  if (drop) await page.mouse.up();
}
