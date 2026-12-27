// Why a pinned model gets no pictures.
import test from "node:test";
import assert from "node:assert/strict";
import { blindModel } from "../src/lib/rika/models.ts";

test("only a pinned model known to read no pictures is named", () => {
  const catalog = { provider: "omp", auto: [], models: [
    { id: "x/eyes", label: "Vendor: Claude Eyes 5", thinking: [], pictures: true }, { id: "x/words", label: "Vendor: Words 2", thinking: [], pictures: false },
    { id: "x/old", label: "Old", thinking: [] }] };
  assert.equal(blindModel(catalog, "x/words"), "Words 2 can't read pictures. Choose Auto or another model.");
  for (const model of ["", "x/eyes", "x/old", "x/unlisted"]) assert.equal(blindModel(catalog, model), "");
  assert.equal(blindModel(null, "x/words"), "");
});
