// Where Home's cards stand: free places, making way, and the order they read in.
// Run with Node >=22.6: node --experimental-strip-types --test tests/homeBoard.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {COLUMNS, arrange, fit, free, grow, meets, move, order, step} from '../src/lib/home/board.ts';

const card = (x, y, w = 16, h = 14) => ({x, y, w, h});
const at = (items) => Object.fromEntries(items.map((item) => [item.id, [item.x, item.y, item.w, item.h]]));
const apart = (items) => items.every((one, index) => items.slice(index + 1).every((other) => !meets(one, other)));
const SIZE = () => ({w: 16, h: 14});
/** Three across, two down, as a new board is. */
const SIX = arrange(['a', 'b', 'c', 'd', 'e', 'f'], {}, SIZE);

test('cards without a place take the first free ones, three across, around those that have one', () => {
  assert.deepEqual(at(SIX), {a: [0, 0, 16, 14], b: [16, 0, 16, 14], c: [32, 0, 16, 14], d: [0, 14, 16, 14], e: [16, 14, 16, 14], f: [32, 14, 16, 14]});
  assert.deepEqual(at(arrange(['a', 'b', 'c'], {b: [0, 0, 32, 10]}, SIZE)), {a: [32, 0, 16, 14], b: [0, 0, 32, 10], c: [0, 10, 16, 14]});
});

test('a saved place that is broken, off the board or on top of another is put right', () => {
  const items = arrange(['a', 'b', 'c', 'd'], {a: [40, 0, 16, 14], b: [0, 0, 16, 14], c: [4, 4, 16, 14], d: [1, 2]}, SIZE);
  assert.ok(apart(items));
  assert.ok(items.every((item) => item.x >= 0 && item.x + item.w <= COLUMNS && item.y >= 0), JSON.stringify(items));
  assert.deepEqual(at(items).b, [0, 0, 16, 14], 'the one that was right moved');
});

test('a picture let go in a gap is as large as the gap allows; where there is room it keeps its size', () => {
  const items = arrange(['ask', 'study'], {ask: [0, 0, 34, 13], study: [32, 24, 16, 14]}, SIZE);
  assert.deepEqual(fit(items, {w: 16, h: 13}, {x: 41, y: 7}), {x: 34, y: 2, w: 14, h: 11}, 'its middle is not where it was let go');
  assert.deepEqual(fit(items, {w: 12, h: 10}, {x: 20, y: 40}), {x: 14, y: 35, w: 12, h: 10});
  // Let go in the middle of a card it takes the nearest room, in its own size.
  const place = fit(SIX, {w: 12, h: 10}, {x: 24, y: 7});
  assert.deepEqual([place.w, place.h], [12, 10]);
  assert.ok(apart([...SIX, place]), JSON.stringify(place));
});

test('a card dropped where there is room stays exactly there, and nothing else moves', () => {
  const items = move(SIX, 'a', {x: 7, y: 45});
  assert.deepEqual(at(items), {...at(SIX), a: [7, 45, 16, 14]});
  assert.deepEqual(at(move(SIX, 'a', {x: -9, y: -3})).a, [0, 0, 16, 14], 'it left the board');
  assert.deepEqual(at(move(SIX, 'a', {x: 90, y: 60})).a, [32, 60, 16, 14]);
});

test('over the middle of another card the two change places; a little over its edge they do not', () => {
  assert.deepEqual(at(move(SIX, 'a', {x: 15, y: 1})), {...at(SIX), a: [16, 0, 16, 14], b: [0, 0, 16, 14]});
  assert.deepEqual(at(move(SIX, 'a', {x: 3, y: 1})), at(SIX));
  assert.deepEqual(at(move(SIX, 'f', {x: 1, y: 2})), {...at(SIX), f: [0, 0, 16, 14], a: [32, 14, 16, 14]});
});

test('beside a card it nearly fits next to, it settles against it', () => {
  const items = [{id: 'a', ...card(0, 0)}, {id: 'b', ...card(20, 40)}];
  assert.deepEqual(at(move(items, 'b', {x: 13, y: 2})).b, [16, 2, 16, 14]);
});

