/**
 * Rika's wire types (docs/rika-design.md) and the pure helpers her page, her dock and her toasts share.
 */
import type { AgentNow } from "../agentSkills";
import type { Guarantee } from "../agents/agents";
import type { SessionUsage } from "../usage/usage";
import type { Place } from "./shown.svelte";

export type Id = number | string;
export type Tier = "fast" | "standard" | "deep";
export type AgentStatus = "working" | "blocked" | "idle" | "done";

/** `drawn`: he drew it in her field; it is kept dark on white, twice as fine as he saw it (drawing.ts). */
export type SentPicture = { name: string; width: number; height: number; drawn?: boolean };
export type RikaMessage = {
  id: Id;
  conversation_id?: Id;
  role: "user" | "rika";
  text: string;
  /** The pictures sent with it, by the name they are kept under. */
  images?: SentPicture[];
  tier?: Tier;
  model?: string;
  cost_usd?: number | null;
  /** On a rika reply: the user message it answers. */
  reply_to?: Id | null;
  /** A reply paused for an approval is pending until its turn ends. */
  status?: "pending" | "done" | "failed";
  /** How a request reached Rika: typed, spoken or a brain dump's transcript. */
  source?: "typed" | "voice" | "dump";
  /** What the reply cost and the tool path it took; null on user messages. */
  usage?: RikaUsage | null;
  created_at: string;
};
export type RikaAction = {
  id: Id;
  /** The rika reply whose turn ran it. */
  message_id?: Id | null;
  tool: string;
  summary: string;
  reversible: boolean;
  status: "done" | "undone" | "failed";
  created_at?: string;
};
export type RikaApproval = {
  id: Id;
  message_id?: Id | null;
  tool: string;
  summary: string;
  detail: string;
  cost_usd?: number | null;
  status?: "pending" | "approved" | "rejected" | "expired";
  created_at?: string;
};
export type RikaAgent = {
  id: string;
  kind: string;
  name: string;
  status: AgentStatus;
  task: string;
  line: string;
  /** Epoch ms the current state began. */
  since: number;
  where: { herdr_pane: string };
  /** What it uses now (agent skills); null while "Show agent skills and activity" is off for its kind. */
  now?: AgentNow | null;
  /** The mediation guarantee of its pane's newest launch (Settings → Agents); absent from older servers. */
  guarantee?: Guarantee;
  /** Its session's usage (Usage on her page); null while usage is off for its kind. */
  usage?: SessionUsage | null;
};

/** The six areas a brain dump's plan is grouped by, in order. */
export const PLAN_AREAS = ["notes", "tasks", "calendar", "cards", "jobs", "agents"] as const;
export type PlanArea = (typeof PLAN_AREAS)[number];
export type PlanItem = {
  id: string;
  area: PlanArea;
  title: string;
  detail: string;
  /** The words of the dump the item came from. */
  source: string;
  /** Tool calls it makes, e.g. two cards. */
  count: number;
  /** It acts outside the app (starting a worker); approving the plan approves it. */
  outward: boolean;
  /** At most one item per plan asks one question with two or three choices. */
  question: { text: string; choices: string[] } | null;
  choice: number | null;
  picked?: boolean | null;
  result: { status: "done" | "failed" | "skipped"; summary: string; links: string[] } | null;
  /** The question is about a date, so another date may answer it; `time` when it may carry a time. */
  date?: { time: boolean } | null;
};
/** The answer to an item's question: one of its choices, or another date. */
export type PlanChoice = number | { date: string; time: string | null };
export type RikaPlan = {
  id: Id;
  /** A brain dump's plan, a question about a date before a dated item is added, or a check-in on a task whose day passed. */
  plan_kind?: "dump" | "confirm" | "checkin";
  /** The rika reply that carries it. */
  message_id: Id;
  /** The brain dump it plans. */
  request_id: Id;
  items: PlanItem[];
  /** Seconds of talk. */
  duration: number;
  /** The dump note keeping the transcript and links to what the plan made. */
  note: { page_id: number; title: string } | null;
  status: "pending" | "running" | "applied" | "dismissed" | "failed";
  created_at: string;
  decided_at?: string | null;
};

export type VoiceMode = "command" | "dump";
export type Segment = { start: number; end: number; text: string };

export type Entry =
  | ({ kind: "message" } & RikaMessage)
  | ({ kind: "action" } & RikaAction)
  | ({ kind: "approval" } & RikaApproval)
  | ({ kind: "plan" } & RikaPlan)
  | RikaDraft;

