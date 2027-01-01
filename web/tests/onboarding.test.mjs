// The first-run tour (onboarding.ts): its steps, and where the spotlight and its card go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardSpot, spotlight, tutorialSteps } from '../src/lib/onboarding.ts';

const ids = (...args) => tutorialSteps(...args).map((step) => step.id);

test('the tour points at what is on: no next step without study tools, and none on a phone', () => {
  assert.deepEqual(ids(['workspace']), ['places', 'line', 'rika', 'next', 'modes', 'modules']);
  assert.deepEqual(ids([]), ['places', 'line', 'rika', 'modes', 'modules']);
  assert.deepEqual(ids(['workspace'], true), ['places', 'line', 'rika', 'modes', 'modules']);
});

test('a phone is told about the bar at its foot, and of no keys', () => {
  const steps = tutorialSteps(['workspace'], true);
  assert.equal(steps[0].selector, '.phone-bar');
  for (const step of steps) {
    assert.equal(step.tip, '');
    assert.doesNotMatch(step.title + step.text, /left|Ctrl/);
  }
});

test('tour copy stays short: no middle-dot strings, no taglines', () => {
  for (const phone of [false, true]) for (const step of tutorialSteps(['workspace', 'terminal', 'brain'], phone)) {
    assert.ok(step.title.split(' ').length <= 5, `${step.id} title is a tagline: ${step.title}`);
    assert.ok(step.text.split(' ').length <= 25, `${step.id} text is too long`);
    assert.doesNotMatch(step.text + step.tip, /·/, `${step.id} joins with middle dots`);
  }
});

const VIEW = { width: 1200, height: 800 };
const CARD = { width: 340, height: 180 };

test('the spotlight keeps to what is on screen, and is none when hardly anything is', () => {
  assert.deepEqual(spotlight({ left: 100, top: 100, width: 200, height: 50 }, VIEW), { left: 94, top: 94, width: 212, height: 62 });
  const tall = spotlight({ left: 300, top: 600, width: 880, height: 900 }, VIEW);
  assert.ok(tall.top + tall.height <= 800);
  assert.deepEqual(spotlight({ left: 100, top: 100, width: 200, height: 900 }, VIEW, { left: 0, top: 0, width: 1200, height: 700 }), { left: 94, top: 94, width: 212, height: 612 });
  assert.equal(spotlight({ left: 0, top: 790, width: 300, height: 400 }, VIEW), null);
  assert.equal(spotlight({ left: -500, top: 0, width: 400, height: 400 }, VIEW), null);
});

test('the card stands beside, below or above its target, never over it while there is room, and always whole on screen', () => {
  const apart = (a, b) => a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top;
  const place = (target, view = VIEW) => ({ ...cardSpot(target, CARD, view), ...CARD });
  for (const target of [{ left: 8, top: 100, width: 236, height: 600 }, { left: 400, top: 200, width: 760, height: 60 }, { left: 300, top: 560, width: 880, height: 220 }, { left: 700, top: 20, width: 480, height: 760 }]) {
    const card = place(target);
    assert.ok(apart(card, target), JSON.stringify({ card, target }));
    assert.ok(card.left >= 16 && card.top >= 16 && card.left + card.width <= 1184 && card.top + card.height <= 784, JSON.stringify(card));
  }
  const phone = place({ left: 4, top: 4, width: 382, height: 836 }, { width: 390, height: 844 });
  assert.ok(phone.top + phone.height <= 828 && phone.left >= 16);
  assert.deepEqual(cardSpot(null, CARD, VIEW), { left: 430, top: 310 });
});
