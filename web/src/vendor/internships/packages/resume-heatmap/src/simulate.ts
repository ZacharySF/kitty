/**
 * Simulates recruiters scanning a resume, one fixation at a time.
 *
 * Which section comes next, how long a visit lasts and how many fixations fit in the time come from
 * recruiter eye tracking (model/sections.json). How the eye moves along and between lines comes from
 * people searching text for an answer (model/reading.json). ASSUMED holds what no public data covers.
 */
import type { Layout, LineKind, Section, SectionType } from "./layout.ts";
import sectionModel from "./model/sections.json" with { type: "json" };
import reading from "./model/reading.json" with { type: "json" };
import stopwords from "./model/stopwords.json" with { type: "json" };

/** `calibration` (research/calibrate.ts): per section type, [offset, slope on log time] added to the log of how long a visit lasts. */
export type SectionModel = Omit<typeof sectionModel, "calibration"> & { calibration?: Record<string, number[]> };
export interface Fixation { line: number; word: number; x: number; y: number; start: number; duration: number }
export type Scan = Fixation[];

export const ASSUMED = {
  /** How strongly each kind of line draws the eye. Ladders (2012, 2018) ranks job titles first but gives no rate. */
  kind: { name: 1, contact: 1, heading: 0.6, role: 4, lead: 1.5, text: 1 } as Record<LineKind, number>,
  /** Chance of passing over a line when skimming. Readers of plain paragraphs pass over 1 in 10. */
  hop: 0.5,
  /** Chance of crossing a wide gap, such as from a job title to the date at the right margin. */
  gap: 0.5,
  /** Pull of a line already read, relative to a new one. */
  reread: 0.35,
  /** Exponent on neural saliency when choosing between lines. */
  saliency: 0.5,
  /** Pull of moving to a section on another page. */
  pageTurn: 0.5,
};
export type Assumed = typeof ASSUMED;

export interface Options {
  seconds: number;
  runs?: number;
  seed?: number;
  /** Mean saliency under each line, relative to the page's text. */
  prominence?: number[];
  model?: SectionModel;
  assumed?: Assumed;
}

const STOP = new Set(stopwords);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Small seeded generator (mulberry32), so the same resume always gives the same map. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Reading behaviour at a given speed, interpolated between the fitted groups. */
function regime(wpm: number) {
  const r = reading.regimes;
  let i = 0;
  while (i < r.length - 2 && wpm > r[i + 1].wpm) i++;
  const t = clamp(Math.log(wpm / r[i].wpm) / Math.log(r[i + 1].wpm / r[i].wpm), 0, 1);
  const mix = (f: (g: (typeof r)[number]) => number) => f(r[i]) * (1 - t) + f(r[i + 1]) * t;
  const span = Math.log(r.at(-1)!.wpm / r[0].wpm);
  return {
    back: mix((g) => g.moves.back), refixate: mix((g) => g.moves.refixate),
    down: mix((g) => g.moves.down), up: mix((g) => g.moves.up),
    forwardWords: mix((g) => g.forwardWords), landing: mix((g) => g.landing),
    perLetter: mix((g) => g.word.perLetter), digit: mix((g) => g.word.digit),
    capital: mix((g) => g.word.capital), stopword: mix((g) => g.word.stopword),
    skim: clamp(Math.log(wpm / r[0].wpm) / span, 0, 1),
  };
}

/** Sections share the study's types, except summaries, which it had none of. They borrow education's. */
const studied = (t: SectionType) => (t === "summary" ? "education" : t);

