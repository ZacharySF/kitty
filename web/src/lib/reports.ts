/** `GET /api/reports`: the last eight weeks, oldest first, and this one's target. */
export type Summary = { weeks: { start: string; applied: number }[]; weekly_target: number; week: { applied: number } };
export type Rate = {
  key: string;
  applications: number;
  responses: number;
  response_rate: number;
  advanced: number;
  advance_rate: number;
  offers: number;
  open_count: number;
};
/** `GET /api/pipeline/funnel`: per track, how many applications got as far as each stage. */
export type Reach = { stages: { id: string; reached: number }[] };

export const reached = (tracks: Reach[], stage: string): number =>
  tracks.reduce((sum, track) => sum + (track.stages.find((item) => item.id === stage)?.reached ?? 0), 0);

export type Table = { name: string; head: string[]; rows: (string | number)[][] };
const percent = (rate: number) => `${Math.round(rate * 100)}%`;
export const weekOf = (date: string): string => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** What the page's few numbers are made of: how each resume, type and source did. */
export const tables = (sections: Record<string, Rate[]>): Table[] =>
  Object.entries(sections).filter(([, rows]) => rows.length).map(([key, rows]) => {
    const name = key.replaceAll("_", " ");
    return {
      name: `By ${name}`,
      head: [name.charAt(0).toUpperCase() + name.slice(1), "Sent", "Replied", "Reply rate", "Moved on", "Move-on rate", "Offers", "Open"],
      rows: rows.map((row) => [row.key, row.applications, row.responses, percent(row.response_rate), row.advanced, percent(row.advance_rate), row.offers, row.open_count]),
    };
  });