type VoiceEvent = { session: string; mode: VoiceMode };
export type StreamEvent =
  | { type: "show"; place: Place; reply_to: Id }
  | { type: "token"; message_id: Id; text: string; reply_to?: Id | null }
  | { type: "message"; message: RikaMessage }
  | { type: "action"; action: RikaAction }
  | { type: "approval"; approval: RikaApproval }
  | { type: "plan"; plan: RikaPlan }
  | { type: "tier"; message_id: Id; tier: Tier; model: string; reply_to?: Id | null }
  | { type: "agents"; agents: RikaAgent[] }
  /** A client action: Rika opened a view (also recorded as an `open_view` action). */
  | { type: "navigate"; view: string; params?: { /** The resume to open on the Resumes page. */ id?: string } }
  /** On-device speech to text, answering this page only (kitty.core.rika.voice). */
  | ({ type: "voice.state"; state: "loading" | "listening" | "finishing" | "cancelled" } & VoiceEvent)
  | ({ type: "voice.partial"; text: string } & VoiceEvent)
  | ({ type: "voice.segment"; index: number } & Segment & VoiceEvent)
  | ({ type: "voice.final"; text: string; segments: Segment[]; duration: number } & VoiceEvent)
  | ({ type: "voice.error"; message: string } & VoiceEvent)
  /** The Whisper model downloading on first use. */
  | { type: "voice.model"; model: string; state: "downloading" | "ready" | "failed"; received: number; total: number; message?: string }
  /** A reply draft changed (drafted, edited, scheduled, sent, cancelled, failed). */
  | { type: "mail"; mail: RikaDraft };

/** Plan items by area, in the areas' order; empty areas are left out. */
export function planGroups(items: PlanItem[]): { area: PlanArea; items: PlanItem[] }[] {
  return PLAN_AREAS.map((area) => ({ area, items: items.filter((item) => item.area === area) })).filter((group) => group.items.length);
}

/**
 * When a question or check-in is placed in the conversation: just after the reply that asks it. A live
 * reply is stamped by this page's clock when its first event lands, which can be after the server made
 * the plan; history already has them in order.
 */
export function askedAt(plan: RikaPlan, reply: { created_at: string } | undefined): string {
  if (!reply || !plan.plan_kind || plan.plan_kind === "dump") return plan.created_at;
  const asked = Date.parse(reply.created_at);
  return asked >= Date.parse(plan.created_at) ? new Date(asked + 1).toISOString() : plan.created_at;
}

/** A picked date (`YYYY-MM-DD`, with `THH:MM` when timed) as the answer "another date"; null until it is one. */
export function otherDate(value: string): { date: string; time: string | null } | null {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/);
  if (!match || Number.isNaN(new Date(`${match[1]}T${match[2] ?? "00:00"}`).getTime())) return null;
  return { date: match[1], time: match[2] ?? null };
}

/** Where a key moves the selection in a radio group of `count` chips (WAI-ARIA radio group); null for other keys. */
export function radioStep(index: number, count: number, key: string): number | null {
  if (count < 1) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** The plan's approve button: all of it, or only the ticked items. */
export function approveLabel(picked: number, total: number): string {
  return picked === total ? `Approve all ${total}` : `Approve ${picked} of ${total}`;
}

/** m:ss (h:mm:ss past an hour) of talk. */
export function talkClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(whole / 60) % 60).padStart(2, "0");
  const ss = String(whole % 60).padStart(2, "0");
  return whole >= 3600 ? `${Math.floor(whole / 3600)}:${mm}:${ss}` : `${Math.floor(whole / 60)}:${ss}`;
}

/** "42% of 145 MB" for the voice model download. */
export function downloadLabel(received: number, total: number): string {
  const percent = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
  return `${percent}% of ${Math.round(total / 1_000_000)} MB`;
}

/**
 * Voice input and speech are the `voice` module's (its pack holds the speech engine): on,
 * with its pack's files present. Without it Rika is text only. `missing` lists modules
 * turned on whose pack is not installed (optional until every bootstrap carries it).
 */
export function voiceEnabled(modules: { enabled: readonly string[]; missing?: readonly string[] }): boolean {
  return modules.enabled.includes("voice") && !(modules.missing ?? []).includes("voice");
}

export type History = { items: Entry[]; has_more?: boolean; next_before?: string | null };

/** The stream stays on the page's own origin; only the scheme changes. */
export function rikaSocketUrl(location: { protocol: string; host: string }): string {
  return `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/rika/stream`;
}

export const entryKey = (entry: Pick<Entry, "kind" | "id">) => `${entry.kind}:${entry.id}`;
const stamp = (entry: Entry) => {
  const time = Date.parse(entry.created_at ?? "");
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
};

