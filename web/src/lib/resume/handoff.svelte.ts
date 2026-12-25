import type { JobRef } from "./types";

/** What another page asked the Resumes page to open: a job to tailor for, or one resume. The page takes it once it is on screen. */
export type Wanted = { job: JobRef } | { id: string };
export const wanted = $state<{ now: Wanted | null }>({ now: null });
export function openResume(one: Wanted): void {
  wanted.now = one;
}
