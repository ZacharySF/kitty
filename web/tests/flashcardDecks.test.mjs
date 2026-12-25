// Run with Node >=22.6: node --test tests/flashcardDecks.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { cardStatus, deckChain, deckTones, known } from "../src/lib/flashcards/decks.ts";

test("a deck keeps its two colours, and they are never the same one twice", () => {
  assert.deepEqual(deckTones(7), deckTones(7));
  for (let id = 1; id <= 60; id += 1) {
    const [first, second] = deckTones(id);
    assert.match(first, /^var\(--c[1-6]\)$/);
    assert.match(second, /^var\(--c[1-6]\)$/);
    assert.notEqual(first, second, `deck ${id}`);
  }
  assert.equal(new Set([1, 2, 3, 4, 5, 6].map((id) => deckTones(id)[0])).size, 6, "neighbouring decks share a colour");
});

test("a deck's path runs from its outermost deck", () => {
  const decks = [{ id: 1, parent_id: null }, { id: 2, parent_id: 1 }, { id: 3, parent_id: 2 }];
  assert.deepEqual(deckChain(decks, 3).map((deck) => deck.id), [1, 2, 3]);
  assert.deepEqual(deckChain(decks, 9), []);
  assert.deepEqual(deckChain([{ id: 1, parent_id: 2 }, { id: 2, parent_id: 1 }], 1).map((deck) => deck.id), [2, 1], "a loop never ends");
});

test("known counts the cards that reached a review interval", () => {
  assert.deepEqual(known({ new: 5, learning: 1, young: 3, mature: 1 }), { known: 4, total: 10 });
  assert.deepEqual(known({ new: 0, learning: 0, young: 0, mature: 0 }), { known: 0, total: 0 });
});

test("a row says when its card comes back", () => {
  const now = Date.parse("2026-11-04T12:00:00Z");
  const label = (card) => cardStatus({ state: "review", due: "2026-11-04T12:00:00Z", suspended: 0, buried_until: null, leech: 0, ...card }, now).label;
  assert.equal(label({ state: "new" }), "New");
  assert.equal(label({ due: "2026-11-01T00:00:00Z" }), "Due");
  assert.equal(label({ state: "learning", due: "2026-11-04T12:10:00Z" }), "Today");
  assert.equal(label({ due: "2026-11-05T13:00:00Z" }), "Tomorrow");
  assert.equal(label({ due: "2026-11-16T12:00:00Z" }), "12 days");
  assert.equal(label({ suspended: 1 }), "Suspended");
  assert.equal(label({ suspended: 1, leech: 1 }), "Leech");
  assert.equal(label({ buried_until: "2026-11-05T00:00:00Z" }), "Buried");
});