/**
 * Merges history pages and live events oldest first. A later copy of an entry replaces
 * the earlier one in place, so a streamed reply keeps its spot when its final text lands.
 */
export function mergeEntries(current: Entry[], incoming: Entry[]): Entry[] {
  const byKey = new Map(current.map((entry) => [entryKey(entry), entry]));
  for (const entry of incoming) {
    const previous = byKey.get(entryKey(entry));
    byKey.set(entryKey(entry), previous ? { ...previous, ...entry, created_at: previous.created_at ?? entry.created_at } as Entry : entry);
  }
  return [...byKey.values()]
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => stamp(a.entry) - stamp(b.entry) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** A reply as plain words and links to files and agent chats, `[plan.md, line 3](file:~/plan.md#3)`; a link still being written stays hidden. */
export function replyParts(text: string): { text: string; link?: string }[] {
  const parts: { text: string; link?: string }[] = [];
  let at = 0;
  for (const found of text.matchAll(/\[([^\]\n]{1,300})\]\(((?:file|chat):[^)\s]+)\)/g)) {
    if (found.index > at) parts.push({ text: text.slice(at, found.index) });
    parts.push({ text: found[1], link: found[2] });
    at = found.index + found[0].length;
  }
  const rest = text.slice(at).replace(/\[([^\]\n]{1,300})\]\((?:file|chat):[^)\s]*$/, "$1");
  if (rest) parts.push({ text: rest });
  return parts;
}

/** The lines of an approval that shows what a file loses and gains (kitty.core.rika.file_tools), "⋯" between two places in it; null for any other. */
export function difference(approval: Pick<RikaApproval, "tool" | "detail">): { kind: "added" | "removed" | "place" | "same"; text: string }[] | null {
  if (approval.tool !== "edit_file" && approval.tool !== "create_file") return null;
  const kinds = { "+": "added", "-": "removed", "@": "place" } as const;
  return approval.detail.replace(/^@@.*\n/, "").split("\n").map((line) => ({ kind: kinds[line[0] as keyof typeof kinds] ?? "same", text: line[0] === "@" ? "⋯" : line }));
}

/** What the conversation draws, oldest first: a day, a message with what its turn did, or something that waits for you. */
export type Block =
  | { kind: "day"; key: string; label: string }
  | { kind: "message"; key: string; message: RikaMessage; actions: RikaAction[] }
  | { kind: "actions"; key: string; actions: RikaAction[] }
  | { kind: "mail"; key: string; drafts: RikaDraft[] }
  | { kind: "plan"; key: string; plan: RikaPlan }
  | { kind: "approval"; key: string; approval: RikaApproval };

