// The resume editor (packages/resume-editor) keeps no copy of the reviewer's rules: every name it uses has to be there.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("..", import.meta.url), uses = [...readFileSync(new URL("packages/resume-editor/score.js", root), "utf8").matchAll(/^export \{ (.+) \} from "\/repo\/(.+)";$/gm)];
assert.ok(uses.length > 8, "score.js names what it uses");
for (const [, names, file] of uses) {
  const has = await import(new URL(file, root));
  for (const name of names.split(", ")) assert.ok(name.split(" as ")[0] in has, `${file} no longer has ${name}, which the resume editor uses`);
}
console.log("resume editor ok");
