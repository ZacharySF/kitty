// Home's modes: what each shows, the ready-made ones, and the chord that opens them.
// Run with Node >=22.6: node --experimental-strip-types --test tests/homeModes.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CARDS, MAX_MODES, addMode, isModeChord, moveCard, readyModes, removeMode, resolveModes, shownCards} from '../src/lib/home/modes.ts';
import {move} from '../src/lib/home/board.ts';
import {ASK, addressId, boardOf, linkOf, pageId, pictureId, pictureSize, pieceOf, piecesOf, standing, writtenId} from '../src/lib/home/pieces.ts';
import {DEFAULT_BUILD} from '../src/lib/buildCore.ts';
import {navigation} from '../src/lib/workspace.ts';

const ALL = [...new Set(navigation.map((item) => item.module).filter(Boolean))];
const DEFAULTS = DEFAULT_BUILD.ui.home;

test('home starts with two modes, each a handful of cards that exist', () => {
  const {list, mode} = resolveModes(DEFAULTS);
  assert.deepEqual(list.map((item) => item.name), ['Student', 'Work']);
  assert.equal(mode.id, 'student');
  for (const item of list) {
    assert.ok(item.cards.length >= 4 && item.cards.length <= 6, `${item.name} shows ${item.cards.length} cards`);
    for (const id of item.cards) assert.ok(CARDS.some((card) => card.id === id), id);
  }
});

test('a broken or empty list falls back to the defaults; an unknown mode to the first', () => {
  assert.deepEqual(resolveModes(undefined).list, DEFAULTS.modes);
  assert.deepEqual(resolveModes({modes: [], mode: 'x'}).list, DEFAULTS.modes);
  const twice = resolveModes({modes: [{id: 'a', name: 'A', cards: []}, {id: 'a', name: 'B', cards: []}], mode: 'gone'});
  assert.deepEqual(twice.list.map((item) => item.name), ['A']);
  assert.equal(twice.mode.id, 'a');
});

test('Ctrl + Shift + M is the only mode chord, whatever the layout says the key types', () => {
  const key = (overrides) => ({ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, code: 'KeyM', key: 'M', ...overrides});
  assert.equal(isModeChord(key({})), true);
  assert.equal(isModeChord(key({key: 'µ'})), true);
  assert.equal(isModeChord(key({shiftKey: false})), false);
  assert.equal(isModeChord(key({altKey: true})), false);
  assert.equal(isModeChord(key({code: 'KeyN', key: 'N'})), false);
});

test('the ready-made modes offered are the ones you do not have, with the cards of the modules that are on', () => {
  const {list} = resolveModes(DEFAULTS);
  const ready = readyModes(list, ALL);
  assert.ok(ready.length >= 3, `${ready.length} ready-made modes`);
  assert.equal(new Set([...list, ...ready].map((mode) => mode.name)).size, list.length + ready.length, 'two modes share a name');
  for (const mode of ready) for (const id of mode.cards) assert.ok(CARDS.some((card) => card.id === id), id);
  const more = addMode(list, ready[0]);
  assert.ok(!readyModes(more, ALL).some((mode) => mode.name === ready[0].name), 'one you have is offered again');
  assert.ok(readyModes(list, []).every((mode) => shownCards(mode.cards, []).length), 'one without a card is offered');
  let full = list;
  while (full.length < MAX_MODES) full = addMode(full, {name: 'One more', cards: []});
  assert.deepEqual(readyModes(full, ALL), [], 'more than there is room for');
});

test('a ready-made mode is offered without the cards of a module that is off', () => {
  const exams = (enabled) => readyModes([], enabled).find((mode) => mode.id === 'exams').cards;
  assert.deepEqual(exams(ALL), ['study', 'flashcards', 'todo', 'today', 'goals']);
  assert.deepEqual(exams(ALL.filter((id) => id !== 'flashcards')), ['study', 'todo', 'today', 'goals']);
});

