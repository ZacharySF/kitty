/** What the resume routes answer (src/kitty/web_resume.py, src/kitty/core/resume/studio.py). */

/** Where a text stands in the files: `["common.yaml", "shared", "probe", "lines", "board", "text"]`. */
export type At = (string | number)[];
export type Step =
  | { do: "set"; at: At; value: unknown; typed?: number }
  | { do: "insert"; at: At; index: number | string; value: unknown }
  | { do: "move"; at: At; from: number; to: number }
  | { do: "remove"; at: At };

export type Fact = { id: string; text: string; source?: string };
/** A wording somebody left beside a line. */
export type Idea = { id: string; at: At; old: string; text: string; why: string };
export type Line = {
  at: At;
  /** The line with the facts it names; `at` itself when it is plain text. */
  whole: At;
  /** Its name among the lines several resumes share; empty for one that stands in this resume alone. */
  name: string;
  on: boolean;
  /** The other resumes that print it. */
  also: string[];
  text: string;
  from: string[];
  /** What its place on the page is known by; null while it is not printed. */
  key: string | null;
  facts: Fact[];
  ideas: Idea[];
};
export const FIELDS = ["title", "org", "tags", "url", "location", "start", "end", "note"] as const;
export type Field = (typeof FIELDS)[number];
export type Entry = {
  at: At;
  /** The shared project or job it prints; empty when it stands in this resume alone. */
  block: string;
  title: string;
  fields: Record<Field, At>;
  values: Record<Exclude<Field, "tags">, string> & { tags: string[] };
  chosen: At;
  bullets: At;
  lines: Line[];
  roles: Entry[];
  /** How its dates read on the page. */
  dates: string;
  /** Where they are written when they stand in one piece instead of as `start` and `end`. */
  dates_at: At | null;
  key: string;
  /** Facts about it that no line uses. */
  spare?: Fact[];
  careful?: string;
};
export type Group = { at: At; label: string; items: string[]; key: string };
export type Section = {
  at: At;
  title: string;
  title_at: At;
  shared: boolean;
  entries_at: At;
  entries: Entry[];
  groups: Group[];
  items: Line[];
  text: { at: At; value: string } | null;
  key: string;
};
export type Doc = {
  id: string;
  title: string;
  /** The file it shares its projects, name and format with; empty when it stands alone. */
  base: string;
  name: string;
  headline: string;
  about: string;
  top: Record<"name" | "contact" | "layout" | "about" | "headline", At>;
  contact: { at: At; text: string }[];
  sections: Section[];
  /** Shared projects and jobs it could print, and the title of a section they stand in somewhere. */
  blocks: { name: string; title: string; section: string }[];
  look: { template: string; spacing: number | null; dates: string };
};
export type Opened = { doc: Doc; mark: string; undo: boolean; redo: boolean; saved: boolean; reached?: string[] };

export type Place = { page: number; left: number; top: number; bottom: number; rows: number; fill: number; chars: number };
/** One drawing. Places are shares of the page; everything else is in points. */
export type Page = {
  mark: string;
  pages: number;
  /** How many pages it may have. */
  allowed: number;
  size: [number, number];
  ratio: number;
  look: string;
  /** The file of each typeface on it, by the name the spans call it; null for one that comes with Typst alone. */
  faces: Record<string, string | null>;
  /** What it is written in: plain, bold and italic. */
  hand: [string, string, string];
  /** The free space at its left and right. */
  margin: number;
  /** The lines drawn across each page: left, height, right and thickness. */
  rules: [number, number, number, number][][];
  type: number;
  pitch: number;
  right: number;
  end: number;
  limit: number;
  fits: boolean;
  over: number;
  room: number;
  places: Record<string, Place>;
  /** Each page's words: text, left, top, width, type size and typeface. */
  spans: [string, number, number, number, number, string][][];
};

export type Card = { id: string; title: string; about: string; saved: boolean; problem: string };
/** How a resume stands: whether it fits, by how much, and whether its PDF is the newest. */
export type Standing = { saved?: boolean; problem?: string; fits?: boolean; over?: number; room?: number };
/** A kind of job, and the PDF it is sent. */
export type Track = { name: string; resume: number | null };
export type JobRef = { id: number; company: string; title: string };
export type Start = {
  folder: string;
  versions: Card[];
  looks: string[];
  /** Roles there is a recruiter's list for. */
  roles: string[];
  /** Whether Rika may read them; null where there is no Rika. */
  rika: boolean | null;
  /** Null without ApplyAI. */
  tracks: Track[] | null;
  /** The PDFs ApplyAI can send, and which of them each resume made. */
  pdfs: { id: number; label: string }[];
  filed: Record<string, number>;
  /** The resumes made for one job. */
  copies: Record<string, JobRef>;
  outcomes: Record<string, { sent: number; answered: number }>;
};

export type Finding = { rule: string; level: "error" | "warn" | "info"; where: string; message: string; key: string | null };
export type Read = { fields: { name: string; email: string; phone: string; links: string[]; sections: string[] }; text: string };
/** shown in a line, only listed, provable from a fact, or not there at all. */
export type State = "shown" | "listed" | "either" | "bank" | "gap" | "doubt" | "unsaid" | "read";
/** `said`: how the page writes it. `share`: the percent of postings that name it. `gain`: what the fit gains when a line shows it. `seen`: the share of recruiters who notice it. `key`: the part of the resume it stands in or belongs to. */
export type Term = { name: string; state: State; where: string; said?: string[]; share?: number; gain?: number; seen?: number; key?: string | null };
/** `want`: where a line of a posting stands: among its requirements, its wishes, or the rest. */
export type Asked = { text: string; terms: Term[]; want?: "must" | "preferred" | "other" };
export type Matched = { lines: Asked[]; eligibility: string[]; job?: JobRef };
export type Demand = { track: string; postings: number; terms: (Term & { postings: number })[] };
export type RoleList = { role: string; url: string; date: string; lines: Asked[] };
export type Moment = { id: string; when: string; label: string; lines: number };