/** "Today", "Yesterday" or "Mon, Nov 2". */
export function dayTitle(date: Date, now: Date): string {
  const start = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const ago = Math.round((start(now) - start(date)) / 86_400_000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/**
 * The conversation as blocks. What a turn did goes under the reply that did it; reply drafts next to each other are one
 * card; a reply that only repeats the question its card asks is left out, and so is a discarded draft. A conversation of
 * one day, today, names no day.
 */
export function conversationBlocks(entries: Entry[], now: Date): Block[] {
  const replies = new Set(entries.flatMap((entry) => (entry.kind === "message" ? [String(entry.id)] : [])));
  const done = new Map<string, RikaAction[]>();
  const asked = new Map<string, string>();
  for (const entry of entries) {
    if (entry.kind === "action" && replies.has(String(entry.message_id))) {
      const key = String(entry.message_id);
      done.set(key, [...(done.get(key) ?? []), entry]);
    }
    if (entry.kind === "plan" && entry.plan_kind && entry.plan_kind !== "dump") {
      const questions = entry.items.flatMap((item) => (item.question ? [item.question.text.trim()] : []));
      if (questions.length === 1) asked.set(String(entry.message_id), questions[0]);
    }
  }
  const blocks: Block[] = [];
  const days: { at: number; label: string }[] = [];
  for (const entry of entries) {
    if (entry.kind === "mail" && entry.status === "discarded") continue;
    if (entry.kind === "action" && done.has(String(entry.message_id))) continue;
    if (entry.kind === "message" && asked.get(String(entry.id)) === entry.text.trim() && !done.has(String(entry.id))) continue;
    const date = new Date(entry.created_at ?? "");
    const label = Number.isNaN(date.getTime()) ? "" : dayTitle(date, now);
    if (label && label !== days.at(-1)?.label) days.push({ at: blocks.length, label });
    const last = days.at(-1)?.at === blocks.length ? undefined : blocks.at(-1);
    const key = entryKey(entry);
    if (entry.kind === "message") blocks.push({ kind: "message", key, message: entry, actions: done.get(String(entry.id)) ?? [] });
    else if (entry.kind === "action") last?.kind === "actions" ? last.actions.push(entry) : blocks.push({ kind: "actions", key, actions: [entry] });
    else if (entry.kind === "mail") last?.kind === "mail" ? last.drafts.push(entry) : blocks.push({ kind: "mail", key, drafts: [entry] });
    else if (entry.kind === "plan") blocks.push({ kind: "plan", key, plan: entry });
    else blocks.push({ kind: "approval", key, approval: entry });
  }
  if (days.length === 1 && days[0].label === "Today") return blocks;
  for (const { at, label } of days.reverse()) blocks.splice(at, 0, { kind: "day", key: `day:${blocks[at].key}`, label });
  return blocks;
}

/** A reply that only says again the one thing it did: that line, with its Undo, is enough. */
export const saysOnlyWhatItDid = (message: RikaMessage, actions: RikaAction[]) =>
  actions.length === 1 && message.text.trim().replace(/\.$/, "") === actions[0].summary.trim().replace(/\.$/, "");

/** An agent's state in words, and how long ago it began: "Needs you", "12 min". */
export const AGENT_STATE: Record<AgentStatus, string> = { working: "Working", blocked: "Needs you", idle: "Idle", done: "Done" };
export function sinceLabel(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** An approval's cost estimate; no estimate draws no cost line. */
export function costLabel(usd: number | null | undefined): string {
  if (typeof usd !== "number" || !Number.isFinite(usd)) return "";
  if (usd === 0) return "free";
  if (usd < 0.01) return "under $0.01";
  return `$${usd.toFixed(2)}`;
}

/** A reply's tokens and tool path, recorded by the routing memory. */
export type RikaUsage = {
  tokens_in: number | null;
  tokens_cached: number | null;
  tokens_out: number | null;
  path: string[];
  signature: string;
  remembered: boolean;
  shortcut: boolean;
};

export type MailStatus = "draft" | "scheduled" | "sent" | "cancelled" | "discarded" | "failed";
/** A reply Rika drafted; history and the stream carry it as an entry of kind `mail`. */
export type RikaDraft = {
  kind: "mail";
  id: string;
  mail_id?: string | null;
  message_id?: Id | null;
  thread_id?: string | null;
  to: string;
  subject: string;
  body: string;
  /** What it promises, as the model that wrote it said: exact pieces of `body`. Null when no model wrote it. */
  promises?: string[] | null;
  reply_kind: "scheduling" | "confirmation" | "thanks" | "question" | "personal" | "automated";
  status: MailStatus;
  auto: boolean;
  send_after: string | null;
  sent_at: string | null;
  error: string | null;
  original?: { sender: string; sender_email: string; subject: string; received_at: string; snippet: string } | null;
  created_at?: string;
  updated_at?: string;
};

/** Readout dollars: sub-cent requests keep four places ("$0.0002"); nothing spent is "$0". */
export function usd(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  if (value === 0) return "$0";
  if (value < 0.0001) return "under $0.0001";
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(4).replace(/(\.\d\d\d*?)0+$/, "$1")}`;
}

const count = (value: number) => value.toLocaleString("en");

/**
 * What a reply cost, for its tooltip. A deterministic or shortcut reply ran its tools with no model: "Direct · <path> ·
 * 0 tokens · $0"; the demo's scripted replies say so. A model reply: its tier, the remembered tool path when the routing
 * memory chose it, tokens in (cached), out and the reported cost. "" for the morning brief and replies without numbers.
 */
export function usageReadout(message: Pick<RikaMessage, "tier" | "model" | "cost_usd" | "usage">): string {
  const usage = message.usage;
  if (!usage || message.model === "brief") return "";
  if (message.model === "demo") return "Scripted demo reply · 0 tokens · $0";
  const path = usage.path.join(" → ");
  if (message.model === "deterministic" || message.model === "shortcut" || usage.shortcut)
    return ["Direct", path, "0 tokens", "$0"].filter(Boolean).join(" · ");
  const tier = message.tier ?? "fast";
  return [
    tier[0].toUpperCase() + tier.slice(1),
    usage.remembered && path ? `remembered path ${path}` : "",
    usage.tokens_in == null ? "" : `${count(usage.tokens_in)} in${usage.tokens_cached ? ` (${count(usage.tokens_cached)} cached)` : ""}`,
    usage.tokens_out == null ? "" : `${count(usage.tokens_out)} out`,
    usd(message.cost_usd),
  ].filter(Boolean).join(" · ");
}

/** Whole seconds left before a held send goes out; 0 once it is not held. */
export function holdLeft(draft: Pick<RikaDraft, "status" | "send_after">, now: number): number {
  const at = Date.parse(draft.send_after ?? "");
  if (draft.status !== "scheduled" || Number.isNaN(at)) return 0;
  return Math.max(0, Math.ceil((at - now) / 1000));
}
export const holdClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The kind line of a mail item: auto-send kinds say so. */
export function mailLine(draft: Pick<RikaDraft, "auto" | "status" | "reply_kind">): string {
  if (!draft.auto) return `Reply · ${draft.reply_kind}`;
  return `${draft.status === "sent" ? "Auto-sent" : "Auto-send"} · ${draft.reply_kind}`;
}

/**
 * What the owner has open, shared with Rika on each message (`context` of `/rika/messages`).
 * A view reports its open item with `useFocus` (focus.svelte.ts); App reports the view.
 */
export type RikaFocus = { kind: string; id?: string | number; title: string; detail?: string };
export type RikaContext = { view: string; item?: RikaFocus };
/** The backend's caps and rules (kitty.core.rika.focus): longer text is cut with an ellipsis, so a send never fails on it. */
export const FOCUS_TITLE_MAX = 200;
export const FOCUS_DETAIL_MAX = 300;
const FOCUS_ID_MAX = 120;
const FOCUS_KIND = /^[a-z][a-z_]{0,39}$/;
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** One line of at most `max` characters (whole code points, as Python counts them). */
const clip = (text: string, max: number) => {
  const flat = text.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : flat;
};

/** The cleaned item, or null when it has no valid kind or no title worth sending. */
export function cleanFocus(item: RikaFocus | null | undefined): RikaFocus | null {
  if (!item || !FOCUS_KIND.test(String(item.kind))) return null;
  const title = clip(String(item.title ?? ""), FOCUS_TITLE_MAX);
  if (!title) return null;
  const clean: RikaFocus = { kind: item.kind, title };
  const id = typeof item.id === "string" ? item.id.trim() : item.id;
  if (typeof id === "number" ? Number.isSafeInteger(id) : id && Array.from(id).length <= FOCUS_ID_MAX && !UNPRINTABLE.test(id)) clean.id = id;
  const detail = item.detail ? clip(String(item.detail), FOCUS_DETAIL_MAX) : "";
  if (detail) clean.detail = detail;
  return clean;
}

/**
 * The `context` a message carries: the view, and the open item unless it is skipped. Nothing
 * on Rika's own page, or on home with nothing open: there the owner is looking at Rika herself.
 */
export function focusContext(view: string, item: RikaFocus | null): RikaContext | null {
  const clean = cleanFocus(item);
  if (!view || (!clean && (view === "rika" || view === "today"))) return null;
  return clean ? { view, item: clean } : { view };
}

/** A few things worth asking about each kind of open item (the side panel's suggestion chips). */
const SUGGESTIONS: Record<string, readonly string[]> = {
  profile_section: ["What's missing from this section?", "Tighten this section"],
  reminder: ["What's the next step here?", "Move this to tomorrow"],
  note_page: ["Summarize this page", "Make flashcards from this page", "What should I add here?"],
  calendar_range: ["What's on this week?", "Find me a free hour", "What's overdue?"],
  calendar_event: ["What should I prepare for this?", "Move this to tomorrow"],
  deck: ["Quiz me on this deck", "Which cards do I keep missing?", "Add a few cards to this deck"],
  course: ["What should I study next?", "When is my exam?", "Plan my study week"],
  math_topic: ["Explain this topic simply", "Give me a practice problem"],
  job: ["How well do I match this job?", "What should my cover letter stress?", "Save this job"],
  application: ["What's the next step here?", "Draft a follow-up note"],
  resume: ["Which lines are weakest?", "Suggest a stronger wording"],
  document: ["Summarize this document", "Make flashcards from this document"],
  map: ["Summarize this map", "What's missing from this map?"],
  goal: ["How am I doing on this goal?", "Break this goal into steps"],
  brain_node: ["What's connected to this?", "Summarize this"],
  quick_note: ["Turn this into a task", "File this note in the right place"],
  sheet: ["Summarize this sheet", "What patterns show up here?", "Add a row for today"],
};
export function focusSuggestions(kind: string | null | undefined, enabled: readonly string[]): readonly string[] {
  const asks = (kind && SUGGESTIONS[kind]) || [];
  return enabled.includes("flashcards") ? asks : asks.filter((ask) => !ask.startsWith("Make flashcards"));
}
