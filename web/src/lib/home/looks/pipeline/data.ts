/**
 * The pipeline looks' numbers, read from `GET /api/pipeline` alone. Pure, so Node tests can
 * import it. An application's `last_activity_at` is when its status last changed (the
 * server sets both together), so a closed one was active from `applied_at` until then:
 * that is the history the trend, the line and the month grid are drawn from. Cards carrying
 * no dates draw counts only.
 */
export type StageKey = "applied" | "oa" | "interview" | "offer";
export type Stage = { key: StageKey; label: string; icon: string; tone: string };
export type PipelineCard = {
  status?: string;
  company_name?: string | null;
  applied_at?: string | null;
  last_activity_at?: string | null;
  next_action_at?: string | null;
};
export type PipelineAnswer = {
  columns: Record<string, PipelineCard[]>;
  funnel?: { response_rate?: number } & Record<string, unknown>;
};

/** The open stages, as the Track page names and colours them. */
export const STAGES: Stage[] = [
  { key: "applied", label: "Applied", icon: "mail", tone: "var(--c1)" },
  { key: "oa", label: "Assessment", icon: "resumes", tone: "var(--c2)" },
  { key: "interview", label: "Interview", icon: "chat", tone: "var(--c3)" },
  { key: "offer", label: "Offer", icon: "favorites", tone: "var(--c4)" },
];
const OPEN = new Set<string>(STAGES.map((stage) => stage.key));
const DAY = 86_400_000;
const WEEK = 7 * DAY;

export type StageCount = Stage & {
  count: number;
  /** Applications that reached this stage in the last seven days; null without dates. */
  entered: number | null;
  /** The stage's soonest next step still to come: its company and when. */
  next: { company: string; at: Date } | null;
};
export type Summary = {
  stages: StageCount[];
  /** Active applications: every open stage's. */
  total: number;
  /** The busiest stage's count, at least 1. */
  most: number;
  /** Active applications now less a week ago; null without dates. */
  week: number | null;
  /** Active applications at the end of each of the last 30 days, today last; null without dates. */
  series: number[] | null;
  /** Share of every application sent (closed too) that heard back, 0–1, when the server answers it. */
  heard: number | null;
};

const time = (value: string | null | undefined) => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** The look's numbers from a pipeline answer at `now`. */
export function summarize(answer: PipelineAnswer, now = new Date()): Summary {
  const cards = Object.values(answer.columns ?? {}).flat();
  const at = now.getTime();
  const dated = cards.some((card) => time(card.applied_at) !== null);
  const stages = STAGES.map((stage): StageCount => {
    const mine = answer.columns?.[stage.key] ?? [];
    const upcoming = mine
      .map((card) => ({ company: card.company_name ?? "", at: time(card.next_action_at) }))
      .filter((step): step is { company: string; at: number } => step.at !== null && step.at >= at)
      .sort((a, b) => a.at - b.at)[0];
    return {
      ...stage,
      count: mine.length,
      entered: dated ? mine.filter((card) => { const moved = time(card.last_activity_at); return moved !== null && at - moved <= WEEK; }).length : null,
      next: upcoming ? { company: upcoming.company, at: new Date(upcoming.at) } : null,
    };
  });
  const total = stages.reduce((sum, stage) => sum + stage.count, 0);
  /** Active at `moment`: sent by then and, if it is closed now, not closed yet. */
  const activeAt = (moment: number) =>
    cards.filter((card) => {
      const open = OPEN.has(card.status ?? "");
      const sent = time(card.applied_at) ?? (open ? -Infinity : null);
      if (sent === null || sent > moment) return false;
      if (open) return true;
      const closed = time(card.last_activity_at);
      return closed !== null && closed > moment;
    }).length;
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const series = dated ? Array.from({ length: 30 }, (_, index) => (index === 29 ? total : activeAt(end.getTime() - (29 - index) * DAY))) : null;
  const rate = answer.funnel?.response_rate;
  return {
    stages,
    total,
    most: Math.max(1, ...stages.map((stage) => stage.count)),
    week: dated ? total - activeAt(at - WEEK) : null,
    series,
    heard: typeof rate === "number" && Number.isFinite(rate) && cards.length ? rate : null,
  };
}

/** A day on the month grid: its date, and the furthest stage reached by active applications sent that day. */
export type MonthDay = { date: Date; stage: StageKey | null; count: number; today: boolean; future: boolean };

/**
 * The last `weeks` weeks, Monday first, this one last: each day the furthest open stage an
 * application sent that day reached. Null without dates.
 */
export function monthGrid(answer: PipelineAnswer, now = new Date(), weeks = 5): MonthDay[][] | null {
  const cards = STAGES.flatMap((stage) => (answer.columns?.[stage.key] ?? []).map((card) => ({ stage: stage.key, sent: time(card.applied_at) })));
  if (!Object.values(answer.columns ?? {}).flat().some((card) => time(card.applied_at) !== null)) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (weeks - 1) * 7);
  const order = STAGES.map((stage) => stage.key);
  const key = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const byDay = new Map<string, { stage: StageKey; count: number }>();
  for (const card of cards) {
    if (card.sent === null) continue;
    const day = key(new Date(card.sent));
    const seen = byDay.get(day);
    byDay.set(day, {
      stage: seen && order.indexOf(seen.stage) > order.indexOf(card.stage) ? seen.stage : card.stage,
      count: (seen?.count ?? 0) + 1,
    });
  }
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + week * 7 + weekday);
      const found = byDay.get(key(date));
      return { date, stage: found?.stage ?? null, count: found?.count ?? 0, today: date.getTime() === today.getTime(), future: date > today };
    }),
  );
}

/** "Thu 2:00 PM" for a step this week, "Dec 8" beyond it. */
export function when(at: Date, now = new Date()): string {
  const days = (at.getTime() - now.getTime()) / DAY;
  if (days < 6) {
    const midnight = at.getHours() === 0 && at.getMinutes() === 0;
    return at.toLocaleString("en-US", midnight ? { weekday: "short" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
  }
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** A stage's one line: its next step, else how many reached it this week. */
export function lead(stage: StageCount, now = new Date()): string {
  if (stage.next) return [stage.next.company, when(stage.next.at, now)].filter(Boolean).join(", ");
  if (stage.entered) return `${stage.entered} new this week`;
  return "";
}