test('the place of a card whose module is off stays empty: nothing moves into it, and the card is there again after', () => {
  const without = ALL.filter((id) => id !== 'flashcards' && id !== 'math');
  // As the update leaves a board nobody arranged (kitty.core.builds.project): only Flashcards has a place.
  const mode = {cards: ['today', 'todo', 'note', 'study', 'flashcards', 'goals', 'go-math'], places: {flashcards: [16, 27, 16, 14], 'go-math': [0, 41, 10, 4]}};
  const all = standing(mode, ALL, []);
  assert.deepEqual(all.items, boardOf(piecesOf({cards: mode.cards}, ALL, []), {'go-math': mode.places['go-math']}), 'the place given is not the one it had');
  assert.deepEqual(all.off, []);
  const less = standing(mode, without, []);
  assert.deepEqual(less.pieces.map((piece) => piece.id), less.items.map((item) => item.id));
  assert.deepEqual(less.items, all.items.filter((item) => !['flashcards', 'go-math'].includes(item.id)), 'something moved');
  assert.deepEqual(less.off, all.items.filter((item) => ['flashcards', 'go-math'].includes(item.id)));
  // Never given a place, it leaves no gap.
  const plain = standing({cards: mode.cards.slice(0, 6)}, without, []);
  assert.deepEqual(plain.items.at(-1), {id: 'goals', x: 16, y: 27, w: 16, h: 14});
  // Another card put in the empty place by hand keeps it.
  const taken = standing({cards: ['flashcards', 'todo'], places: {flashcards: [0, 13, 16, 14], todo: [0, 13, 16, 14]}}, without, []);
  assert.deepEqual(taken.items.at(-1), {id: 'todo', x: 0, y: 13, w: 16, h: 14});
});

test('a card shows only while its module is on, and one this rika! does not know never does', () => {
  assert.deepEqual(shownCards(['today', 'no-such-card', 'jobs', 'goals'], ALL).map((card) => card.id), ['today', 'jobs', 'goals']);
  assert.deepEqual(shownCards(['today', 'jobs', 'goals'], []).map((card) => card.id), ['goals']);
});

test('a dragged card lands before the one it is dropped on, or at the end, keeping cards that are not drawn', () => {
  const cards = ['today', 'unknown', 'todo', 'note'];
  assert.deepEqual(moveCard(cards, 'note', 'today'), ['note', 'today', 'unknown', 'todo']);
  assert.deepEqual(moveCard(cards, 'today', 'note'), ['unknown', 'todo', 'today', 'note']);
  assert.deepEqual(moveCard(cards, 'today', null), ['unknown', 'todo', 'note', 'today']);
  assert.deepEqual(moveCard(cards, 'study', 'todo'), ['today', 'unknown', 'study', 'todo', 'note'], 'a card from the shelf joins where it is dropped');
  assert.deepEqual(moveCard(cards, 'todo', 'todo'), cards);
});

test('a mode is added under an id of its own, with its cards where they stood; the last mode cannot go', () => {
  const {list, mode} = resolveModes(DEFAULTS);
  const places = {today: [3, 20, 16, 14]};
  const more = addMode(list, {name: ' Exam  week ', cards: mode.cards, places});
  assert.deepEqual(more.at(-1), {id: 'exam-week', name: 'Exam week', cards: mode.cards, places});
  assert.equal(addMode(more, {name: 'Exam week', cards: []}).at(-1).id, 'exam-week-2');
  assert.equal(addMode(list, {name: '   ', cards: []}), list, 'a mode needs a name');
  assert.equal(addMode(list, {name: '2026!', cards: []}).at(-1).id, 'mode', 'an id starts with a letter');
  assert.equal(addMode([list[1]], list[0]).at(-1).id, 'student', 'one put back is itself again');
  let full = list;
  for (let at = 0; at < 20; at += 1) full = addMode(full, {name: `Mode ${at}`, cards: []});
  assert.equal(full.length, MAX_MODES);
  assert.deepEqual(removeMode(list, 'student').map((item) => item.id), ['work']);
  assert.equal(removeMode([list[0]], 'student').length, 1);
});

test('anything written and any page can stand on the board, known by its id; the question always does, first', () => {
  const external = [{module: 'desk', version: '1.0.0', id: 'people', label: 'People', icon: 'mail', group: 'study', first: false, ui: 'element', script: '', tag: ''}];
  const mode = {cards: ['today', 'quick-3', 'page-12', 'sheet-4', 'map-5', 'document-6', 'go-calendar', 'go-m-desk-people', 'go-nowhere', 'who-knows', 'page-0x']};
  assert.deepEqual(piecesOf(mode, ALL, external).map((piece) => piece.id),
    [ASK, 'today', 'quick-3', 'page-12', 'sheet-4', 'map-5', 'document-6', 'go-calendar', 'go-m-desk-people']);
  assert.deepEqual(piecesOf(mode, [], []).map((piece) => piece.id), [ASK], 'things of modules that are off are drawn');
  const page = pieceOf('page-12', ALL, []);
  assert.deepEqual([page.kind, page.view, page.item, page.label], ['written', 'notes', 12, 'Page']);
  assert.equal(pieceOf('go-m-desk-people', ALL, external).label, 'People');
  assert.equal(writtenId('quick-notes', 7), 'quick-7');
  assert.equal(pageId('m/desk/people'), 'go-m-desk-people');
});

