import type * as Kit from "../../vendor/internships/index";
import type { Page } from "./types";

/** The score and the reading simulation of github.com/kalebtkim/internships (web/src/vendor/internships). */
export type { Kit };
let kit: typeof Kit | null = null;
/** They weigh a third of a megabyte, so they come when they are first wanted. */
export const load = async (): Promise<typeof Kit> => (kit ??= await import("../../vendor/internships/index.js"));

/** Points between two pages. */
const GAP = 16;
/** The time the score is worked out at, and the usual one of recruiters reading a resume (Pina et al. 2023). */
export const SECONDS = 20;
/** A first look (Ladders 2018), and a long one. */
export const QUICK = 7.4;
export const LONG = 60;

/** One drawing as the simulation reads it: its lines, and which of them belong to each part of the resume. */
export class Reading {
  readonly kit: typeof Kit;
  readonly layout: Kit.Layout;
  /** Where each page begins. */
  readonly tops: number[];
  readonly rows: Record<string, number[]> = {};
  #scans = new Map<number, Kit.Scan[]>();

  constructor(kit: typeof Kit, page: Pick<Page, "size" | "spans" | "places">) {
    const [width, height] = page.size;
    const sheets = page.spans.map((_, i) => ({ width, height, top: i * (height + GAP) }));
    this.kit = kit;
    this.tops = sheets.map((sheet) => sheet.top);
    this.layout = kit.buildLayout(sheets, page.spans.map((words, i) => words.map(([text, x, y, w, h, font]) => ({ text, x, y: y + sheets[i].top, w, h, font }))));
    for (const [key, place] of Object.entries(page.places)) {
      const top = this.tops[place.page] + place.top * height;
      const bottom = this.tops[place.page] + place.bottom * height;
      this.rows[key] = this.layout.lines.flatMap((line, i) => (line.y + line.h / 2 > top && line.y + line.h / 2 < bottom ? [i] : []));
    }
  }

  /** 400 simulated recruiters, each looking for that long. */
  scans = (seconds = SECONDS): Kit.Scan[] => {
    let scans = this.#scans.get(seconds);
    if (!scans) this.#scans.set(seconds, (scans = this.kit.simulate(this.layout, { seconds })));
    return scans;
  };
  /** The part of the resume a line belongs to: the smallest one around it. */
  partOf(line: number | undefined): string | null {
    const around = Object.entries(this.rows).filter(([, rows]) => line !== undefined && rows.includes(line));
    return around.sort(([, a], [, b]) => a.length - b.length)[0]?.[0] ?? null;
  }
  text = (lines: number[]): string => lines.map((line) => this.layout.lines[line].text).join(" ");
}
