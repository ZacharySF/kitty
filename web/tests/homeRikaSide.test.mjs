// Where Rika's panel stands on home (the build's ui.home.rika_side): left of the widgets
// (the default), between the two widget columns, right of them, above them full width, or in
// a window floating over home (its place and size the build's ui.home.rika_float).
import assert from 'node:assert/strict';
import test from 'node:test';
import { FLOAT_LIMITS, RIKA_SIDES, TOP_ZONE, chatRail, floatBox, floatValue, moveFloat, nextRikaSide, rikaSide, rikaSideAt } from '../src/lib/home/layout.ts';

test('Rika can stand left, middle, right, on top or floating', () => {
  assert.deepEqual(RIKA_SIDES, ['left', 'middle', 'right', 'top', 'floating']);
});

test('a dragged Rika lands in the third of home the pointer is over; with one widget column, the half', () => {
  assert.deepEqual([0.05, 0.33, 0.34, 0.5, 0.66, 0.67, 0.95].map((at) => rikaSideAt(at, 2)), ['left', 'left', 'middle', 'middle', 'middle', 'right', 'right']);
  assert.deepEqual([0.05, 0.49, 0.51, 0.95].map((at) => rikaSideAt(at, 1)), ['left', 'left', 'right', 'right']);
  // Past either edge of home it stays at that edge.
  assert.equal(rikaSideAt(-0.2, 2), 'left');
  assert.equal(rikaSideAt(1.3, 2), 'right');
});

test('over the band along home\'s top a dragged Rika lands on top, whatever the columns', () => {
  assert.ok(TOP_ZONE > 0 && TOP_ZONE < 0.5);
  for (const columns of [1, 2]) {
    assert.equal(rikaSideAt(0.5, columns, 0), 'top');
    assert.equal(rikaSideAt(0.05, columns, TOP_ZONE - 0.01), 'top');
    assert.equal(rikaSideAt(0.05, columns, TOP_ZONE + 0.01), 'left');
    assert.equal(rikaSideAt(0.95, columns, -0.3), 'top', 'above home is still the top');
  }
});

test('an arrow key moves Rika one place and stops at the ends; the middle exists only between two columns', () => {
  assert.equal(nextRikaSide('right', -1, 2), 'middle');
  assert.equal(nextRikaSide('middle', -1, 2), 'left');
  assert.equal(nextRikaSide('left', -1, 2), 'left');
  assert.equal(nextRikaSide('left', 1, 2), 'middle');
  assert.equal(nextRikaSide('right', 1, 2), 'right');
  assert.equal(nextRikaSide('right', -1, 1), 'left');
  assert.equal(nextRikaSide('left', 1, 1), 'right');
});

test('the arrow keys never reach the top or a floating window; from either they go to the left or the right end', () => {
  for (const side of ['top', 'floating']) {
    assert.equal(nextRikaSide(side, -1, 2), 'left');
    assert.equal(nextRikaSide(side, 1, 2), 'right');
    assert.equal(nextRikaSide(side, 1, 1), 'right');
  }
});

test('the side drawn: a saved middle without two widget columns, or a side this rika! does not know, is the left', () => {
  assert.equal(rikaSide('middle', 2), 'middle');
  assert.equal(rikaSide('middle', 1), 'left');
  assert.equal(rikaSide('right', 1), 'right');
  assert.equal(rikaSide('top', 1), 'top');
  assert.equal(rikaSide('floating', 1), 'floating');
  assert.equal(rikaSide('upstairs', 2), 'left');
  assert.equal(rikaSide(undefined, 2), 'left');
});

const ROOM = { width: 1500, height: 880 };

test('a floating Rika with no saved place stands at home\'s top right, its usual size', () => {
  const box = floatBox('', ROOM);
  assert.deepEqual([box.w, box.h], [FLOAT_LIMITS.width, FLOAT_LIMITS.height]);
  assert.equal(box.x + box.w, ROOM.width - FLOAT_LIMITS.margin);
  assert.equal(box.y, FLOAT_LIMITS.margin);
  for (const bad of [undefined, 'x,y', '1,2,3', 'a,b,c,d', 42]) assert.deepEqual(floatBox(bad, ROOM), box, `${bad} is no place`);
});

test('a saved place comes back as it was, and always inside home: smaller than home, never past an edge', () => {
  assert.deepEqual(floatBox('120,64,420,560', ROOM), { x: 120, y: 64, w: 420, h: 560 });
  assert.equal(floatValue({ x: 120.4, y: 63.6, w: 420, h: 560 }), '120,64,420,560');
  // Past the right or bottom edge it is pulled back in; a size larger than home shrinks to it.
  assert.deepEqual(floatBox('1400,800,420,560', ROOM), { x: ROOM.width - 420, y: ROOM.height - 560, w: 420, h: 560 });
  assert.deepEqual(floatBox('0,0,3000,2000', { width: 700, height: 500 }), { x: 0, y: 0, w: 700, h: 500 });
  // Too small a size grows to the least a conversation needs.
  const small = floatBox('10,10,40,30', ROOM);
  assert.deepEqual([small.w, small.h], [FLOAT_LIMITS.minWidth, FLOAT_LIMITS.minHeight]);
});

test('moving the window keeps it inside home', () => {
  const box = { x: 100, y: 100, w: 400, h: 500 };
  assert.deepEqual(moveFloat(box, 16, -16, ROOM), { x: 116, y: 84, w: 400, h: 500 });
  assert.deepEqual(moveFloat(box, -500, -500, ROOM), { x: 0, y: 0, w: 400, h: 500 });
  assert.deepEqual(moveFloat(box, 5000, 5000, ROOM), { x: ROOM.width - 400, y: ROOM.height - 500, w: 400, h: 500 });
  assert.equal(FLOAT_LIMITS.step, 16);
});

test('a chat start\'s rail lists Today and Up next, each only while a module draws it', () => {
  assert.deepEqual(chatRail(['workspace']), ['agenda', 'next']);
  assert.deepEqual(chatRail(['applyai']), ['next']);
  assert.deepEqual(chatRail([]), []);
});
