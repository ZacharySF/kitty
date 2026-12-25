// Run with Node >=22.6: node --experimental-strip-types --test tests/icons.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {ICONS} from '../src/lib/icons.ts';
import {navigation} from '../src/lib/workspace.ts';

test('every page has its own drawn icon, never the fallback for an unknown name', () => {
  for (const item of navigation) assert.ok(ICONS[item.icon], `${item.id} uses missing icon "${item.icon}"`);
});

test('the names add-on modules may already use still draw something', () => {
  // docs/MODULES.md: an add-on names a rika! icon; dropping one would turn its page's icon into the generic one.
  for (const name of ['atlas', 'today', 'goals', 'aspire', 'calendar', 'study', 'math', 'flashcards', 'notes', 'quick-notes', 'sheets', 'schema', 'ai',
    'terminal', 'kitty', 'jobs', 'queue', 'applications', 'favorites', 'resumes', 'sources', 'inbox', 'settings', 'reports', 'mail', 'questions', 'clock', 'shield'])
    assert.ok(ICONS[name], name);
});

test('a joined shape starts from an absolute point, so no stroke drifts off the grid', () => {
  // A relative "m" after another shape starts from where that one ended: the × lost its second stroke that way.
  // (The pen-only hand is one drawing with relative moves of its own.)
  for (const [name, path] of Object.entries(ICONS)) if (name !== 'pen-only') assert.doesNotMatch(path, /[a-zA-Z0-9.\s]m/, `${name} has a relative start inside it`);
});
