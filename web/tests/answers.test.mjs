import assert from "node:assert/strict";
import { test } from "node:test";
import { answerFor, readAnswers, withAnswer } from "../src/lib/answers.ts";

// What the server's yaml.safe_dump writes for these answers.
const FILE = String.raw`answers:
- question: What's your rate?
  answer: '$25: per hour'
  category: null
  match:
  - pay rate
  - hourly
  companies: []
- question: 'Describe a project where you optimized code for performance, and say
    in detail what you measured: before and after'
  answer: 'First line of a long answer that goes on past eighty columns so that PyYAML
    folds it.


    Second paragraph: with colon, "quotes" and it''s fine — é.

    '
  match: []
- question: "Tab\tthere\a and a much longer double quoted line that will be folded\
    \ with a backslash somewhere about here"
  answer: 'Line one

    Line two'
- question: Have you interviewed here?
  answer: 'Yes'
  match: []
  companies:
  - Ridgeline Capital
- question: Plain words that go on for so long that PyYAML has to fold them on to
    a second line of the file
  answer: Same here plain words that go on for so long that PyYAML has to fold them
    on to a second line
`;

test("saved answers read as they were written: quotes, folded lines and paragraphs", () => {
  const answers = readAnswers(FILE);
  assert.deepEqual(answers.map(({ question, answer }) => [question, answer]), [
    ["What's your rate?", "$25: per hour"],
    ["Describe a project where you optimized code for performance, and say in detail what you measured: before and after",
      "First line of a long answer that goes on past eighty columns so that PyYAML folds it.\n\nSecond paragraph: with colon, \"quotes\" and it's fine — é.\n"],
    ["Tab\tthere\x07 and a much longer double quoted line that will be folded with a backslash somewhere about here", "Line one\nLine two"],
    ["Have you interviewed here?", "Yes"],
    ["Plain words that go on for so long that PyYAML has to fold them on to a second line of the file",
      "Same here plain words that go on for so long that PyYAML has to fold them on to a second line"],
  ]);
  assert.deepEqual(answers[0].match, ["pay rate", "hourly"]);
  assert.deepEqual(answers[3].only, ["Ridgeline Capital"]);
  assert.deepEqual(readAnswers("answers: []\n"), []);
});

test("changing one answer leaves the rest of the file alone", () => {
  const before = readAnswers(FILE);
  const changed = withAnswer(FILE, before[1], 'Short: "now"\nand two lines');
  assert.deepEqual(changed.split("\n").filter((line) => !FILE.includes(line)), [String.raw`  answer: "Short: \"now\"\nand two lines"`]);
  const after = readAnswers(changed);
  assert.equal(after[1].answer, 'Short: "now"\nand two lines');
  const strip = ({ question, answer, match, only }) => ({ question, answer, match, only });
  assert.deepEqual(after.filter((_, index) => index !== 1).map(strip), before.filter((_, index) => index !== 1).map(strip));
});

test("a question gets its own answer, then one whose phrase it contains; never one kept for a company", () => {
  const answers = readAnswers(FILE);
  assert.equal(answerFor("what's your rate", answers)?.answer, "$25: per hour");
  assert.equal(answerFor("What is your expected hourly rate?", answers)?.answer, "$25: per hour");
  assert.equal(answerFor("Have you interviewed here?", answers), undefined);
  assert.equal(answerFor("Anything else?", answers), undefined);
});