test('one of the app\'s own addresses is that page, or that note', () => {
  assert.equal(addressId('calendar'), 'go-calendar');
  assert.equal(addressId('notes/12'), 'page-12');
  assert.equal(addressId('quick-notes'), 'go-quick-notes');
  assert.equal(addressId('m/desk/people'), 'go-m-desk-people');
  assert.equal(addressId('today'), null, 'Home does not stand on Home');
  assert.equal(addressId('nowhere'), null);
});

test('a picture stands on the board under the number it is stored by, in its own proportions', () => {
  const image = '0a'.repeat(16);
  assert.equal(pictureId(image), `image-${image}`);
  const piece = pieceOf(pictureId(image), ALL, []);
  assert.deepEqual([piece.kind, piece.image, piece.label], ['picture', image, 'Picture']);
  assert.equal(pieceOf('image-12', ALL, []), null);
  assert.equal(pieceOf(pictureId(image), ['applyai'], []), null, 'Notes keeps the pictures, and it is off');
  // A column is 1.3 rows wide on a full window.
  assert.deepEqual(pictureSize(1600, 1200), {w: 16, h: 16});
  assert.deepEqual(pictureSize(1200, 1600), {w: 10, h: 17}, 'a tall one is not taller than the window');
  assert.deepEqual(pictureSize(2000, 1000, 1.6), {w: 16, h: 13}, 'wider columns take more rows');
  assert.deepEqual(pictureSize(3000, 500), {w: 16, h: 3});
  assert.deepEqual(pictureSize(48, 48), {w: 4, h: 5}, 'a small one is not blown up');
});

test('a mode without places gets a full board: the question over it, then its cards three across', () => {
  const items = boardOf(piecesOf({cards: ['today', 'todo', 'note', 'study']}, ALL, []));
  const [ask, ...cards] = items;
  assert.deepEqual([ask.id, ask.x, ask.y, ask.w], [ASK, 8, 0, 32]);
  assert.deepEqual(cards.map((item) => [item.id, item.x, item.y - ask.h]), [['today', 0, 0], ['todo', 16, 0], ['note', 32, 0], ['study', 0, cards[0].h]]);
});

test('there is room beside the question: a card let go there makes it step aside; one saved as wide as the board stands in the middle', () => {
  const pieces = piecesOf({cards: ['today', 'todo']}, ALL, []);
  const places = (items) => items.map(({x, y, w, h}) => [x, y, w, h]);
  assert.deepEqual(places(move(boardOf(pieces), 'today', {x: 32, y: 0})).slice(0, 2), [[0, 0, 32, 13], [32, 0, 16, 14]]);
  const cards = {today: [0, 15, 16, 14], todo: [16, 15, 16, 14]};
  assert.deepEqual(places(boardOf(pieces, {ask: [0, 2, 48, 13], ...cards})), [[8, 2, 32, 13], cards.today, cards.todo]);
  assert.deepEqual(places(boardOf(pieces, {ask: [3, 0, 40, 12], ...cards}))[0], [3, 0, 40, 12], 'one placed by hand moved');
});

test('a note that is one line with an address at its end is a link, by its name or its site; anything else is a note', () => {
  assert.deepEqual(linkOf('https://canvas.example.edu/courses/12'), {href: 'https://canvas.example.edu/courses/12', label: 'canvas.example.edu'});
  assert.deepEqual(linkOf(' Canvas  https://canvas.example.edu '), {href: 'https://canvas.example.edu/', label: 'Canvas'});
  assert.deepEqual(linkOf('www.example.org/a'), {href: 'https://www.example.org/a', label: 'example.org'});
  for (const text of ['', 'Read https://example.org tonight', 'https://example.org\nand more', 'javascript:alert(1)', 'https://', 'canvas']) assert.equal(linkOf(text), null, text);
});
