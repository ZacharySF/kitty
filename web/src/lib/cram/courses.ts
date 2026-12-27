/** Whether Cram answers (kitty.cram_runtime): `stopped` is one that can be started, `missing` one that is not installed. */
export type CramState = "running" | "starting" | "stopped" | "missing";
/** A course of Cram's, as `GET /api/cram/courses` gives it (kitty.cram_runtime): `left` is what today's plan still has,
 *  null when Cram could not say, and `next` the first of it. */
export type CramCourse = {
  id: string;
  title: string;
  subject: string;
  exam: { label: string; at: number } | null;
  left: number | null;
  next: string | null;
};
