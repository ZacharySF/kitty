import type { Filters } from "./filters";

/** What another page asked the job search to show. The search takes it once it is on screen. */
export const sought = $state<{ now: { search: string; filters?: Filters } | null }>({ now: null });
export function seekJobs(search: string, filters?: Filters): void {
  sought.now = { search, filters };
  location.hash = "#jobs";
}
