// Math in the real app. The pages run on the disposable synthetic backend; /api/math is tests/mathFixture.mjs (invented
// topics and problems), so every check sees known states. Flashcards and Study are the real demo's.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { PHONE, startApp } from "./app.mjs";
import { installMathFixture, LESSON } from "./mathFixture.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

/**
 * `hash` with the math fixture. `ai` reports a workspace that is not the demo, so the reviewed AI flow is enabled (its
 * paid run is a route too); `clock` lets a sprint's time be skipped; `mixed` has enough topics mastered for mixed review;
 * `full` serves the 80-topic graph; `fixture: false` leaves /api/math to the server but for the next lesson (prob.basic).
 */
async function open(hash, { storage, history, ai = false, clock = false, mixed = false, full = false, fixture = true, viewport } = {}) {
  let math;
  const foreign = [];
  const opened = await app.open(hash, { storage, viewport, setup: async (context) => {
    context.on("request", (request) => {
      const url = new URL(request.url());
      if (!["127.0.0.1", "localhost"].includes(url.hostname) && !["data:", "blob:"].includes(url.protocol)) foreign.push(request.url());
    });
    if (clock) await context.clock.install();
    if (ai)
      await context.route("**/api/bootstrap", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), demo: false } });
      });
    if (fixture) math = await installMathFixture(context, { history, mixed, full });
    // A fresh demo has no open topic with textbook exercises: open Equally likely outcomes' lesson.
    else await context.route(/\/api\/math\/(next|lessons\/prob\.basic)$/, (route) => route.fulfill({ json: route.request().url().endsWith("/next")
      ? { kind: "lesson", topic_id: "prob.basic", title: "Equally likely outcomes", why: "Opened for the test" }
      : { ...LESSON, topic_id: "prob.basic", title: "Equally likely outcomes" } }));
  } });
  opened.page.setDefaultTimeout(40_000);
  opened.page.setDefaultNavigationTimeout(90_000);
  return { ...opened, foreign, math };
}

const tabs = (page) => page.getByRole("navigation", { name: "Math" });
const panel = (page, name) => page.getByRole("complementary", { name });
/** Opens a panel from the header's ⋯. */
async function openPanel(page, name) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
}
/** Reviews `topic` from the Topics panel; returns the problem. */
async function reviewTopic(page, topic) {
  await tabs(page).waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "Topics", exact: true }).click();
  await page.getByRole("group", { name: "Topic graph" }).getByRole("button", { name: new RegExp(`^${topic}: Mastered`) }).click();
  await panel(page, "Topics").getByRole("button", { name: "Review", exact: true }).click();
  await panel(page, "Topics").waitFor({ state: "detached" });
  return page.locator(".problem");
}

