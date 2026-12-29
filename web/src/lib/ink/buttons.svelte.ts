/**
 * The two buttons on the barrel of the pen. In the air the lower one opens the ring of pens, and tapped it asks what is
 * under the tip; the upper one goes back in time. Pressed before the tip comes down, the lower one writes with the pen he
 * had before and the upper one moves the page; either pressed while a line is drawn is a ruler. Whatever draws gives every
 * event of its pointers to `hear` and does what its `Hands` are told.
 *
 * Browsers and the desktop app tell a button in the air in different ways (`pointerdown`, or a move whose `buttons` are
 * others), so only what is held counts, never the name of the event.
 */
import { BARREL, CONTACT, ERASER, LOWER, heldOf, type Press } from "./press";
import { placeAt, type Place, type Take } from "./ring";

export type Hands = {
  /** The tip of the pen, or any other pointer: comes down, moves (in the air, too), lifts. */
  down(event: PointerEvent): void;
  move(event: PointerEvent): void;
  up(event: PointerEvent): void;
  /** Where on the surface an event is, in px. */
  at(event: PointerEvent): readonly number[];
  take(what: Take): void;
  ask(at: readonly number[]): void;
  /** The other pen is in his hand, or his own again. */
  other(on: boolean): void;
  /** The line under the tip is to be straight, or free again. */
  rule(on: boolean, event: PointerEvent): void;
  /** So far back in time, in px to the left of where he pressed; then he lets go. */
  back(px: number): void;
  rest(): void;
  /** A button is held: nothing else that follows a hovering pen shows. */
  quiet(): void;
  capture(pointer: number): void;
};
/** A tap is shorter and moves less; held this long the ring opens. In ms and px. */
const TAP = 200, STILL = 8, OPENS = 120;

type Air = { button: number; x: number; y: number; at: readonly number[]; time: number; far: number; timer?: ReturnType<typeof setTimeout> };

export class Buttons {
  /** The ring, where he pressed; `held`: it came because he held still. */
  ring = $state.raw<{ x: number; y: number; held: boolean } | null>(null);
  aim = $state.raw<Place | null>(null);
  /** The tip while the other pen is in his hand. */
  mark = $state.raw<readonly number[] | null>(null);
  /** What the pen does where it comes down. */
  press: Press = "tool";
  #held = 0;
  #air: Air | null = null;
  #other = false;
  /** The buttons that are the ruler. */
  #ruler = 0;
  /** A button that had its part in a stroke does nothing more until it is let go. */
  #spent = false;
  readonly #hands: Hands;
  constructor(hands: Hands) { this.#hands = hands; }

  hear(event: PointerEvent) {
    const hands = this.#hands;
    if (event.pointerType !== "pen") { hands[event.type === "pointerdown" ? "down" : event.type === "pointerup" ? "up" : "move"](event); return; }
    const was = this.#held, now = (this.#held = heldOf(event)), pressed = now & BARREL & ~was, freed = was & BARREL & ~now;
    if (now & CONTACT) {
      if (!(was & CONTACT)) {
        this.#land();
        this.press = now & ERASER ? "erase" : now & LOWER ? "tool" : now & BARREL ? "pan" : "tool";
        if (now & LOWER && !(now & ERASER)) this.#swap(true);
        hands.down(event);
      } else {
        if (this.press === "tool" && pressed && !this.#ruler) hands.rule(true, event);
        if (this.press === "tool") this.#ruler |= pressed;
        if (this.#ruler && !(this.#ruler & now)) { this.#ruler = 0; hands.rule(false, event); }
        hands.move(event);
      }
      this.#follow(event);
      return;
    }
    if (was & CONTACT) {
      hands.up(event);
      this.#ruler = 0;
      if (!(now & LOWER)) this.#swap(false);
      // The surface let go of the pointer with the tip.
      if (now & BARREL) { this.#spent = true; hands.capture(event.pointerId); }
      return;
    }
    if (this.#air) {
      this.#go(this.#air, event);
      if (!(now & this.#air.button)) this.#letGo(event);
    } else if (pressed && !this.#spent && !this.#other) this.#begin(pressed & LOWER || pressed, event);
    if (freed & LOWER) this.#swap(false);
    if (!(now & BARREL)) this.#spent = false;
    this.press = "tool";
    // Between two strokes with the other pen it hovers as ever.
    if (this.#other || !((now | was) & BARREL)) { hands.move(event); this.#follow(event); }
  }
  /** The pen has left, or its press was called off. */
  gone() {
    this.#land();
    this.#swap(false);
    this.#held = this.#ruler = 0;
    this.#spent = false;
  }

  #begin(button: number, event: PointerEvent) {
    const at = this.#hands.at(event), air: Air = { button, x: event.clientX, y: event.clientY, at, time: event.timeStamp, far: 0 };
    this.#air = air;
    this.#hands.quiet();
    if (event.type === "pointerdown") { event.preventDefault(); this.#hands.capture(event.pointerId); }
    if (button === LOWER) air.timer = setTimeout(() => this.#open(true), OPENS);
  }
  #open(held: boolean) {
    const { at: [x, y] } = this.#air!;
    this.ring ??= { x, y, held };
  }
  #go(air: Air, event: PointerEvent) {
    const dx = event.clientX - air.x, dy = event.clientY - air.y;
    air.far = Math.max(air.far, Math.hypot(dx, dy));
    if (air.button !== LOWER) { this.#hands.back(-dx); return; }
    this.aim = placeAt(dx, dy);
    if (air.far >= STILL) this.#open(false);
  }
  #letGo(event: PointerEvent) {
    const air = this.#air!, { aim } = this;
    this.#land();
    if (air.button !== LOWER) return;
    if (aim) this.#hands.take(aim.take);
    else if (air.far < STILL && event.timeStamp - air.time < TAP) this.#hands.ask(air.at);
  }
  /** What a button does in the air is over. */
  #land() {
    if (!this.#air) return;
    const { button, timer } = this.#air;
    clearTimeout(timer);
    this.#air = null;
    this.ring = this.aim = null;
    if (button !== LOWER) this.#hands.rest();
  }
  #swap(on: boolean) {
    if (on === this.#other) return;
    this.#other = on;
    if (!on) this.mark = null;
    this.#hands.other(on);
  }
  #follow(event: PointerEvent) { if (this.#other) this.mark = this.#hands.at(event); }
}
