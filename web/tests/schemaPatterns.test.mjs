// The build schema's patterns are matched by rika-server's small regex reader
// (server/src/builds/regex.rs), which refuses anything beyond an optional ^, literals and
// [...] classes with *, +, ?, {n} or {m,n}, and an optional $: an alternation (|) or a group
// there makes rika-server panic at start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = JSON.parse(readFileSync(new URL('../../src/kitty/core/builds/kitty-build.schema.json', import.meta.url), 'utf8'));
const ATOM = String.raw`(?:\[[^\]^\\]+\]|[^.*+?()|{}\\^$\[\]])(?:[*+?]|\{\d+(?:,\d+)?\})?`;
const SUBSET = new RegExp(String.raw`^\^?(?:${ATOM})*\$?$`);

function* patterns(node, path = '') {
  if (Array.isArray(node)) for (const [index, item] of node.entries()) yield* patterns(item, `${path}/${index}`);
  else if (node && typeof node === 'object')
    for (const [key, value] of Object.entries(node)) {
      if (key === 'pattern' && typeof value === 'string') yield [path, value];
      else yield* patterns(value, `${path}/${key}`);
    }
}

test('every schema pattern is one rika-server can compile', () => {
  const found = [...patterns(schema)];
  assert.ok(found.length > 5);
  for (const [path, pattern] of found) assert.match(pattern, SUBSET, `${path}: ${pattern}`);
  // The subset check itself refuses what the server refuses.
  for (const bad of ['^$|^[a-z]$', '^(ab)?$', '^a.b$']) assert.doesNotMatch(bad, SUBSET);
});