test('cards of different sizes make way: to the nearest room, or down when there is none', () => {
  const items = [{id: 'big', ...card(0, 40, 32, 20)}, {id: 'a', ...card(0, 0)}, {id: 'b', ...card(16, 0)}, {id: 'low', ...card(0, 14, 48, 6)}];
  const next = move(items, 'big', {x: 0, y: 0});
  assert.ok(apart(next), JSON.stringify(at(next)));
  assert.deepEqual(at(next).big, [0, 0, 32, 20]);
  assert.ok(next.find((item) => item.id === 'low').y >= 20);
});

test('whatever is dragged anywhere, no two cards ever overlap and none leaves the board', () => {
  let seed = 11;
  const random = (max) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % max; };
  let items = arrange(['a', 'b', 'c', 'd', 'e', 'f', 'g'], {a: [0, 0, 48, 13], c: [0, 13, 10, 5], f: [20, 20, 26, 9]}, SIZE);
  for (let turn = 0; turn < 400; turn += 1) {
    const id = items[random(items.length)].id;
    items = turn % 3 ? move(items, id, {x: random(60) - 6, y: random(70) - 5}) : grow(items, id, {w: random(56), h: random(30)}, {w: 8, h: 3});
    assert.ok(apart(items), `turn ${turn}: ${JSON.stringify(at(items))}`);
    assert.ok(items.every((item) => item.x >= 0 && item.x + item.w <= COLUMNS && item.y >= 0 && item.w >= 8 && item.h >= 3), `turn ${turn}: ${JSON.stringify(at(items))}`);
  }
});

test('something new goes to the free place nearest to where it was asked for, and moves nothing', () => {
  const size = {w: 12, h: 9};
  assert.deepEqual(free(SIX, size, {x: 20, y: 40}), {x: 20, y: 40, ...size});
  assert.deepEqual(free(SIX, size, {x: 20, y: 25}), {x: 20, y: 28, ...size});
  assert.deepEqual(free(SIX, size, {x: 45, y: 40}), {x: 36, y: 40, ...size}, 'it is not whole on the board');
  assert.deepEqual(free(SIX, size, {x: 20, y: 3}), {x: 20, y: 28, ...size}, 'a full row has no room however far');
});

test('an arrow key moves a card one step where there is room, and past the card that stands there where there is none', () => {
  assert.deepEqual(at(step(SIX, 'e', 0, 1)), {...at(SIX), e: [16, 15, 16, 14]});
  assert.deepEqual(at(step(SIX, 'a', 1, 0)), {...at(SIX), a: [16, 0, 16, 14], b: [0, 0, 16, 14]});
  assert.deepEqual(at(step(SIX, 'e', 0, -1)), {...at(SIX), e: [16, 0, 16, 14], b: [16, 14, 16, 14]});
  assert.deepEqual(at(step(SIX, 'c', 1, 0)), at(SIX), 'it left the board');
  const wide = [{id: 'top', ...card(0, 0, 48, 10)}, {id: 'a', ...card(4, 10)}];
  assert.deepEqual(at(step(wide, 'a', 0, -1)), {a: [4, 0, 16, 14], top: [0, 14, 48, 10]}, 'nothing makes way for a card above it');
});

test('a card grows from its corner, no smaller than it may be and no wider than the board; others make way', () => {
  assert.deepEqual(at(grow(SIX, 'c', {w: 40, h: 2}, {w: 10, h: 5})).c, [32, 0, 16, 5]);
  const next = grow(SIX, 'a', {w: 20, h: 14}, {w: 10, h: 5});
  assert.deepEqual(at(next).a, [0, 0, 20, 14]);
  assert.ok(apart(next));
});

test('the board reads from the top left, a row at a time', () => {
  const items = [{id: 'last', ...card(0, 30)}, {id: 'right', ...card(30, 1)}, {id: 'left', ...card(2, 2)}];
  assert.deepEqual(order(items).map((item) => item.id), ['left', 'right', 'last']);
});
