/**
 * The session looks' words and numbers, read from `GET /api/usage/session` alone. Pure, so
 * Node tests can import it.
 */
import { money, tokens, type SessionDetail } from "../../../usage/usage.ts";

/** How long the session has run, first request to last: "48m", "1h 52m"; "" without both. */
export function runtime(session: Pick<SessionDetail, "first_at" | "last_at">): string {
  const first = session.first_at ? Date.parse(session.first_at) : NaN;
  const last = session.last_at ? Date.parse(session.last_at) : NaN;
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return "";
  const minutes = Math.round((last - first) / 60_000);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** New tokens per step (input and output, as the shipping sparkline draws them). */
export const tokenSeries = (session: Pick<SessionDetail, "series">) => session.series.map((step) => step.input + step.output);

/** The cost split for a large figure: "$3" and ".41", "≈" kept in front; null with no cost. */
export function costParts(session: Pick<SessionDetail, "cost_usd" | "cost_source">): { whole: string; cents: string } | null {
  const text = money(session.cost_usd, session.cost_source);
  if (!text) return null;
  const dot = text.lastIndexOf(".");
  return dot < 0 ? { whole: text, cents: "" } : { whole: text.slice(0, dot), cents: text.slice(dot) };
}

/** The session's name: its folder, else its agent's label. */
export const sessionName = (session: Pick<SessionDetail, "cwd_name" | "label">) => session.cwd_name || session.label;

/** The agent's mark for its icon. */
export const agentIcon = (session: Pick<SessionDetail, "agent">) => `actor-${session.agent}`;

/** One count with its noun, singular for one: "1 tool call", "63 tool calls". */
export const counted = (count: number, one: string, many = `${one}s`) => `${tokens(count)} ${count === 1 ? one : many}`;
