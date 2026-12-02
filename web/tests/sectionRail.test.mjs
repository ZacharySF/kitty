// Plan's and Study's left rails (section-rails): their pages come from navigationGroups, so a
// view added to a group's `views` joins its rail. Synthetic module lists only.
// Run with Node >=22.6: node --experimental-strip-types --test tests/sectionRail.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {RAIL_SECTIONS,countLabel,railDot,sectionRail,startsFolded} from '../src/lib/sectionRail.ts';
import {isView,navigation,navigationGroups,viewFromHash} from '../src/lib/workspace.ts';

const ALL=[...new Set(navigation.map(item=>item.module).filter(Boolean))];
const labels=(rail)=>rail?.places.map(item=>item.label)??null;
const label=(view)=>navigation.find(item=>item.id===view).label;

test('Plan\'s rail is the Plan group\'s pages in their order, without home and the Brain',()=>{
  const rail=sectionRail('calendar',ALL);
  assert.equal(rail.label,'Plan');
  const plan=navigationGroups.find(group=>group.label==='Plan').views;
  // Derived, not listed: a view added to the Plan group (Aspire after Goals) joins the rail.
  assert.deepEqual(rail.places.map(item=>item.view),plan.filter(view=>view!=='today'&&view!=='brain'));
  assert.equal(labels(rail)[0],label('goals'));
  assert.equal(labels(rail)[1],'Aspire','Aspire stands right after Goals');
  assert.ok(!labels(rail).includes('Home')&&!labels(rail).includes('Brain'),labels(rail).join());
  for(const item of rail.places) assert.equal(item.icon,navigation.find(nav=>nav.id===item.view).icon,item.view);
  // Every Plan page sees the same rail.
  for(const view of rail.places.map(item=>item.view)) assert.deepEqual(sectionRail(view,ALL),rail,view);
});

test('Plan\'s rail offers no Opportunities page; an old #opportunities link names no view',()=>{
  assert.deepEqual(labels(sectionRail('calendar',ALL)),['Goals','Aspire','Calendar','herdr','Tern','All agent skills']);
  assert.equal(isView('opportunities'),false);
  assert.equal(viewFromHash('opportunities'),null,'App.svelte opens home for a hash that names no view');
  assert.ok(!navigation.some(item=>/opportunit/i.test(item.label)));
});

test('Study\'s rail lists Study\'s pages, only those whose module is on',()=>{
  assert.deepEqual(labels(sectionRail('flashcards',ALL)),
    ['Study','Math','LearnHarness','Flashcards','Notes & canvas','Quick notes','Sheets','Mind maps','Documents & PDF']);
  assert.deepEqual(labels(sectionRail('notes',['workspace'])),
    ['Study','Flashcards','Notes & canvas','Quick notes','Sheets','Mind maps','Documents & PDF']);
  assert.equal(sectionRail('math',['workspace']),null,'a page whose module is off has no rail');
});

test('add-on pages join the rail of the group they name, after the built-ins unless they lead',()=>{
  const external=[
    {module:'garden',id:'beds',label:'Beds',icon:'calendar',group:'plan',first:false,ui:'element'},
    {module:'garden',id:'seeds',label:'Seeds',icon:'no-such-icon',group:'plan',first:true,ui:'element'},
    {module:'cards',id:'decks',label:'Decks',icon:'flashcards',group:'study',first:false,ui:'element'},
  ];
  const plan=sectionRail('m/garden/beds',ALL,external);
  assert.equal(plan.label,'Plan');
  assert.equal(labels(plan)[0],'Seeds');
  assert.equal(labels(plan).at(-1),'Beds');
  assert.equal(plan.places[0].icon,'atlas','an unknown add-on icon draws the generic one');
  assert.equal(labels(sectionRail('study',ALL,external)).at(-1),'Decks');
});

test('home, the Brain, Settings, Rika and Career have no Plan or Study rail',()=>{
  for(const view of ['today','brain','settings','ai','rika','career','jobs']) assert.equal(sectionRail(view,ALL),null,view);
  assert.deepEqual(RAIL_SECTIONS,['Plan','Study']);
});

test('every Plan page keeps its rail even with the optional modules off',()=>{
  assert.deepEqual(labels(sectionRail('goals',[])),['Goals']);
});

test('wide editors start folded to icons; ordinary pages show the full rail',()=>{
  for(const view of ['notes','sheets','schema','documents','math','learnharness','aspire']) assert.equal(startsFolded(view),true,view);
  for(const view of ['calendar','goals','study','flashcards','quick-notes','tern']) assert.equal(startsFolded(view),false,view);
  assert.equal(startsFolded('workshop'),true,'Career\'s Resume Workshop still folds its rail');
});

test('the strip marks a count with a number when it asks for you, a dot otherwise, nothing at zero',()=>{
  assert.equal(railDot({value:3,urgent:true}),'number');
  assert.equal(railDot({value:3,urgent:false}),'dot');
  assert.equal(railDot({value:0,urgent:false}),null);
  assert.equal(railDot(null),null);
  assert.equal(countLabel(1284),'1,284');
  assert.equal(countLabel(1284,true),'999+');
});
