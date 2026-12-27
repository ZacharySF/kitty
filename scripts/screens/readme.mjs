// The README's pictures: every image in docs/screenshots/readme, as 1400×875 JPEGs of a fresh demo filled by demo.mjs,
// with Cram's own web server behind it for Study's (scripts/screens/README.md).
// Usage: node scripts/screens/readme.mjs "<demo link>" docs/screenshots/readme
import { mkdirSync } from "node:fs";
import { board, go, openDemo, seed } from "./demo.mjs";

const [link, out] = process.argv.slice(2);
if (!out) throw new Error('usage: readme.mjs "<demo link>" <out dir>');
mkdirSync(out, { recursive: true });
const shot = async (page, name, options = {}) => {
  await page.mouse.move(1390, 860);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 84, ...options });
  console.log(name);
};
const theme = async (page, id) => {
  await go(page, "settings/look", 1800);
  await page.locator(`input[name="look-theme"][value="${id}"]`).check({ force: true });
  await page.waitForTimeout(1500);
};

const { browser, page, errors } = await openDemo(link, { viewport: { width: 1400, height: 875 }, welcome: (page) => shot(page, "welcome") });
const { hashing } = await seed(page);
await page.reload({ waitUntil: "load" });
await page.addStyleTag({ content: ".toasts { display: none !important; }" });

await go(page, "today", 3200);
await shot(page, "home");
await go(page, `notes/${hashing}`);
await shot(page, "notes");
await go(page, "study/c/math251?fixture=1", 15_000);
await shot(page, "study");
await go(page, "calendar", 3000);
await page.keyboard.press("w");
await page.waitForTimeout(1500);
await shot(page, "calendar");
await go(page, "jobs");
await page.locator("[data-job-id]").nth(1).click();
await page.waitForTimeout(900);
await shot(page, "jobs");
await go(page, "rika", 3000);
await shot(page, "rika");
await go(page, "brain", 7000);
await shot(page, "brain");
await go(page, "settings/modules", 2600);
await shot(page, "modules");
// Two themes from the Themes module: one worn over a board of one's own, one in the carousel.
await board(page, hashing);
await go(page, "settings/look", 1800);
await page.getByRole("button", { name: "Choose themes" }).click();
for (const id of ["aero", "blossom", "nord", "speed"]) await page.locator(`input[name="look-kept"][value="${id}"]`).check({ force: true });
await page.getByRole("button", { name: "Done" }).click();
await theme(page, "aero");
await go(page, "today", 3200);
await shot(page, "aero");
await page.keyboard.press("Control+y");
await page.waitForTimeout(1800);
await shot(page, "themes");
await browser.close();
if (errors.length) throw new Error(`the pages reported ${errors.length} errors: ${[...new Set(errors)].slice(0, 3).join("; ")}`);
