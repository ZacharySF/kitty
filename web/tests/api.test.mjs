// How every page asks the server (src/lib/api.ts): what counts as an answer.
import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../src/lib/api.ts";

const answer = (body, status = 200) => (globalThis.fetch = async () => new Response(body, { status }));

test("an answer is its data; a refusal, and an answer cut short, is an error and never data", async () => {
  answer('{"events":[]}');
  assert.deepEqual(await api("/calendar"), { events: [] });
  answer('{"error":"The disk is full."}', 500);
  await assert.rejects(api("/calendar"), { message: "The disk is full.", status: 500 });
  answer("<html>", 502);
  await assert.rejects(api("/calendar"), { message: "Request failed (502)", status: 502 });
  // The server went away while it was answering.
  answer('{"events":[{"id":');
  await assert.rejects(api("/calendar"), { message: "The answer was cut short" });
});
