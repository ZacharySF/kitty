// Run with Node >=22.6: node --experimental-strip-types --test tests/sun.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {daylightAt, sunHeight} from '../src/lib/themes/sun.ts';

const LONDON = {latitude: 51.5074, longitude: -0.1278}, SYDNEY = {latitude: -33.8688, longitude: 151.2093}, QUITO = {latitude: -0.1807, longitude: -78.4678};
const at = (time) => Date.parse(time);

test('sunrise and sunset are where the almanac has them, within two minutes', () => {
  // Times in UTC, to the minute, as published for these days (HM Nautical Almanac Office, Geoscience Australia, NOAA).
  for (const [place, time] of [
    [LONDON, '2026-06-21T03:43Z'], [LONDON, '2026-06-21T20:21Z'], [LONDON, '2026-12-21T08:04Z'], [LONDON, '2026-12-21T15:53Z'],
    [SYDNEY, '2026-12-21T09:05Z'], [QUITO, '2026-03-20T11:18Z'],
  ]) {
    const light = daylightAt(at(time), place);
    assert.ok(Math.abs(light - 0.5) <= 0.2, `${time}: ${light}`); // A tenth is a minute.
  }
});

test('day is 1, night is 0, and one turns into the other in ten minutes, never back in between', () => {
  assert.equal(daylightAt(at('2026-06-21T12:00Z'), LONDON), 1);
  assert.equal(daylightAt(at('2026-06-21T00:00Z'), LONDON), 0);
  const dusk = Array.from({length: 41}, (_, n) => daylightAt(at('2026-06-21T20:01Z') + n * 60000, LONDON));
  assert.deepEqual([dusk[0], dusk.at(-1)], [1, 0]);
  assert.ok(dusk.every((light, n) => !n || light <= dusk[n - 1]), 'it only gets darker');
  const between = dusk.filter((light) => light > 0 && light < 1).length;
  assert.ok(between >= 9 && between <= 11, `${between} minutes`);
});

test('where the sun does not set it stays day, where it does not rise it stays night', () => {
  const tromso = {latitude: 69.6492, longitude: 18.9553};
  for (let hour = 0; hour < 24; hour += 1) {
    const time = String(hour).padStart(2, '0');
    assert.equal(daylightAt(at(`2026-06-21T${time}:00Z`), tromso), 1, `midsummer ${hour}`);
    assert.equal(daylightAt(at(`2026-12-21T${time}:00Z`), tromso), 0, `midwinter ${hour}`);
  }
  assert.ok(sunHeight(at('2026-06-21T12:00Z'), LONDON) > 61 && sunHeight(at('2026-06-21T12:00Z'), LONDON) < 62.5, 'as high as it stands over London at midsummer noon');
});