describe("KaTeX app-wide", () => {
  test("a flashcard renders \\( … \\) and \\[ … \\] with KaTeX from bundled fonts; prices stay text", async () => {
    const { types } = await app.kitty.request("/flashcards");
    const { deck } = await app.kitty.request("/flashcards/deck", { name: "Formulas", settings: {} });
    await app.kitty.request("/flashcards/note", { deck_id: deck.id, type_id: types.find((type) => type.kind === "basic").id, tags: [],
      fields: { Front: "Variance of \\(X\\sim\\mathrm{Bin}(n,p)\\)? It costs $5 and $10.", Back: "\\[np(1-p)\\]" } });
    const { page, problems, foreign, context } = await open("flashcards");
    await page.getByRole("button", { name: "Review 1" }).click({ timeout: 90_000 });
    const card = page.locator("[data-review-card]");
    const front = card.locator(".front");
    await front.locator(".katex").first().waitFor();
    const text = await front.innerText();
    assert.doesNotMatch(text, /\\\(|\\mathrm/, "raw TeX still shows on the front");
    assert.match(text, /It costs \$5 and \$10\./, "prices were read as math");
    await card.click();
    await card.locator(".back .katex-display").waitFor();
    // KaTeX's own fonts are in use, served from this origin.
    await page.waitForFunction(() => [...document.fonts].some((font) => font.family.replace(/"/g, "") === "KaTeX_Main" && font.status === "loaded"));
    assert.deepEqual(foreign, [], "math fetched something from another origin");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the page", () => {
  test("Practice opens on the one next thing; one panel at a time stands beside it, opened from the header or [ and ], closed by Escape", async () => {
    const { page, problems, context } = await open("math");
    await page.getByRole("heading", { name: "Bayes' rule" }).waitFor({ timeout: 90_000 });
    await page.getByRole("button", { name: "Start the lesson" }).waitFor();
    const panels = page.getByRole("region", { name: "Math", exact: true }).getByRole("complementary");
    assert.equal(await panels.count(), 0, "a panel is open before it is asked for");
    await page.keyboard.press("[");
    await panel(page, "Topics").waitFor();
    assert.equal(await page.getByRole("button", { name: "Topics", exact: true }).getAttribute("aria-expanded"), "true");
    await page.keyboard.press("]");
    await panel(page, "History").waitFor();
    assert.equal(await panels.count(), 1, "two panels are open");
    await openPanel(page, "Settings");
    await panel(page, "Settings").waitFor();
    await page.keyboard.press("Escape");
    await panel(page, "Settings").waitFor({ state: "detached" });
    await page.keyboard.press("ArrowRight");
    await page.getByRole("button", { name: "Start sprint" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone a panel takes the page's place and nothing scrolls sideways", async () => {
    const { page, problems, context } = await open("math", { viewport: PHONE });
    await page.getByRole("button", { name: "Topics", exact: true }).click({ timeout: 90_000 });
    await panel(page, "Topics").waitFor();
    assert.equal(await page.getByRole("button", { name: "Start the lesson" }).filter({ visible: true }).count(), 0, "the lesson shows under the panel");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
    await page.getByRole("button", { name: "Close topics" }).click();
    await page.getByRole("button", { name: "Start the lesson" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the topic graph shows every topic's state, marks due reviews and says what a locked one waits for", async () => {
    const { page, problems, context } = await open("math");
    await page.getByRole("button", { name: "Topics", exact: true }).click({ timeout: 90_000 });
    const graph = page.getByRole("group", { name: "Topic graph" });
    await graph.waitFor();
    const states = await graph.locator("[data-topic]").evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.dataset.topic, node.dataset.state])));
    assert.deepEqual(states, {
      mental: "mastered", fractions: "mastered", algebra: "mastered", perm: "mastered", basic: "mastered", cond: "mastered",
      bayes: "learning", ev: "ready", mm: "locked", mean: "ready", hyp: "locked",
    });
    const due = await graph.locator('[data-topic][aria-label$="review due"]').evaluateAll((nodes) => nodes.map((node) => node.dataset.topic).sort());
    assert.deepEqual(due, ["cond", "mental"]);
    const detail = page.getByRole("region", { name: /details$/ });
    await graph.getByRole("button", { name: "Market making: Locked" }).click();
    assert.equal(await detail.locator("[data-why]").textContent(), "Locked until you master Bayes' rule and Expected value");
    assert.equal(await detail.getByRole("button").count(), 0, "a locked topic can be started");
    await graph.getByRole("button", { name: /^Conditional probability: Mastered, review due/ }).focus();
    await page.keyboard.press("Enter");
    await detail.getByText("Mastered, review due now").waitFor();
    await detail.getByRole("button", { name: "Review" }).click();
    await page.locator(".problem").getByText("Conditional probability").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("sprint", () => {
  test("typed: right answers advance at once, time up scores and records the run, and the results show the trend", async () => {
    const { page, problems, context, math } = await open("math", {
      clock: true,
      storage: { "kitty.math.mode": "sprint", "kitty.math.settings": JSON.stringify({ mode: "zetamac", duration_s: 30, ops: ["add", "sub", "mul", "div"], focus: false }) },
      history: [{ score: 9 }, { score: 12 }],
    });
    const sprint = page.getByRole("group", { name: "Mental math sprint" });
    await sprint.getByRole("button", { name: "Start sprint" }).click();
    const prompt = sprint.locator("[data-prompt]");
    const answer = sprint.getByRole("textbox", { name: "Answer" });
    await prompt.waitFor();
    assert.equal(await prompt.textContent(), "2 + 3 =");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Answer", "the answer box is not focused");
    await answer.pressSequentially("5");
    await page.waitForFunction(() => document.querySelector("[data-prompt]")?.textContent === "12 × 4 =");
    assert.equal(await answer.inputValue(), "", "the box did not clear for the next problem");
    await answer.pressSequentially("44");
    assert.equal(await prompt.textContent(), "12 × 4 =", "a wrong answer moved on");
    await answer.fill("");
    await answer.pressSequentially("48");
    await page.waitForFunction(() => document.querySelector("[data-prompt]")?.textContent === "81 − 27 =");
    assert.equal(await sprint.locator("[data-live-score]").textContent(), "2");
    await page.clock.fastForward("00:31");
    const final = sprint.locator(".final");
    await final.waitFor();
    assert.equal(await final.textContent(), "2");
    await page.waitForFunction(() => document.querySelector('[aria-label="Sprint score trend"]')?.dataset.points === "3");
    assert.equal(math.results.length, 1);
    assert.deepEqual({ score: math.results[0].score, wrong: math.results[0].wrong }, { score: 2, wrong: 0 });
    assert.ok(Math.abs(math.results[0].elapsed_ms - 30_000) < 50, `elapsed ${math.results[0].elapsed_ms}`);
    // R restarts from the results.
    await page.keyboard.press("r");
    await prompt.waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("multiple choice: keys 1–4 answer, a wrong pick costs a point, and the run records right minus wrong", async () => {
    const { page, problems, context, math } = await open("math", {
      clock: true,
      storage: { "kitty.math.mode": "sprint", "kitty.math.settings": JSON.stringify({ mode: "mc", duration_s: 30, ops: ["add", "mul"], focus: false }) },
    });
    const sprint = page.getByRole("group", { name: "Mental math sprint" });
    await sprint.getByText("+1 right, −1 wrong").waitFor();
    await sprint.getByRole("button", { name: "Start sprint" }).click();
    const choices = sprint.getByRole("group", { name: "Choices" });
    assert.deepEqual((await choices.getByRole("button").allTextContents()).map((text) => text.trim()), ["15", "26", "34", "415"]);
    await page.keyboard.press("1"); // 5: right
    await page.waitForFunction(() => document.querySelector("[data-prompt]")?.textContent === "12 × 4 =");
    await page.keyboard.press("1"); // 44: wrong
    await page.waitForFunction(() => document.querySelector("[data-prompt]")?.textContent === "81 − 27 =");
    await choices.getByRole("button", { name: "54" }).click(); // right
    assert.equal(await sprint.locator("[data-live-score]").textContent(), "1");
    await sprint.getByText("1 wrong").waitFor();
    await page.clock.fastForward("00:31");
    await sprint.locator(".final").waitFor();
    assert.equal(await sprint.locator(".final").textContent(), "1");
    assert.deepEqual({ score: math.results[0].score, wrong: math.results[0].wrong }, { score: 1, wrong: 1 });
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("lesson", () => {
  test("Example · Guided · Solo: the blank is highlighted, misses are marked, and three misses in a row end it early", async () => {
    const { page, problems, context, math } = await open("math");
    await page.getByRole("button", { name: "Start the lesson" }).click();
    const lesson = page.getByRole("region", { name: "Lesson" });
    const strip = lesson.getByRole("list", { name: "Lesson stages" });
    assert.equal(await strip.locator('[aria-current="step"]').textContent(), "Example");
    assert.equal(await strip.getByRole("button", { name: "Solo" }).isDisabled(), true, "solo opens before the guided steps");
    assert.ok(await lesson.locator(".steps .katex").count() >= 3, "the worked example's math is not rendered");
    await lesson.getByRole("button", { name: "Try one" }).click();
    const active = lesson.locator("li.active[data-blank]");
    await active.waitFor();
    const blank = lesson.getByRole("textbox", { name: "Fill the blank" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Fill the blank");
    await blank.fill("0.2");
    await blank.press("Enter");
    await lesson.getByText("Not quite: multiply each branch, then add.").waitFor();
    assert.match(await blank.getAttribute("class"), /miss/);
    await blank.fill("0.114");
    await blank.press("Enter");
    await lesson.getByText("Right.").waitFor();
    await lesson.getByRole("textbox", { name: "Fill the blank" }).fill("0.14");
    await lesson.getByRole("textbox", { name: "Fill the blank" }).press("Enter");
    await lesson.getByRole("button", { name: "Go solo" }).click();
    // Solo: one right, then three misses in a row.
    const answer = async (text) => {
      const box = lesson.getByRole("textbox", { name: "Your answer" });
      await box.fill(text);
      await box.press("Enter");
    };
    await lesson.getByText("Problem 1 of 5").waitFor();
    await answer("3/4");
    await lesson.locator('[data-tone="equal"]').waitFor();
    await lesson.getByRole("button", { name: /^Next/ }).click();
    for (const [index, label] of [[2, /^Next/], [3, /^Next/], [4, /^End the lesson/]]) {
      await lesson.getByText(`Problem ${index} of 5`).waitFor();
      await answer("1/2");
      await lesson.locator('[data-tone="different"]').waitFor();
      // Only the first answer is graded: a miss stays a miss.
      for (const retry of [1, 2]) {
        await answer("1/3");
        await lesson.locator('[data-tone="different"]').nth(retry).waitFor();
      }
      await lesson.getByRole("button", { name: label }).waitFor();
      if (index < 4) await lesson.getByRole("button", { name: label }).click();
    }
    await lesson.getByText("3 of 3 misses").waitFor();
    await lesson.getByRole("button", { name: /End the lesson/ }).click();
    await lesson.getByText("Take a break and try again.").waitFor();
    assert.equal(await lesson.locator("[data-lesson-result]").textContent(), "1 of 4 right");
    assert.equal(await lesson.locator("[data-mastery]").getAttribute("data-mastery"), "learning");
    assert.ok(math.answers.some((item) => item.problem_id === "guided-1") && math.answers.some((item) => item.problem_id === "guided-2"));
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("answers", () => {
  test("numbers and fractions are plain text with a live '3/7 ≈ 0.4286' echo; fractions compare exactly", async () => {
    const { page, problems, context } = await open("math");
    const card = await reviewTopic(page, "Fractions");
    await card.locator(".prompt .katex").waitFor();
    const box = card.getByRole("textbox", { name: "Your answer" });
    const echo = card.locator("[data-echo]");
    await box.pressSequentially("3/7");
    assert.equal((await echo.textContent()).trim(), "3/7 ≈ 0.4286");
    for (const [typed, shown] of [["6/14", "6/14 ≈ 0.4286"], ["0.43", "0.43 · 2 s.f."], ["42.86%", "42.86% = 0.4286"], ["1/8", "1/8 = 0.125"], ["three", "can't read “three” yet"]]) {
      await box.fill(typed);
      assert.equal((await echo.textContent()).trim(), shown, typed);
    }
    assert.equal(await card.getByRole("button", { name: /Check/ }).isDisabled(), true, "unreadable text can be checked");
    await box.fill("6/14");
    await box.press("Enter");
    const line = card.locator('[data-tone="equal"]');
    await line.waitFor();
    assert.match(await line.innerText(), /Correct\s*6\/14/);
    await line.locator(".katex").waitFor();
    await card.getByRole("button", { name: /^Next/ }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("algebra goes in a MathLive field with bundled assets; feedback names a common mistake, an undecided case and a pass", async () => {
    const { page, problems, foreign, context, math } = await open("math", {});
    const card = await reviewTopic(page, "Simplifying expressions");
    const field = card.locator("math-field");
    await field.waitFor();
    const enter = async (latex) => {
      await field.evaluate((node, value) => node.setValue(value), latex);
      await card.getByRole("button", { name: /Check/ }).click();
    };
    await enter("x+1");
    await card.locator('[data-tone="mistake"]').waitFor();
    assert.match(await card.locator('[data-tone="mistake"]').innerText(), /A common mistake[\s\S]*dropped the common factor 2/);
    await enter("2\\sqrt{(x+1)^2}");
    await card.locator('[data-tone="undecided"]').waitFor();
    assert.match(await card.locator('[data-tone="undecided"]').innerText(), /Couldn't decide[\s\S]*Not marked wrong/);
    // Enter in the field checks too.
    await field.evaluate((node) => node.setValue("2\\left(x+1\\right)"));
    await field.focus();
    await page.keyboard.press("Enter");
    await card.locator('[data-tone="equal"]').waitFor();
    assert.deepEqual(math.answers.map((item) => item.answer), ["x+1", "2\\sqrt{(x+1)^2}", "2\\left(x+1\\right)"]);
    // The first decided answer was wrong, so Explain my mistake is offered.
    await card.getByRole("button", { name: "Explain my mistake" }).waitFor();
    assert.deepEqual(foreign, [], "MathLive fetched something from another origin");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Explain my mistake: your working, then what is sent, to whom and for how much; only pressing Send sends it", async () => {
    const { page, problems, context, math } = await open("math", { ai: true });
    const runs = [];
    await context.route("**/api/ai/run", (route) => {
      runs.push(route.request().postDataJSON());
      return route.fulfill({ json: { task: { id: "task-1", kind: "openrouter-inference", status: "running", started_at: new Date().toISOString(), finished_at: null, result: null, error: null } } });
    });
    await context.route("**/api/tasks/task-1", (route) => route.fulfill({ json: {
      id: "task-1", kind: "openrouter-inference", status: "completed", started_at: new Date().toISOString(), finished_at: new Date().toISOString(), error: null,
      result: { text: "Your second line divides each term by $x$ instead of by $(x+1)$.", cost_usd: 0.0004 },
    } }));
    const card = await reviewTopic(page, "Fractions");
    assert.equal(await card.getByRole("button", { name: "Explain my mistake" }).count(), 0, "offered before any answer");
    const box = card.getByRole("textbox", { name: "Your answer" });
    await box.fill("1/2");
    await box.press("Enter");
    await card.locator('[data-tone="different"]').waitFor();
    await card.getByRole("button", { name: "Explain my mistake" }).click();
    const explain = page.getByRole("region", { name: "Explain my mistake" });
    await explain.getByRole("textbox", { name: "Your working" }).fill("3 red of 7\nP = 3/6 = 1/2");
    await explain.getByRole("button", { name: "Explain it" }).click();
    const review = explain.getByRole("group", { name: "Send to AI" });
    await review.getByText("test/math-model").waitFor();
    await review.getByText("at most $0.01").waitFor();
    await review.getByText("What is sent").click();
    await review.getByText("Only the problem, your answer and your working are sent.").waitFor();
    assert.deepEqual(math.explained, [{ problem_id: math.answers[0].problem_id, working: "3 red of 7\nP = 3/6 = 1/2" }]);
    assert.deepEqual(runs, [], "sent before Send was pressed");
    await review.getByRole("button", { name: "Cancel" }).click();
    await review.waitFor({ state: "detached" });
    await explain.getByRole("button", { name: "Explain it" }).click();
    await review.getByRole("button", { name: "Send" }).click();
    const bubble = explain.getByRole("note", { name: "Explanation" });
    await bubble.waitFor();
    assert.match(await bubble.innerText(), /divides each term by/);
    assert.deepEqual(runs, [{ effect_id: "a".repeat(32), digest: "b".repeat(64), confirmed: true, budget_usd: 0.01 }]);
    assert.ok(await bubble.locator(".katex").count() >= 2, "the explanation's math is not rendered");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("textbook", () => {
  test("a lesson's Textbook section lists the topic's exercises; a checked one has no ratings or Explain, a self-graded one reveals then rates 1–4", async () => {
    const { page, problems, context, math } = await open("math");
    await page.getByRole("button", { name: "Start the lesson" }).click();
    const lesson = page.getByRole("region", { name: "Lesson" });
    const book = lesson.getByRole("region", { name: "Textbook" });
    await book.waitFor();
    assert.deepEqual(await book.locator("[data-exercise]").evaluateAll((rows) => rows.map((row) => row.dataset.exercise)), ["gs.4.1.13", "gs.4.1.15", "gs.4.1.20"]);
    assert.match(await book.locator('[data-exercise="gs.4.1.20"]').innerText(), /a program[\s\S]*Due/);
    assert.match(await book.innerText(), /GNU Free Documentation License 1\.3/);
    assert.equal(await book.getByRole("button", { name: /^Show all/ }).count(), 0, "three exercises are cut short");

    // Numeric: checked like a generated problem, graded into its card; no ratings, no Explain.
    await book.getByRole("button", { name: /^4\.1\.13/ }).click();
    const card = lesson.locator('.textbook[data-graded="number"]');
    await card.getByText("Grinstead & Snell 4.1.13").waitFor();
    await card.getByText("Answer part (b).").waitFor();
    assert.match(await card.locator("[data-credit]").innerText(), /Grinstead and Snell's Introduction to Probability, Version dated 22 July 2006, GNU Free Documentation License 1\.3/);
    const box = card.getByRole("textbox", { name: "Your answer" });
    await box.fill("1/2");
    await box.press("Enter");
    await card.locator('[data-tone="different"]').waitFor();
    await box.fill("2/5");
    await box.press("Enter");
    await card.locator('[data-tone="equal"]').waitFor();
    await card.locator('[data-tone="equal"] .answer .katex').waitFor();
    await card.locator("[data-next-review]").waitFor();
    assert.equal(await card.getByRole("button", { name: "Explain my mistake" }).count(), 0, "Explain offered for the book's text");
    assert.equal(await card.getByRole("group", { name: "How did it go?" }).count(), 0, "ratings on a checked exercise");
    assert.deepEqual(math.textbookAnswers.map((item) => item.answer), ["1/2", "2/5"]);

    // Self-graded: work it, Reveal (no answer key), then Again … Easy; 3 is Good.
    await lesson.getByRole("button", { name: "Back to the lesson" }).click();
    await book.getByRole("button", { name: /^4\.1\.15/ }).click();
    const self = lesson.locator('.textbook[data-graded="self"]');
    await self.getByText("Grinstead & Snell 4.1.15, a harder one").waitFor();
    assert.equal(await self.getByRole("textbox").count(), 0);
    assert.equal(await self.getByRole("group", { name: "How did it go?" }).count(), 0, "rated before the reveal");
    await self.getByRole("button", { name: /^I have worked it/ }).click();
    await self.getByText("It uses Bayes' rule. The book prints no answer.").waitFor();
    const ratings = self.getByRole("group", { name: "How did it go?" });
    assert.deepEqual((await ratings.getByRole("button").allTextContents()).map((text) => text.trim()), ["Again1", "Hard2", "Good3", "Easy4"]);
    await page.keyboard.press("3");
    await self.locator("[data-next-review]").waitFor();
    assert.deepEqual(math.ratings, [{ exercise_id: "gs.4.1.15", rating: 3 }]);
    assert.equal(await ratings.count(), 0, "rated twice");
    assert.equal(await self.getByRole("button", { name: "Explain my mistake" }).count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("own books", () => {
  test("Books: log a reference with confidence and topic, due first; review, edit and delete", async () => {
    const { page, problems, context, math } = await open("math");
    await tabs(page).waitFor({ timeout: 90_000 });
    await openPanel(page, "Books, 1 due");
    const drawer = panel(page, "Books");
    await drawer.getByRole("button", { name: "Log a problem" }).click();
    const form = drawer.getByRole("form", { name: "Log a book problem" });
    const rows = () => drawer.locator("[data-entry]").evaluateAll((items) => items.map((item) => [item.dataset.entry, item.dataset.due === "true"]));
    assert.deepEqual(await rows(), [["1", true], ["2", false]], "due entries come first");

    // Log one: book from the suggestions, a duplicate is refused, then the new reference.
    await form.getByRole("textbox", { name: "Book" }).fill("bl");
    await form.getByRole("group", { name: "Books you've logged" }).getByRole("button", { name: "Blitzstein & Hwang" }).click();
    assert.equal(await form.getByRole("textbox", { name: "Book" }).inputValue(), "Blitzstein & Hwang");
    await form.getByRole("textbox", { name: "Section" }).fill("2.3");
    await form.getByRole("textbox", { name: "Problem" }).fill("14");
    const save = form.getByRole("button", { name: "Log it" });
    assert.equal(await save.isDisabled(), true, "saves without a confidence");
    await form.getByRole("radio", { name: /Shaky/ }).click();
    await save.click();
    await form.getByRole("alert").getByText("That problem is already logged").waitFor();
    await form.getByRole("textbox", { name: "Section" }).fill("3.1");
    await form.getByRole("textbox", { name: "Problem" }).fill("22");
    await form.getByRole("textbox", { name: "My answer" }).fill("1/6");
    await form.getByRole("combobox", { name: "Topic" }).click();
    await page.getByRole("searchbox", { name: "Search Topic" }).fill("bayes");
    await page.getByRole("option", { name: /Bayes' rule/ }).click();
    await save.click();
    await drawer.locator('[data-entry="3"]').waitFor();
    assert.deepEqual(math.bookCalls.filter((call) => call.path === "/books" && call.body).at(-1).body,
      { book: "Blitzstein & Hwang", problem: "22", confidence: 2, section: "3.1", answer: "1/6", topic_id: "bayes" });
    assert.match(await drawer.locator('[data-entry="3"]').innerText(), /Blitzstein & Hwang · 3\.1 · #22[\s\S]*Bayes' rule/);
    await form.waitFor({ state: "detached" });

    // Review the due one, updating my answer.
    const due = drawer.locator('[data-entry="1"]');
    await due.getByRole("button", { name: /^Blitzstein & Hwang · 2\.3 · #14/ }).first().click();
    await due.getByText("Last time you got 3/8").waitFor();
    await due.getByRole("textbox", { name: "New answer" }).fill("5/16");
    await due.getByRole("button", { name: "Good" }).click();
    await page.waitForFunction(() => !document.querySelector('[data-entry="1"][data-due]'));
    assert.deepEqual(math.bookCalls.find((call) => call.path === "/books/1/ratings").body, { rating: 3, answer: "5/16" });

    // Edit the Green Book entry's section.
    const green = drawer.locator('[data-entry="2"]');
    await green.getByRole("button", { name: /actions$/ }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const edit = green.getByRole("form", { name: "Edit Green Book · #7" });
    await edit.getByRole("textbox", { name: "Section" }).fill("1");
    await edit.getByRole("button", { name: "Save" }).click();
    await green.getByText("Green Book · 1 · #7").waitFor();
    assert.equal(math.bookCalls.find((call) => call.path === "/books/2").body.section, "1");

    // Delete the new one, after a confirmation.
    const added = drawer.locator('[data-entry="3"]');
    await added.getByRole("button", { name: /actions$/ }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await added.getByRole("group", { name: "Confirm delete" }).getByRole("button", { name: "Delete" }).click();
    await added.waitFor({ state: "detached" });
    assert.deepEqual((await rows()).map(([id]) => id).sort(), ["1", "2"]);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("mixed review", () => {
  /** Mixed review's row in the ⋯ menu, open. */
  const choice = async (page) => {
    await page.getByRole("button", { name: "More", exact: true }).click();
    return page.getByRole("menuitemradio", { name: "Mixed review" });
  };

  test("before 5 topics are mastered, Practice is whatever is next and mixed review waits", async () => {
    const { page, problems, context } = await open("math");
    await page.getByRole("button", { name: "Start the lesson" }).waitFor({ timeout: 90_000 });
    assert.equal(await (await choice(page)).getAttribute("aria-disabled"), "true");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("once open it is Practice's default: topics, a textbook card and an own-book entry in order, never one strategy twice in a row; turning it off is remembered", async () => {
    const { page, problems, context } = await open("math", { mixed: true });
    await tabs(page).waitFor({ timeout: 90_000 });
    const seen = [];
    for (let index = 0; index < 5; index += 1) {
      const item = page.locator(`[data-mixed-item="${index}"]`);
      await item.waitFor();
      const { kind, strategy } = await item.evaluate((node) => ({ kind: node.dataset.kind, strategy: node.dataset.strategy }));
      seen.push([kind, strategy]);
      assert.equal(await item.locator("[data-mixed-progress]").textContent(), `${index + 1} of 5`);
      const next = item.getByRole("button", { name: index === 4 ? /^Finish/ : /^Next/ });
      if (kind === "topic") {
        const box = item.getByRole("textbox", { name: "Your answer" });
        await box.fill("3/7");
        await box.press("Enter");
        await item.locator('[data-tone="equal"]').waitFor();
      } else if (kind === "textbook") {
        await item.getByText("Grinstead & Snell 4.1.20").waitFor();
        await item.getByRole("button", { name: /^I have worked it/ }).click();
        await page.keyboard.press("2");
      } else {
        await item.getByText("Blitzstein & Hwang · 2.3 · #14").waitFor();
        await item.getByText("Last time you got 3/8").waitFor();
        await item.getByRole("button", { name: "Good" }).click();
      }
      await next.click();
    }
    assert.deepEqual(seen.map(([kind]) => kind), ["topic", "textbook", "topic", "book", "topic"]);
    for (let index = 1; index < seen.length; index += 1) assert.notEqual(seen[index][1], seen[index - 1][1], `two ${seen[index][1]} in a row`);
    const done = page.locator("[data-mixed-done]");
    await done.getByRole("heading", { name: "Round done" }).waitFor();
    // Turned off, it stays off after a reload, and comes back on request.
    await (await choice(page)).click();
    await page.getByRole("button", { name: "Start the lesson" }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Start the lesson" }).waitFor({ timeout: 90_000 });
    await (await choice(page)).click();
    await page.locator('[data-mixed-item="0"]').waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("the full topic graph", () => {
  test("80 topics open on the selected topic's strand with other strands' prerequisites faint; All strands shows every topic", async () => {
    const { page, problems, context } = await open("math", { full: true });
    await page.getByRole("button", { name: "Topics", exact: true }).click({ timeout: 90_000 });
    const graph = page.getByRole("group", { name: "Topic graph" });
    await graph.waitFor();
    const drawer = page.getByRole("complementary", { name: "Topics" });
    const strand = drawer.getByRole("combobox", { name: "Strand" });
    // Up next is the furthest learning topic, Modular inverses: Discrete math.
    assert.match(await strand.innerText(), /Discrete math/);
    const nodes = () => graph.locator("[data-topic]").evaluateAll((items) => items.map((item) => [item.dataset.topic, item.dataset.outside === "true"]));
    const discrete = await nodes();
    assert.equal(discrete.filter(([, outside]) => !outside).length, 11);
    assert.deepEqual(discrete.filter(([, outside]) => outside).map(([id]) => id).sort(),
      ["arith.add-sub", "arith.division", "arith.powers-of-two", "arith.times-tables", "count.combinations"]);
    await strand.click();
    await page.getByRole("option", { name: /Linear algebra/ }).click();
    await graph.locator('[data-topic="linalg.eigen2"]').waitFor();
    assert.equal((await nodes()).filter(([, outside]) => !outside).length, 11);
    assert.equal(await page.evaluate(() => localStorage.getItem("kitty.math.strand")), "linalg");
    await graph.getByRole("button", { name: /^2 × 2 eigenvalues/ }).click();
    await drawer.getByRole("region", { name: "2 × 2 eigenvalues details" }).waitFor();
    await strand.click();
    await page.getByRole("option", { name: /All strands/ }).click();
    await page.waitForFunction(() => document.querySelectorAll("[data-topic]").length === 80);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("against the real demo backend", () => {
  test("Grinstead & Snell exercises are checked and rated, and a book problem logged, reviewed and deleted, through the real /api/math routes", async () => {
    const { page, problems, context } = await open("math", { fixture: false });
    await page.getByRole("button", { name: "Start the lesson" }).click();
    const lesson = page.getByRole("region", { name: "Lesson" });
    const book = lesson.getByRole("region", { name: "Textbook" });
    await book.locator("[data-exercise]").first().waitFor();
    assert.match(await book.locator(".credit").innerText(), /Introduction to Probability, .+, GNU Free Documentation License/);
    // Six at first; the rest on request.
    assert.equal(await book.locator("[data-exercise]").count(), 6);
    await book.getByRole("button", { name: /^Show all \d+$/ }).click();
    assert.ok(await book.locator("[data-exercise]").count() > 6);

    // A checked exercise: 1.2.7's answer is 11/12, its canonical TeX typeset.
    await book.getByRole("button", { name: /^1\.2\.7/ }).click();
    const numeric = lesson.locator('.textbook[data-graded="number"]');
    const box = numeric.getByRole("textbox", { name: "Your answer" });
    await box.fill("11/12");
    await box.press("Enter");
    await numeric.locator('[data-tone="equal"] .answer .katex').waitFor();
    await numeric.locator("[data-next-review]").waitFor();
    assert.equal(await numeric.getByRole("group", { name: "How did it go?" }).count(), 0);

    // The first never-reviewed self-graded exercise: reveal, rate Good, and it is scheduled.
    await lesson.getByRole("button", { name: "Back to the lesson" }).click();
    const id = await page.evaluate(async () => (await (await fetch("/api/math/textbook?topic_id=prob.basic", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).exercises.find((item) => item.graded === "self" && !item.card).id);
    await book.locator(`[data-exercise="${id}"]`).getByRole("button").click();
    const self = lesson.locator(`.textbook[data-exercise="${id}"][data-graded="self"]`);
    await self.getByRole("button", { name: /^I have worked it/ }).click();
    await self.getByText(/The book prints no answer\.$/).waitFor();
    await page.keyboard.press("3");
    await self.locator("[data-next-review]").waitFor();
    await lesson.getByRole("button", { name: "Back to the lesson" }).click();
    assert.match(await book.locator(`[data-exercise="${id}"]`).innerText(), /in \d+ days?/);

    // Books: log, refuse a duplicate, review, delete.
    await openPanel(page, "Books");
    const drawer = panel(page, "Books");
    const form = drawer.getByRole("form", { name: "Log a book problem" });
    const fill = async (confidence) => {
      await drawer.getByRole("button", { name: "Log a problem" }).click();
      await form.getByRole("textbox", { name: "Book" }).fill("End-to-end Book");
      await form.getByRole("textbox", { name: "Section" }).fill("1.1");
      await form.getByRole("textbox", { name: "Problem" }).fill("3");
      await form.getByRole("radio", { name: confidence }).click();
    };
    await fill(/Confident/);
    await form.getByRole("textbox", { name: "My answer" }).fill("1/4");
    await form.getByRole("combobox", { name: "Topic" }).click();
    await page.getByRole("searchbox", { name: "Search Topic" }).fill("equally");
    await page.getByRole("option", { name: /Equally likely outcomes/ }).click();
    await form.getByRole("button", { name: "Log it" }).click();
    const entry = drawer.locator("[data-entry]", { hasText: "End-to-end Book · 1.1 · #3" });
    await entry.waitFor();
    assert.match(await entry.innerText(), /Next in \d+ days?, Equally likely outcomes/);
    await fill(/Shaky/);
    await form.getByRole("button", { name: "Log it" }).click();
    await form.getByRole("alert").getByText(/already logged/).waitFor();
    await entry.getByRole("button", { name: /^End-to-end Book/ }).first().click();
    await entry.getByText("Last time you got 1/4").waitFor();
    await entry.getByRole("button", { name: "Easy" }).click();
    await entry.getByRole("group", { name: "Rate it" }).waitFor({ state: "detached" });
    await entry.getByRole("button", { name: /actions$/ }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await entry.getByRole("group", { name: "Confirm delete" }).getByRole("button", { name: "Delete" }).click();
    await entry.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("launchers", () => {
  test("Ctrl K 'Mental math sprint' and 'Next math lesson' open Math on that mode", async () => {
    const { page, problems, context } = await open("notes");
    await page.getByRole("heading", { name: "Notes", level: 1 }).waitFor({ timeout: 90_000 });
    const palette = async (text, label) => {
      await page.keyboard.press("Control+k");
      const dialog = page.getByRole("dialog", { name: "Search rika!" });
      await dialog.getByRole("combobox").fill(text);
      await dialog.getByRole("option", { name: new RegExp(label) }).first().click();
      await dialog.waitFor({ state: "detached" });
    };
    await palette("mental", "Mental math sprint");
    await page.getByRole("group", { name: "Mental math sprint" }).getByRole("button", { name: "Start sprint" }).waitFor();
    assert.equal(await tabs(page).getByRole("button", { name: "Sprint" }).getAttribute("aria-current"), "page");
    await palette("next math", "Next math lesson");
    await page.getByRole("region", { name: "Lesson" }).getByRole("heading", { name: "Bayes' rule" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("with focus practice on, a sprint starts the focus timer on the class Math", async () => {
    const { page, problems, context } = await open("math", {
      storage: { "kitty.math.mode": "sprint", "kitty.math.settings": JSON.stringify({ mode: "zetamac", duration_s: 30, ops: ["add"], focus: true }) },
    });
    try {
      await page.getByRole("group", { name: "Mental math sprint" }).getByRole("button", { name: "Start sprint" }).click();
      await page.waitForResponse((response) => response.url().endsWith("/api/study/timer") && response.request().method() === "POST" && response.ok());
      const timer = await page.evaluate(async () => (await (await fetch("/api/study/timer", { cache: "no-store", headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).timer);
      const subjects = await page.evaluate(async () => (await (await fetch("/api/study/subjects", { cache: "no-store", headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).subjects);
      assert.equal(timer.status, "running");
      assert.equal(subjects.find((subject) => subject.id === timer.subject_id)?.name, "Math");
    } finally {
      // The demo backend is shared by this file's tests: leave the timer idle.
      await page.evaluate(async () => {
        const { timer } = await (await fetch("/api/study/timer", { cache: "no-store", headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json();
        await fetch("/api/study/timer", { method: "POST", headers: { "Content-Type": "application/json", "X-Kitty-Request": "1", "X-Kitty-Secret": window.__KITTY_UI_SECRET__ },
          body: JSON.stringify({ action: "stop", revision: timer.revision, request_id: crypto.randomUUID() }) });
      });
    }
    assert.deepEqual(problems, []);
    await context.close();
  });
});
