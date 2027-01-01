import type { Filters } from "./filters";

/** What another page asked the job search to show. The search takes it once it is on screen. */
export const sought = $state<{ now: { search: string; filters?: Filters; ids?: number[] } | null }>({ now: null });
/** `ids` are jobs that answer a question: they stand first among all of them, the first one opened. */
export function showJobs(ids: number[]): void {
  sought.now = { search: "", ids };
}
export function seekJobs(search: string, filters?: Filters): void {
  sought.now = { search, filters };
  location.hash = "#jobs";
}
