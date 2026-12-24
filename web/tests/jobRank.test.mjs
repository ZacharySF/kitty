import assert from "node:assert/strict";
import { test } from "node:test";
import { dollars, outcome } from "../src/lib/jobs/rank.ts";

test("a small price is never rounded to nothing", () => {
  assert.deepEqual([0, 0.0042, 0.3, 5].map(dollars), ["$0", "$0.0042", "$0.30", "$5.00"]);
});

test("a finished run says what it ranked, what it cost and what it left out", () => {
  assert.equal(outcome({ mode: "rules", rules_set: 1, cost_usd: 0 }), "1 job ranked for $0");
  assert.equal(outcome({ mode: "now", applied: 8, cached_applied: 2, rules_set: 0, cost_usd: 0.31, skipped_for_cap: 4, error_count: 1 }),
    "10 jobs ranked for $0.31, 4 left out by the limit, 1 failed");
  assert.equal(outcome({ mode: "batch", sent: 12 }), "12 jobs sent; collect the results later");
  assert.equal(outcome({ batches: [] }), "No results ready yet");
  assert.equal(outcome({ status: "stale", error: "Inputs changed." }), "Inputs changed.");
});
