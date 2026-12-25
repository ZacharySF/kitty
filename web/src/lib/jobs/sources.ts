import { shortDate } from "./words.ts";

/** What one source brought back in a run (`result.sources` of a finished discovery task). */
export type SourceRun = { new?: number; status?: string };

/** "3 new jobs from 5 sources; 1 did not finish." */
export function runSummary(sources: Record<string, SourceRun>): string {
  const runs = Object.values(sources);
  const found = runs.reduce((sum, run) => sum + (run.new ?? 0), 0);
  const unfinished = runs.filter((run) => run.status !== "ok").length;
  return `${found === 0 ? "No new jobs" : found === 1 ? "1 new job" : `${found} new jobs`} from ${runs.length} ${runs.length === 1 ? "source" : "sources"}`
    + (unfinished ? `; ${unfinished} did not finish.` : ".");
}

/** How long ago, in words: "Just now", "5 minutes ago", "Yesterday", then the date. */
export function ago(value: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(value)) / 60_000);
  if (Number.isNaN(minutes)) return value;
  const count = (amount: number, unit: string) => `${amount} ${unit}${amount === 1 ? "" : "s"} ago`;
  if (minutes < 1) return "Just now";
  if (minutes < 60) return count(minutes, "minute");
  if (minutes < 24 * 60) return count(Math.floor(minutes / 60), "hour");
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? "Yesterday" : days < 7 ? count(days, "day") : shortDate(value, now);
}

/** A source's last run in one line: when, and how it went. */
export function lastRun(source: { status: string; last_run: string | null; jobs_seen: number | null }, now = new Date()): string {
  if (!source.last_run) return "Never run";
  const when = ago(source.last_run, now);
  if (source.status === "error") return `${when}, failed`;
  if (source.status === "rate_limited") return `${when}, blocked by the site`;
  const jobs = source.jobs_seen === null ? "" : `, ${source.jobs_seen.toLocaleString()} ${source.jobs_seen === 1 ? "job" : "jobs"}`;
  return `${when}${jobs}${source.status === "partial" ? ", incomplete" : ""}`;
}
