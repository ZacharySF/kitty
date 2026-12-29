// A formula that was read as a function of one variable: what is one and what is not, its numbers, the function a series stands
// for, the window that is shown of it, and where its line breaks.
// node --experimental-strip-types --test tests/handCurve.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { functionIn, linesOf, stepOf, windowOf } from "../src/lib/ink/curve.ts";
import { parsed } from "../src/lib/ink/formula.ts";

const read = (tex) => functionIn(parsed(tex).parts);
const own = (tex) => { const curve = read(tex); assert.ok(curve, `${tex} is a function`); return curve.of(curve.numbers.map(({ value }) => value)); };
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} and ${b}`);

test("a formula says what it says, however it is written", () => {
  for (const [tex, x, y] of [
    ["1+x+\\frac{x^{2}}{2}", 2, 5], ["y=2x-3", 4, 5], ["f(x)=(x+1)^2", 2, 9], ["H=60-0.02Q^2", 10, 58], ["-x^2+4", 1, 3], ["3\\cdot x/2", 4, 6], ["2x(x-1)", 3, 12], ["10^2x", 2, 200], ["x^{-1}", 4, 0.25],
    ["\\sin(x)", 1, Math.sin(1)], ["\\sin 2x", 1, Math.sin(2)], ["sin(x)+1", 1, Math.sin(1) + 1], ["\\sin^2x", 1, Math.sin(1) ** 2], ["\\sin^{-1}(x)", 0.5, Math.asin(0.5)], ["\\sin x\\cos x", 1, Math.sin(1) * Math.cos(1)], ["2\\ln(t)", 3, 2 * Math.log(3)],
    ["e^{-x^2}", 1.5, Math.exp(-2.25)], ["xe^{x}", 1, Math.E], ["\\sqrt{x+1}", 3, 2], ["\\sqrt[3]{x}", -8, -2], ["|x-3|+1", 1, 3], ["\\log_{2}x", 8, 3], ["\\frac{1}{x^2+1}", 2, 0.2], ["\\pi r^2", 2, 4 * Math.PI], ["\\left(\\frac{x}{2}\\right)^3", 4, 8],
    ["\\sum_{n=0}^{3}\\frac{x^n}{n!}", 1, 1 + 1 + 1 / 2 + 1 / 6], ["\\sum_{n=0}^{\\infty}x^n", 0.5, 2], ["y=x", 7, 7], ["1+x+\\frac{x^2}{2}+\\dots", 2, 5], ["f(x)=(x+1)^2=x^2+2x+1", 2, 9], ["\\frac{dy}{dx}=2x", 3, 6], ["x_1^2+1", 3, 10],
  ]) near(own(tex)(x), y, tex);
});

test("what is no function of one variable has no curve", () => {
  for (const tex of ["F=Mg=\\dot{m}\\Delta v", "x^2+9=16", "2(\\sqrt{2}-1)\\approx 0.828", "\\int_{0}^{\\infty}\\frac{\\sin(x)}{x}dx", "u=1+l^2+m^2", "x+y", "C=P\\times\\frac{F_L}{F_n}", "\\sum_{0\\le k\\le n}\\binom{n}{k}=2^n", "x",
    "7", "\\dot{x}(t)=f(x(t))", "x<3", "\\lim_{x\\to 0}x", "y=3", "g(t)=x+1", "\\frac{d}{dx}x^2", "x+", "(x", "f'(x)", "U=-m\\sum G\\frac{M}{r}", "x=x+1", "\\begin{matrix}x\\\\1\\end{matrix}"]) assert.equal(read(tex), null, tex);
});

test("every number knows where it stands and can be another one", () => {
  const formula = parsed("y=10.5x^2+3"), curve = functionIn(formula.parts);
  assert.deepEqual(curve.numbers.map(({ value, places, at, to }) => [value, places, formula.tex.slice(at, to)]), [[10.5, 1, "10.5"], [2, 0, "2"], [3, 0, "3"]]);
  assert.equal(curve.of([1, 3, 0])(2), 8);
  const series = read("\\sum_{n=0}^{2}\\frac{x^n}{n!}");
  near(series.of([0, 4])(1), 1 + 1 + 1 / 2 + 1 / 6 + 1 / 24, "two more terms");
});

test("the beginning of a series shows the function it stands for, a plain polynomial shows none", () => {
  for (const [tex, f] of [["1+x+\\frac{x^2}{2}", Math.exp], ["x-\\frac{x^3}{6}", Math.sin], ["x-\\frac{x^3}{3!}+\\frac{x^5}{5!}", Math.sin], ["1-\\frac{x^2}{2}", Math.cos], ["1+x+x^2+x^3", (x) => 1 / (1 - x)], ["x-\\frac{x^2}{2}+\\frac{x^3}{3}", (x) => Math.log(1 + x)],
    ["1-x+\\frac{x^2}{2}", (x) => Math.exp(-x)], ["1+2x+2x^2", (x) => Math.exp(2 * x)], ["1-x^2+\\frac{x^4}{2}", (x) => Math.exp(-x * x)], ["\\sum_{n=0}^{4}\\frac{x^n}{n!}", Math.exp]]) near(read(tex).stands(0.4), f(0.4), tex);
  for (const tex of ["x^2+2x+2", "1+x", "x^2", "1-x^2", "60-0.02x^2", "\\sin x", "\\frac{1}{x}", "x^3-3x"]) assert.equal(read(tex).stands, null, tex);
});

test("the window shows what there is to see", () => {
  const seen = (tex) => windowOf(own(tex));
  const lab = seen("1+x+\\frac{x^2}{2}");
  assert.deepEqual([lab.x0, lab.x1], [-2.4, 2.4]);
  assert.ok(Math.abs(lab.y0 + 0.6) < 0.15 && Math.abs(lab.y1 - 5.4) < 0.3, JSON.stringify(lab));
  const pump = seen("60-0.02x^2");
  assert.ok(pump.x1 > 54.8 && pump.x1 < 90 && pump.y1 > 60 && pump.y0 < 0, "the zeros of a wide parabola are in it");
  const wave = seen("\\sin(x)");
  assert.ok(wave.x1 > 4 && wave.x1 < 9 && wave.y1 > 1 && wave.y0 < -1, JSON.stringify(wave));
  const root = seen("\\sqrt{x-10}");
  assert.ok(root.x0 < 10 && root.x0 > 5 && root.x1 > 12, "it begins at its edge");
  assert.ok(seen("\\frac{1}{x-5}").x1 > 5.5, "a pole is in it");
  for (const tex of ["\\frac{1}{x}", "\\tan(x)", "e^{x}", "\\ln(x)", "1000+x", "x^{20}", "\\frac{1}{x^2}"]) { const { x0, x1, y0, y1 } = seen(tex); assert.ok(x0 < x1 && y0 < y1 && [x0, x1, y0, y1].every(Number.isFinite), tex); }
  assert.deepEqual([4.8, 6, 0.9, 130].map(stepOf).map((step) => +step.toPrecision(3)), [1, 1, 0.2, 50]);
});

test("the line breaks at a pole and where there is no value, and nowhere else", () => {
  const lines = (tex, more = {}) => linesOf(own(tex), { ...windowOf(own(tex)), ...more }, 300, 230);
  assert.equal(lines("1+x+\\frac{x^2}{2}").length, 1);
  assert.equal(lines("x^{9}").length, 1, "steep is not broken");
  const poles = lines("\\frac{1}{x}");
  assert.equal(poles.length, 2);
  assert.ok(poles[0].at(-1)[1] > 230 && poles[1][0][1] < 0, "each branch leaves the picture on its side");
  assert.equal(lines("\\tan(x)", { x0: -4, x1: 4 }).length, 3);
  assert.equal(lines("\\frac{1}{x^2}").length, 2);
  const [root, ...rest] = lines("\\sqrt{x}"), window = windowOf(own("\\sqrt{x}")), zero = ((0 - window.x0) / (window.x1 - window.x0)) * 300;
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(root[0][0] - zero) < 0.01, "it begins at 0, not a pixel beside it");
  assert.equal(linesOf(() => NaN, { x0: 0, x1: 1, y0: 0, y1: 1 }, 300, 230).length, 0);
});
