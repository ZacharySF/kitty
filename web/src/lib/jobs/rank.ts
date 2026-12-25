export type Estimate = {
  estimate_id: string;
  model: string;
  cap_usd: number;
  to_send: number;
  cached: number;
  rules: number;
  now: { usd: number; input_tokens: number; output_tokens: number };
  batch: { usd: number; input_tokens: number; output_tokens: number };
};

/** A price that never reads as free when it is not: "$0", "$0.0042", "$1.20". */
export const dollars = (usd: number): string => (usd === 0 ? "$0" : `$${usd < 0.1 ? usd.toFixed(4) : usd.toFixed(2)}`);

const jobs = (count: number) => `${count} ${count === 1 ? "job" : "jobs"}`;

/** What a finished run did, in one sentence. */
export function outcome(result: Record<string, unknown> | null): string {
  if (!result) return "Nothing to do";
  if (typeof result.error === "string") return result.error;
  if (Array.isArray(result.batches)) {
    const ranked = result.batches.reduce((sum, batch) => sum + Number(batch.applied ?? 0), 0);
    return result.batches.length ? `${jobs(ranked)} ranked` : "No results ready yet";
  }
  if (result.mode === "batch") return `${jobs(Number(result.sent ?? 0))} sent; collect the results later`;
  const ranked = Number(result.applied ?? 0) + Number(result.cached_applied ?? 0) + Number(result.rules_set ?? 0);
  const left = Number(result.skipped_for_cap ?? 0);
  const failed = Number(result.error_count ?? 0);
  return [`${jobs(ranked)} ranked for ${dollars(Number(result.cost_usd ?? 0))}`, left ? `${left} left out by the limit` : "", failed ? `${failed} failed` : ""].filter(Boolean).join(", ");
}
