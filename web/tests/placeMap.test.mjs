import { test } from "node:test";
import assert from "node:assert/strict";
import { placeMap } from "../src/lib/placeMap.ts";
import { placeSections } from "../src/lib/places.ts";

const ALL = ["workspace", "applyai", "resume", "math", "brain", "terminal"];
const draw = (enabled, counts = new Map(), external = []) => placeMap(placeSections(enabled, external), counts);
const added = { module: "outreach", version: "1", id: "professors", label: "Professors", icon: "study", group: "jobs", first: false, ui: "element", script: "/x.js", tag: "x-y" };

test("the map holds each of the sidebar's places once, Home and the Brain aside, and opens them where the sidebar does", () => {
  const { nodes } = draw(ALL);
  assert.deepEqual(nodes.map((node) => node.id).sort(),
    ["calendar", "flashcards", "goals", "jobs", "math", "notes", "resumes", "rika", "study", "terminal"]);
  assert.equal(nodes.find((node) => node.id === "jobs").href, "#jobs");
});

test("every line joins two places that are drawn, and no place stands alone", () => {
  for (const enabled of [ALL, ["workspace"], ["applyai"], ["resume"], ["workspace", "applyai"]]) {
    const { nodes, links } = draw(enabled, new Map(), [added]);
    const drawn = new Set(nodes.map((node) => node.id));
    for (const link of links) assert.ok(drawn.has(link.source) && drawn.has(link.target), `${link.source} → ${link.target}`);
    for (const id of drawn) assert.ok(links.some((link) => link.source === id || link.target === id), `${id} stands alone with ${enabled}`);
  }
  assert.doesNotThrow(() => draw([]));
});

test("a place counts what all its pages hold; an add-on is a place too", () => {
  const { nodes } = draw(["applyai", "workspace"], new Map([["pipeline", 4], ["questions", 9], ["sheets", 2]]), [added]);
  assert.equal(nodes.find((node) => node.id === "jobs").detail, "13 in all");
  assert.equal(nodes.find((node) => node.id === "notes").detail, "2 in all", "the kinds of notes inside the page count too");
  assert.equal(nodes.find((node) => node.label === "Professors").href, "#m/outreach/professors");
});