export function simulate(layout: Layout, options: Options): Scan[] {
  const { seconds, runs = 400, seed = 1, prominence, model = sectionModel, assumed = ASSUMED } = options;
  const { lines, sections } = layout;
  if (!sections.length) return [];
  const rand = random(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  /** Index drawn in proportion to weight; -1 if nothing has any. */
  const pick = (weights: number[]) => {
    let r = rand() * weights.reduce((a, b) => a + b, 0);
    if (!(r > 0)) return weights.findIndex((w) => w > 0);
    for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) < 0) return i;
    return weights.length - 1;
  };

  const logTime = Math.log(seconds / model.t0);
  const budget = Math.max(2, Math.round(seconds * (model.fixationRate[0] + model.fixationRate[1] * logTime)));
  const eye = regime(layout.words / (seconds / 60));
  const hop = 0.1 + (assumed.hop - 0.1) * eye.skim;

  const pageOf = (s: Section) => lines[s.lines[0]].page;
  const start = sections.map((s) => {
    const { height } = layout.pages[0];
    const on = s.lines.map((i) => lines[i]).filter((l) => l.page === 0);
    if (!on.length) return 0;
    const top = Math.min(...on.map((l) => l.y)) / height, bottom = Math.max(...on.map((l) => l.y + l.h)) / height;
    return model.startDensity.reduce((sum, d) =>
      sum + (d.p * Math.max(0, Math.min(bottom, d.bottom) - Math.max(top, d.top))) / (d.bottom - d.top), 1e-4);
  });
  const next = sections.map((from, i) => sections.map((to, j) => {
    if (i === j) return 0;
    const t = model.types[studied(to.type)], d = j - i;
    const step = d === 1 ? model.step.next : d === -1 ? model.step.previous
      : d > 0 ? model.step.skipAhead * (d - 1) : model.step.skipBack * (-d - 1);
    return Math.exp(t.pull + t.pullTime * logTime + step) * (pageOf(from) === pageOf(to) ? 1 : assumed.pageTurn);
  }));
  const visit = sections.map((s) => {
    const type = studied(s.type), t = model.types[type], [offset, slope] = model.calibration?.[type] ?? [0, 0];
    return {
      mean: t.dwell + t.dwellTime * logTime + model.dwellPerLogWord * Math.log(s.words / t.words) + offset + slope * logTime,
      sd: t.dwellSd,
    };
  });
  const linePull = lines.map((l, i) => assumed.kind[l.kind] * (prominence?.[i] ?? 1) ** assumed.saliency);
  const wordPull = lines.map((l) => l.words.map(({ text }) => {
    const core = text.replace(/[^\p{L}\p{N}]/gu, "");
    return Math.exp(eye.perLetter * Math.min(core.length, 14) + (/\d/.test(text) ? eye.digit : 0)
      + (/^\p{Lu}/u.test(core) ? eye.capital : 0) + (STOP.has(core.toLowerCase()) ? eye.stopword : 0));
  }));
  /** Which run of words each word belongs to, split at wide gaps. */
  const segments = lines.map((l) => {
    let n = 0;
    return l.words.map((w, i) => (i && w.x - l.words[i - 1].x - l.words[i - 1].w > w.h * 3 ? ++n : n));
  });

  const scan = (): Scan => {
    const out: Scan = [];
    const read = new Set<number>();
    const reached = sections.map(() => -1); // furthest line read in each section
    /** A line from `ids`, nearest first, passing over some. */
    const chooseLine = (ids: number[]) =>
      ids.length ? ids[pick(ids.map((id, k) => linePull[id] * hop ** k * (read.has(id) ? assumed.reread : 1)))] : -1;
    const chooseWord = (line: number, from: number, direction: 1 | -1, mean: number) => {
      const weights: number[] = [], here = segments[line];
      for (let k = 1, w = from + direction; k <= 8 && here[w] === here[from]; k++, w += direction)
        weights.push((1 - 1 / mean) ** (k - 1) * wordPull[line][w]);
      if (weights.length) return from + direction * (1 + pick(weights));
      return here[from + direction] !== undefined && rand() < assumed.gap ? from + direction : -1;
    };
    const land = (line: number) => {
      const n = segments[line].filter((s) => s === 0).length;
      return Math.min(n - 1, Math.floor(-Math.log(1 - rand()) * eye.landing * n));
    };

    let section = pick(start);
    while (out.length < budget) {
      const own = sections[section].lines;
      let left = Math.max(1, Math.round(Math.exp(visit[section].mean + visit[section].sd * normal()) * model.fixationsPerDwellSecond));
      const rest = own.slice(reached[section] + 1);
      let line = chooseLine(rest.length ? rest : own);
      let word = land(line);
      while (left-- > 0 && out.length < budget) {
        const { x, y, w, h } = lines[line].words[word];
        out.push({ line, word, x: x + w * (0.3 + 0.4 * rand()), y: y + h / 2, start: 0, duration: Math.exp(reading.fixationLogSd * normal()) });
        read.add(line);
        const at = own.indexOf(line);
        reached[section] = Math.max(reached[section], at);
        let r = rand(), to = word;
        if ((r -= eye.refixate) < 0) continue;
        if ((r -= eye.back) < 0) to = chooseWord(line, word, -1, 2);
        else if ((r -= eye.up) < 0) {
          const above = chooseLine(own.slice(0, at).reverse());
          if (above >= 0) { line = above; to = land(line); }
        } else {
          to = (r -= eye.down) < 0 ? -1 : chooseWord(line, word, 1, eye.forwardWords);
          if (to < 0) {
            line = chooseLine(own.slice(at + 1));
            if (line < 0) break; // end of the section
            to = land(line);
          }
        }
        if (to >= 0) word = to;
      }
      const following = pick(next[section]);
      if (following >= 0) section = following;
    }

    const scale = seconds / out.reduce((a, f) => a + f.duration, 0);
    let t = 0;
    for (const f of out) { f.start = t; f.duration *= scale; t += f.duration; }
    return out;
  };
  return Array.from({ length: runs }, scan);
}
