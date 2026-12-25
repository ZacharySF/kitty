// Run with Node >=22.6: node --test tests/flashcardDrafts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { grounded, readDrafts } from "../src/lib/flashcards/drafts.ts";

const NOTES = "SN2 inverts the stereocentre,\n  because the nucleophile attacks from behind.";
const card = (extra) => ({ front: "What does SN2 do?", back: "Inverts it.", source_quote: "SN2 inverts the stereocentre, because", tags: ["orgo", "two words", 4], ...extra });

test("a quote counts whatever the line breaks in the notes", () => {
  assert.equal(grounded("stereocentre, because the", NOTES), true);
  assert.equal(grounded("retains the stereocentre", NOTES), false);
  assert.equal(grounded("  ", NOTES), false);
});

test("drafts are read out of a fenced reply, unsaved, with only usable tags", () => {
  const reply = `\`\`\`json\n${JSON.stringify({ cards: [card()] })}\n\`\`\``;
  assert.deepEqual(readDrafts(reply, NOTES), [{ front: "What does SN2 do?", back: "Inverts it.", quote: "SN2 inverts the stereocentre, because", tags: ["orgo"], saved: false }]);
});

test("one card that quotes something else keeps the whole reply out", () => {
  const reply = JSON.stringify({ cards: [card(), card({ source_quote: "E2 needs a strong base" })] });
  assert.throws(() => readDrafts(reply, NOTES), /not in your notes/);
  assert.throws(() => readDrafts(JSON.stringify({ cards: "none" }), NOTES), /no list of cards/);
  assert.throws(() => readDrafts(JSON.stringify({ cards: [card({ back: 3 })] }), NOTES), /can't be read/);
});
