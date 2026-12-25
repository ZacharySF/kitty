import { api, type TaskRecord } from "../api";
import { runSummary, type SourceRun } from "./sources";

/** Waits for a background task to end; null once `gone()` says its page has closed. */
export async function finish(task: TaskRecord, gone: () => boolean, failure: string): Promise<TaskRecord | null> {
  let current = task;
  while (current.status === "running" && !gone()) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    current = await api<TaskRecord>(`/tasks/${task.id}`);
  }
  if (gone()) return null;
  if (current.status !== "completed") throw new Error(current.error || failure);
  return current;
}

/** Fetches jobs from every enabled free source, or from `name` alone, and says what came in. A paid source runs only up to the `approved` price. */
export async function runSources(gone: () => boolean, name?: string, approved?: number): Promise<string | null> {
  const { task } = await api<{ task: TaskRecord }>(name ? `/sources/${encodeURIComponent(name)}/run` : "/sources/run",
    { confirm: true, ...(approved === undefined ? {} : { approve_usd: approved }) });
  const done = await finish(task, gone, "The search did not finish.");
  return done && runSummary((done.result as { sources?: Record<string, SourceRun> } | null)?.sources ?? {});
}

/** The most postings one check may ask for. */
export const CHECK_LIMIT = 100;

/** Asks the employers' public pages whether these postings are still open; what it found, in words. */
export async function checkPostings(ids: number[], gone: () => boolean): Promise<string | null> {
  const { task } = await api<{ task: TaskRecord }>("/postings/refresh", { confirm: true, limit: ids.length, job_ids: ids });
  const done = await finish(task, gone, "The check did not finish.");
  if (!done) return null;
  const postings = (done.result as { postings?: { status: string }[] } | null)?.postings;
  if (!postings) throw new Error("The check came back incomplete.");
  const closed = postings.filter((item) => item.status === "closed").length;
  const open = postings.filter((item) => item.status === "open").length;
  const unsure = postings.length - open - closed;
  return [`${open} still open`, closed && `${closed} closed`, unsure && `${unsure} not clear`].filter(Boolean).join(", ");
}
