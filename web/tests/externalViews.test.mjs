// Add-on (external) module views next to the built-in ones. Synthetic module ids only.
// Run with Node >=22.6: node --test tests/externalViews.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {externalViewId, isExternalViewId, isView, navItem, viewEnabled, viewFromHash} from '../src/lib/workspace.ts';
import {modulePath, parseRepository} from '../src/lib/externalModules.ts';

const view=(overrides={})=>({module:'demo-mod',version:'0.1.0',id:'demo',label:'Demo',icon:'study',group:'study',first:false,ui:'element',
  script:'/modules/demo-mod/0.1.0/ui/view.js',tag:'demo-mod-view',...overrides});
const ALL=['applyai','workspace','terminal'];

test('external view ids live under m/ and can never equal a built-in view id',()=>{
  assert.equal(externalViewId(view()),'m/demo-mod/demo');
  // A module whose view is named like a built-in still gets its own id.
  const clash=view({module:'notes',id:'notes'});
  assert.equal(externalViewId(clash),'m/notes/notes');
  assert.equal(isView('m/notes/notes'),false);
  assert.equal(isExternalViewId('m/notes/notes'),true);
  for(const value of ['notes','m','m/','m/demo-mod','m/Demo/x','m/demo-mod/demo/extra','m//x']) assert.equal(isExternalViewId(value),false,value);
});

test('an add-on page is open while its module is active, whatever built-in modules are off',()=>{
  const external=[view()];
  assert.equal(viewEnabled('m/demo-mod/demo',[],external),true);
  assert.equal(viewEnabled('m/demo-mod/demo',ALL,[]),false);
  assert.equal(viewEnabled('study',[],external),false);
});

test('an add-on page carries its own label and symbol; one a page of rika! has, or no name of one, becomes the generic one',()=>{
  const external=[view({icon:'mail'}),view({module:'odd-mod',icon:'not-an-icon'}),view({module:'sum-mod',icon:'math'}),view({module:'cards-mod',icon:'flashcards'})];
  assert.equal(navItem('m/demo-mod/demo',external)?.icon,'mail');
  for(const id of ['odd-mod','sum-mod','cards-mod']) assert.equal(navItem(`m/${id}/demo`,external)?.icon,'atlas',id);
  assert.equal(navItem('m/odd-mod/demo',external)?.label,'Demo');
  assert.equal(navItem('notes')?.label,'Notes');
  assert.equal(navItem('m/odd-mod/demo',[]),undefined);
});

test('a hash names a built-in view or an add-on view; anything else names nothing',()=>{
  assert.equal(viewFromHash('settings/modules'),'settings');
  assert.equal(viewFromHash('notes'),'notes');
  assert.equal(viewFromHash('m/demo-mod/demo'),'m/demo-mod/demo');
  assert.equal(viewFromHash('m/demo-mod/demo/page/2'),'m/demo-mod/demo');
  for(const hash of ['','bogus','m','m/demo-mod','m/Demo/x']) assert.equal(viewFromHash(hash),null,hash);
  // Merged pages keep their old links: Apply joined Find as its "Ready to apply" filter.
  assert.equal(viewFromHash('apply'),'queue');
  assert.equal(viewFromHash('find'),'jobs');
  assert.equal(viewFromHash('constructor'),null);
});

test('a GitHub repository is owner/repo; a pasted GitHub link is accepted too',()=>{
  assert.equal(parseRepository('octo-org/rika-demo'),'octo-org/rika-demo');
  assert.equal(parseRepository('  octo/demo.js  '),'octo/demo.js');
  assert.equal(parseRepository('https://github.com/octo/demo'),'octo/demo');
  assert.equal(parseRepository('https://github.com/octo/demo.git'),'octo/demo');
  assert.equal(parseRepository('github.com/octo/demo/'),'octo/demo');
  for(const text of ['','octo','octo/','/demo','octo/demo/extra','-octo/demo','octo/..','oc to/demo','https://gitlab.com/octo/demo'])
    assert.equal(parseRepository(text),null,text);
});

test('a module view talks only to its own API path',()=>{
  assert.equal(modulePath('demo-mod',''),'/modules/demo-mod');
  assert.equal(modulePath('demo-mod','items'),'/modules/demo-mod/items');
  assert.equal(modulePath('demo-mod','/items/2'),'/modules/demo-mod/items/2');
});
