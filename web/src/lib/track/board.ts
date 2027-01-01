import { dayWords } from "../dayWords.ts";

/** A card of `GET /api/pipeline`. */
export type Card = {
  job_id: number;
  company_name: string;
  title: string;
  status: string;
  applied_at: string;
  last_activity_at: string | null;
  next_action_at: string | null;
  has_proposals: boolean;
  /** What became of it, the first move first: confirmed, and not undone. */
  moves: { to_status: string; occurred_at: string }[];
};
export type Reminder = { id: number; kind: string; due_at: string; note: string | null; job_id: number | null; label: string };

export const STAGES = [
  { id: "applied", label: "Applied" },
  { id: "oa", label: "Test" },
  { id: "interview", label: "Interview" },
  { id: "offer", label: "Offer" },
] as const;
/** How an application ends. */
export const ENDS = [
  { id: "rejected", label: "Rejected" },
  { id: "ghosted", label: "No answer" },
  { id: "withdrawn", label: "Withdrawn" },
] as const;
export const isOpen = (status: string): boolean => STAGES.some((stage) => stage.id === status);
export const stageLabel = (id: string): string =>
  [...STAGES, ...ENDS].find((stage) => stage.id === id)?.label ?? id.charAt(0).toUpperCase() + id.slice(1);

/** What a new reminder is usually for, by stage: its text until you write your own. */
export const USUAL: Record<string, string> = { applied: "Follow up", oa: "Due", interview: "Interview", offer: "Answer by" };

/** The text the app gives its own follow-ups; they are all one thing until you write another. */
const OWN_NOTE = /^\d+ days after applying$/;
export const reminderText = (item: Reminder): string =>
  (OWN_NOTE.test(item.note ?? "") ? "" : item.note) || { followup: "Follow up", deadline: "Deadline", opens: "Opens" }[item.kind] || "Reminder";

/** The route lists what is due through today and what is later than now, so today's later ones come twice. */
export const allReminders = (data: { due: Reminder[]; upcoming: Reminder[] }): Reminder[] =>
  [...new Map([...data.due, ...data.upcoming].map((item) => [item.id, item])).values()].sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at));

/** A stored time in words. Noon was given as a day only, and an uneven time ("in a week", from now) is nobody's appointment. */
export function whenWords(value: string, now = new Date()): string {
  const at = new Date(value);
  const day = dayWords(value, now);
  if ((at.getHours() === 12 && at.getMinutes() === 0) || at.getSeconds() || at.getMinutes() % 5) return day;
  return `${day} ${at.toLocaleTimeString("en-US", { hour: "numeric", ...(at.getMinutes() ? { minute: "2-digit" } : {}) })}`;
}
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const daysUntil = (value: string, now: Date) => Math.round((midnight(new Date(value)) - midnight(now)) / 86_400_000);

/**
 * A card's one line: a waiting email, else the next thing to do, else how long nothing has happened. A follow-up is worth a
 * line only from its day on; what you wrote yourself, two weeks ahead. `soon` is what tells it from the others: not the
 * app's own follow-up, which every one without an answer has.
 */
export function cardLine(card: Card, reminders: Reminder[], now = new Date()): { text: string; soon: boolean } {
  if (!isOpen(card.status)) return { text: stageLabel(card.status), soon: false };
  if (card.has_proposals) return { text: "New email", soon: true };
  const quiet = card.last_activity_at ? -daysUntil(card.last_activity_at, now) : 0;
  const ago = quiet <= 0 ? "Today" : quiet === 1 ? "1 day" : `${quiet} days`;
  const next = reminders.find((item) => item.job_id === card.job_id && (item.kind !== "followup" || card.status === "applied")
    && daysUntil(item.due_at, now) <= (item.kind === "followup" ? 0 : 14));
  if (next?.kind === "followup") return { text: `${reminderText(next)} · ${ago}`, soon: reminderText(next) !== "Follow up" };
  if (next) {
    const text = reminderText(next);
    if (daysUntil(next.due_at, now) < 0) return { text, soon: true };
    const when = whenWords(next.due_at, now);
    if (card.status === "interview" && text === USUAL.interview) return { text: when, soon: true };
    return { text: `${text} ${when.replace(/^To/, "to")}`, soon: true };
  }
  if (card.next_action_at && daysUntil(card.next_action_at, now) <= 0) return { text: `Follow up · ${ago}`, soon: false };
  return { text: ago, soon: false };
}

/** When something about it is next, in ms: now for a waiting email, never without one. */
export function nextStep(card: Card, reminders: Reminder[]): number {
  if (card.has_proposals) return 0;
  const due = reminders.filter((item) => item.job_id === card.job_id && (item.kind !== "followup" || card.status === "applied")).map((item) => item.due_at);
  return Math.min(Infinity, ...[...due, ...(card.next_action_at ? [card.next_action_at] : [])].map((at) => Date.parse(at)));
}

/** What an email says happened: "Ridgeline Capital: an interview". */
const NEWS: Record<string, string> = { oa: "a test", interview: "an interview", offer: "an offer", rejected: "they said no", ghosted: "no answer", applied: "they got your application" };
export const news = (company: string, status: string): string => `${company}: ${NEWS[status] ?? stageLabel(status).toLowerCase()}`;

export type Change = { id: number; to_status?: string; status?: string; occurred_at: string; state?: string; undoes_event_id?: number | null };
/** What happened to an application, without what was only proposed or was undone. */
export function timeline<T extends Change>(history: T[]): T[] {
  const undone = new Set(history.map((event) => event.undoes_event_id).filter(Boolean));
  return history.filter((event) => !event.undoes_event_id && !undone.has(event.id) && (!event.state || event.state === "confirmed"));
}
