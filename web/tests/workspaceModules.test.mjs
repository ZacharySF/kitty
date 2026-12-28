// Run with Node >=22.6: node --experimental-strip-types --test tests/workspaceModules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {missingPack,shortcutsFor,viewEnabled} from '../src/lib/workspace.ts';

test('a page is open while the module that owns it is on; the core pages always are',()=>{
  for(const view of ['today','goals','rika','settings']) assert.equal(viewEnabled(view,[]),true,view);
  assert.equal(viewEnabled('study',['applyai']),false);
  assert.equal(viewEnabled('study',['workspace']),true);
  for(const view of ['herdr','agent-skills']){
    assert.equal(viewEnabled(view,['terminal']),true);
    assert.equal(viewEnabled(view,['applyai','workspace']),false);
  }
});

test('keyboard help lists only reachable shortcuts',()=>{
  const titles=(enabled)=>shortcutsFor(enabled).map(group=>group.title);
  assert.deepEqual(titles([]),['Everywhere','Home']);
  assert.ok(titles(['brain']).includes('Brain'));
  assert.ok(titles(['voice']).includes('Talk to Rika'));
  assert.ok(titles(['workspace']).includes('Calendar'));
  assert.ok(!titles(['workspace']).includes('Finding jobs'));
  assert.ok(titles(['applyai']).includes('Finding jobs'));
  assert.ok(!titles(['applyai']).includes('Calendar'));
  const keys=(enabled)=>shortcutsFor(enabled).flatMap(group=>group.shortcuts.map(([key])=>key));
  // Ctrl + X / C / V are the clipboard's.
  for (const enabled of [[], ['applyai'], ['workspace']])
    assert.ok(!keys(enabled).some((key)=>/Ctrl \+ [XCV]\b/.test(key)), 'a clipboard chord is listed');
  assert.ok(keys(['workspace']).includes('Ctrl + N')&&keys(['workspace']).includes('Ctrl + Shift + N'));
  assert.ok(!keys(['applyai']).includes('Ctrl + N'), 'note chords need the workspace module');
  assert.ok(keys(['math']).includes('Ctrl + Space'));
  assert.ok(!keys(['workspace']).includes('Ctrl + Space'), 'home\'s way to Math needs Math');
});

test('with Flashcards and Math off the keyboard help says nothing of cards, reviews or math',()=>{
  const off=['applyai','resume','workspace','learnharness','terminal','voice','brain'];
  assert.doesNotMatch(JSON.stringify(shortcutsFor(off)),/flash|\bcards\b|review|math|sprint|lesson/i);
  assert.ok(shortcutsFor([...off,'flashcards']).some(group=>group.title==='Flashcards'));
  assert.ok(shortcutsFor([...off,'math']).some(group=>group.title==='Math'));
});

test('Flashcards, Math and LearnHarness are their own modules, and a view whose pack is missing names it',()=>{
  assert.equal(viewEnabled('flashcards',['workspace']),false);
  assert.equal(viewEnabled('flashcards',['flashcards']),true);
  assert.equal(viewEnabled('math',['workspace']),false);
  assert.equal(viewEnabled('math',['math']),true);
  assert.equal(viewEnabled('learnharness',['learnharness']),true);
  assert.equal(missingPack('math',['math','herdr']),'math');
  assert.equal(missingPack('herdr',['herdr']),'herdr');
  assert.equal(missingPack('agent-skills',['herdr']),null);
  assert.equal(missingPack('math',[]),null);
  assert.equal(missingPack('notes',['math']),null);
});
