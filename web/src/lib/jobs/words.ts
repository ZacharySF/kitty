/** "Nov 3", with the year only when the date is most of a year away. A bare date, also one stored as midnight UTC, is that day here. */
export function shortDate(value: string, now = new Date()): string {
  const date = dayOf(value);
  if (Number.isNaN(date.getTime())) return value;
  const near = Math.abs(date.getTime() - now.getTime()) < 300 * DAY;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: near ? undefined : "numeric" });
}
const DAY = 86_400_000;
const dayOf = (value: string) => new Date(/^\d{4}-\d\d-\d\d($|T00:00:00(\.0+)?(Z|\+00:00)$)/.test(value) ? `${value.slice(0, 10)}T00:00` : value);

/** When applications close, in a word or two. */
export function due(value: string, now = new Date()): string {
  return dayOf(value).getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() ? "Deadline passed" : `Due ${shortDate(value, now)}`;
}

/** Due today or within a week. */
export function dueSoon(value: string, now = new Date()): boolean {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = dayOf(value).getTime();
  return at >= start && at < start + 8 * DAY;
}

/** Why a job is worth a look, in the ranking's own words; empty when it only says how the rank was set. */
export function reason(job: { tier_reason: string | null; eligibility: string; eligibility_reason: string | null }): string {
  const text = job.eligibility === "ineligible" ? job.eligibility_reason : /^manually /i.test(job.tier_reason ?? "") ? "" : job.tier_reason;
  const plain = (text ?? "").replace(/^[a-z_]+:\s+/, "").trim();
  return plain && plain[0].toUpperCase() + plain.slice(1) + (/[.!?]$/.test(plain) ? "" : ".");
}

/** A posting's text as paragraphs and lists: blank lines part them, and lines that start with a dash are one list. */
export function blocks(text: string): { list: boolean; lines: string[] }[] {
  const out: { list: boolean; lines: string[] }[] = [];
  let fresh = true;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      fresh = true;
      continue;
    }
    const item = /^[-*•·]\s+(.*)$/.exec(line);
    const last = out.at(-1);
    if (last && !fresh && last.list === !!item) last.lines.push(item ? item[1] : line);
    else out.push({ list: !!item, lines: [item ? item[1] : line] });
    fresh = false;
  }
  return out;
}
