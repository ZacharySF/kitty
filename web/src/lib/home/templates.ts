/**
 * Templates: a named home and the modules it uses. A template places the widgets, Rika's
 * panel (its side, share and whether it is on home at all), the colours and how home starts:
 * on its widgets, or on one question to Rika (`start: "chat"`, the Chat group). The first
 * four are also the answers to the first-run question (`use`), so an answer preselects its
 * template's modules; the rest are the library, shown by group. Applying a template only
 * arranges home (`ui.home` in the build); the modules it lacks are offered one by one.
 * Pure, so Node tests can import it.
 */
import type { ModuleId } from "../api";
import { HOME_WIDGETS, type HomeLayout, type HomeWidgetId, type RikaSide } from "./layout.ts";

/** How home opens: its widgets beside Rika, or Rika alone asking one question. */
export const HOME_STARTS = ["widgets", "chat"] as const;
export type HomeStart = (typeof HOME_STARTS)[number];

/**
 * A chat start's look (`ui.home.chat_look`): the question centred over one large field; a greeting with the field pinned
 * at the page's foot and small prompt cards over it; centred with a thin rail of Today and Up next; the question over a
 * 2×2 of prompt cards, each with a line of what it does; or one command line with its prompts as a list (↑↓, Enter).
 */
export const CHAT_LOOKS = ["centred", "composer", "rail", "cards", "command"] as const;
export type ChatLook = (typeof CHAT_LOOKS)[number];
/** After the first message (`ui.home.chat_after`): the conversation stays alone; home turns to its widgets with Rika's panel carrying it; or the widgets join as a narrow rail. */
export const CHAT_AFTER = ["stay", "widgets", "rail"] as const;
export type ChatAfter = (typeof CHAT_AFTER)[number];
/** The way to the widgets from a chat start (`ui.home.chat_widgets`): the Widgets button, the board below the question, or Alt + W. */
export const CHAT_WIDGETS = ["button", "below", "key"] as const;
export type ChatWidgets = (typeof CHAT_WIDGETS)[number];

const known = <T extends string>(values: readonly T[], saved: unknown): T => values.find((value) => value === saved) ?? values[0];
/** The saved chat choices; a value this build does not know is the first (today's). */
export function chatChoices(home: { chat_look?: unknown; chat_after?: unknown; chat_widgets?: unknown }): { look: ChatLook; after: ChatAfter; widgets: ChatWidgets } {
  return { look: known(CHAT_LOOKS, home.chat_look), after: known(CHAT_AFTER, home.chat_after), widgets: known(CHAT_WIDGETS, home.chat_widgets) };
}

export const TEMPLATE_GROUPS = [
  { id: "chat", label: "Chat" },
  { id: "study", label: "Study" },
  { id: "career", label: "Career" },
  { id: "build", label: "Build" },
  { id: "plan", label: "Plan" },
  { id: "focus", label: "Focus" },
] as const;
export type TemplateGroup = (typeof TEMPLATE_GROUPS)[number]["id"];

export type TemplateId = string;
export interface Template {
  id: TemplateId;
  name: string;
  group: TemplateGroup;
  /** What the template leads with, a fragment of at most 12 words (its tooltip and card line). */
  about: string;
  /** The answer to "What will you use rika! for?" that picks it; none for a library-only template. */
  use?: string;
  /** A chat start's question, the page title while the conversation is empty. */
  ask?: string;
  /** A chat start's things to ask, under its field; none for the others. */
  prompts: string[];
  /** What each prompt does, a muted line under it on the cards look; only a chat start has them. */
  hints?: string[];
  modules: ModuleId[];
  home: {
    columns: HomeWidgetId[][];
    hidden: HomeWidgetId[];
    rika_side: RikaSide;
    /** Rika's share of home's width; 0 keeps the usual width. */
    rika: number;
    /** Rika's panel on home; off, Rika stays in the drawer (Ctrl + J). */
    panel: boolean;
    start: HomeStart;
    /** A chat start's look; none is the centred one. */
    chat_look?: ChatLook;
    /** Colour-coded widgets, `widget:tone` (home/tones.ts). */
    tones: string[];
  };
}

type Spec = {
  id: TemplateId; name: string; group: TemplateGroup; about: string; modules: ModuleId[]; columns: HomeWidgetId[][];
  side?: RikaSide; rika?: number; panel?: boolean; tones?: string[]; use?: string; ask?: string; prompts?: string[]; hints?: string[]; look?: ChatLook;
};

/** Hidden is every widget that would otherwise join home by itself and is not placed. */
function template({ id, name, group, about, modules, columns, side = "left", rika = 0, panel = true, tones = [], use, ask, prompts = [], hints, look }: Spec): Template {
  const placed = new Set<string>(columns.flat());
  const hidden = HOME_WIDGETS.filter((widget) => !("library" in widget) && !placed.has(widget.id)).map((widget) => widget.id);
  return {
    id, name, group, about, ...(use ? { use } : {}), ...(ask ? { ask } : {}), prompts, ...(hints ? { hints } : {}), modules,
    home: { columns, hidden, rika_side: side, rika, panel, start: ask ? "chat" : "widgets", ...(look ? { chat_look: look } : {}), tones },
  };
}

/** One tone per placed widget, in order, from the theme's six. */
const toned = (columns: HomeWidgetId[][]) => columns.flat().map((id, index) => `${id}:c${(index % 6) + 1}`);

export const TEMPLATES: Template[] = [
  // The first-run answers come first.
  template({ id: "student", name: "Student", group: "study", about: "Up next and a focus timer beside Rika", use: "Studying",
    modules: ["workspace", "math"], columns: [["next", "focus", "note"], ["agenda"]] }),
  template({ id: "job-search", name: "Career", group: "career", about: "Today and what to follow up on", use: "Finding a job",
    modules: ["applyai", "workspace"], columns: [["agenda", "next"], ["note"]] }),
  template({ id: "builder", name: "Builder", group: "build", about: "Running agents and their session first", use: "Building with agents",
    modules: ["terminal", "workspace", "brain"], columns: [["agents", "session", "note"], ["agenda", "next"]] }),
  template({ id: "minimal", name: "Minimal", group: "plan", about: "Today and a quick note, nothing else", use: "Notes and a calendar",
    modules: ["workspace"], columns: [["agenda", "note"]] }),

  // Chat: home opens on one question to Rika, each look shown by one of them.
  template({ id: "rika-chat", name: "Ask Rika", group: "chat", about: "One question to Rika; nothing else on home",
    modules: ["workspace"], columns: [["agenda", "note"], ["next"]],
    ask: "What do you want to do?", prompts: ["Plan my day", "What is due this week?", "Summarise my inbox", "Quiz me on chapter 4"],
    hints: ["Orders today's tasks around your classes", "Deadlines from every module, soonest first", "Three lines per thread worth answering", "Ten questions, harder as you go"] }),
  template({ id: "learn-chat", name: "Learn with Rika", group: "chat", about: "Start from a topic; Rika builds the lesson", look: "cards",
    modules: ["workspace", "math"], columns: [["next", "focus"], ["cards"]],
    ask: "What do you want to learn?", prompts: ["Teach me eigenvalues", "Quiz me on chapter 7", "Flashcards from my notes", "Explain my last mistake"],
    hints: ["A short lesson with worked examples", "Ten questions, harder as you go", "Cards from what you wrote this week", "Where the last answer went wrong"] }),
  template({ id: "career-chat", name: "Career chat", group: "chat", about: "Jobs, applications and interviews, asked in words",
    modules: ["applyai", "workspace"], columns: [["pipeline", "next"], ["agenda"]],
    ask: "What job are you after?", prompts: ["Find quant internships", "Prep me for an interview", "Which applications need me?", "Draft a follow-up email"],
    hints: ["Open roles that match your profile", "Likely questions with your own stories", "Applications waiting on you, oldest first", "A short note to a recruiter"] }),
  template({ id: "build-chat", name: "Build chat", group: "chat", about: "Describe the task and an agent picks it up", look: "command",
    modules: ["terminal", "workspace"], columns: [["agents", "session"], ["note"]],
    ask: "What are we building?", prompts: ["Start an agent on a bug", "Review my last session", "Plan this feature", "Explain this error"],
    hints: ["An agent reproduces and fixes it", "What changed and what is left", "Steps, files and risks first", "What it means and what to try"] }),
  template({ id: "plan-chat", name: "Plan chat", group: "chat", about: "Talk the day through before you see it", look: "rail",
    modules: ["workspace"], columns: [["agenda", "week"], ["next"]],
    ask: "What is on your plate today?", prompts: ["Plan my week", "Move my 3pm", "Add a gym session", "What can wait?"],
    hints: ["Your week laid out around fixed events", "Finds the next free hour", "A slot that fits today", "Tasks that can move without harm"] }),
  template({ id: "write-chat", name: "Writing chat", group: "chat", about: "Draft with Rika, your notes close by", look: "composer",
    modules: ["workspace"], columns: [["note"], ["goals"]],
    ask: "What are you writing?", prompts: ["Outline an essay", "Tighten this paragraph", "Turn notes into a draft", "Suggest a title"],
    hints: ["Sections and the point of each", "Shorter, same meaning, your voice", "A first draft from your notes", "Five options in your tone"] }),

  // Study.
  template({ id: "exam-week", name: "Exam week", group: "study", about: "The week, flashcards and a timer, colour-coded", side: "right",
    modules: ["workspace"], columns: [["week", "cards", "focus"], ["next", "goals"]], tones: toned([["week", "cards", "focus"], ["next", "goals"]]) }),
  template({ id: "stem", name: "Math and science", group: "study", about: "Rika between practice and the plan", side: "middle",
    modules: ["workspace", "math"], columns: [["next", "focus", "cards"], ["agenda", "goals"]] }),
  template({ id: "memorise", name: "Memorising", group: "study", about: "Flashcards first, a timer beside them",
    modules: ["workspace"], columns: [["cards", "focus"], ["agenda", "note"]] }),
  template({ id: "lecture", name: "Lecture notes", group: "study", about: "A big note to write in, cards to make after", side: "right",
    modules: ["workspace"], columns: [["note", "cards"], ["agenda"]] }),
  template({ id: "night-before", name: "Night before", group: "study", about: "Cards, a timer and the clock, Rika in the middle", side: "middle",
    modules: ["workspace"], columns: [["cards", "focus"], ["clock", "next"]], tones: toned([["cards", "focus"], ["clock", "next"]]) }),
  template({ id: "revision", name: "Revision plan", group: "study", about: "The week and your goals beside a wide Rika", rika: 0.36,
    modules: ["workspace"], columns: [["week", "goals"], ["cards", "focus"]] }),

  // Career.
  template({ id: "interview", name: "Interview prep", group: "career", about: "Applications, practice cards and notes", side: "right",
    modules: ["applyai", "workspace"], columns: [["pipeline", "next"], ["agenda", "cards", "note"]] }),
  template({ id: "internship", name: "Internship hunt", group: "career", about: "Applications and goals, then the week",
    modules: ["applyai", "workspace"], columns: [["pipeline", "goals"], ["next", "week"]] }),
  template({ id: "applications-board", name: "Application board", group: "career", about: "Every stage at a glance, Rika in the middle", side: "middle",
    modules: ["applyai", "workspace"], columns: [["pipeline", "next"], ["week", "goals"]], tones: toned([["pipeline", "next"], ["week", "goals"]]) }),
  template({ id: "networking", name: "Networking", group: "career", about: "Calls today, notes from them, follow-ups next", side: "right",
    modules: ["applyai", "workspace"], columns: [["agenda", "note"], ["next", "pipeline"]] }),
  template({ id: "offer-season", name: "Offer season", group: "career", about: "Offers, deadlines and the clock", side: "right",
    modules: ["applyai"], columns: [["pipeline", "goals"], ["clock"]] }),
  template({ id: "job-sprint", name: "Job sprint", group: "career", about: "Follow-ups and a timer for a sprint of applying", side: "middle", rika: 0.24,
    modules: ["applyai", "workspace"], columns: [["next", "pipeline"], ["agenda", "focus"]] }),

  // Build.
  template({ id: "agent-ops", name: "Agent ops", group: "build", about: "Agents and goals, with the clock", side: "right",
    modules: ["terminal"], columns: [["agents", "session"], ["goals", "clock"]] }),
  template({ id: "founder", name: "Founder", group: "build", about: "Goals, agents and the week around Rika", side: "middle",
    modules: ["terminal", "workspace"], columns: [["goals", "agents", "note"], ["week", "next"]] }),
  template({ id: "pairing", name: "Pairing", group: "build", about: "One agent session beside a wide Rika", side: "right", rika: 0.4,
    modules: ["terminal", "workspace"], columns: [["session", "agents"], ["note"]] }),
  template({ id: "ship-week", name: "Ship week", group: "build", about: "Agents and the week, colour-coded", side: "middle",
    modules: ["terminal", "workspace"], columns: [["agents", "week"], ["goals", "next"]], tones: toned([["agents", "week"], ["goals", "next"]]) }),
  template({ id: "agent-watch", name: "Agent watch", group: "build", about: "Live agents in one column, Rika wide", rika: 0.42,
    modules: ["terminal"], columns: [["agents", "session", "clock"]] }),

  // Plan.
  template({ id: "planner", name: "Planner", group: "plan", about: "The week and today, then what is next",
    modules: ["workspace"], columns: [["week", "agenda"], ["next", "goals"]] }),
  template({ id: "goals-first", name: "Goal setter", group: "plan", about: "Goals and the clock lead", side: "right",
    modules: ["workspace"], columns: [["goals", "clock"], ["next", "note"]] }),
  template({ id: "week-ahead", name: "Week ahead", group: "plan", about: "The whole week, colour-coded", side: "right",
    modules: ["workspace"], columns: [["week", "agenda"], ["next"]], tones: toned([["week", "agenda"], ["next"]]) }),
  template({ id: "morning", name: "Morning", group: "plan", about: "Today and the clock, a note for the day",
    modules: ["workspace"], columns: [["agenda", "clock"], ["next", "note"]] }),
  template({ id: "dashboard", name: "Dashboard", group: "plan", about: "Goals, applications, the week and the clock", side: "middle",
    modules: ["workspace", "applyai"], columns: [["goals", "pipeline"], ["week", "clock"]], tones: toned([["goals", "pipeline"], ["week", "clock"]]) }),
  template({ id: "rika-first", name: "Rika first", group: "plan", about: "Rika at its widest, one column of the day", rika: 0.45,
    modules: ["workspace"], columns: [["agenda", "next", "note"]] }),
  template({ id: "everything", name: "Everything", group: "plan", about: "Every widget, Rika in the middle", side: "middle",
    modules: ["workspace", "applyai", "terminal"],
    columns: [["agenda", "week", "note", "focus", "cards"], ["next", "goals", "pipeline", "agents", "session"]] }),

  // Focus.
  template({ id: "deep-work", name: "Deep work", group: "focus", about: "A timer and goals, little else",
    modules: ["workspace"], columns: [["focus", "goals"], ["agenda"]] }),
  template({ id: "writer", name: "Writer", group: "focus", about: "A note to write in and a timer", side: "right",
    modules: ["workspace"], columns: [["note", "focus"], ["goals", "week"]] }),
  template({ id: "researcher", name: "Researcher", group: "focus", about: "Notes and goals, cards to remember them",
    modules: ["workspace", "brain"], columns: [["note", "goals"], ["agenda", "cards"]] }),
  template({ id: "calm", name: "Calm", group: "focus", about: "The clock and today, softly coloured", side: "right",
    modules: ["workspace"], columns: [["clock", "agenda"]], tones: ["clock:c5", "agenda:c6"] }),
  template({ id: "zen", name: "Zen", group: "focus", about: "Only a clock and a timer; Rika waits in the drawer", panel: false,
    modules: ["workspace"], columns: [["clock", "focus"]] }),
  template({ id: "one-thing", name: "One thing", group: "focus", about: "A timer and the next thing, nothing more", side: "middle",
    modules: ["workspace"], columns: [["focus"], ["next"]] }),
  template({ id: "reading", name: "Reading", group: "focus", about: "A note for what you read and your goals", side: "right",
    modules: ["workspace"], columns: [["note", "goals"]] }),
];
/** The first-run question's answers. */
export const USES = TEMPLATES.filter((item) => item.use);

/** A group's templates, in library order. */
export function templatesIn(group: TemplateGroup): Template[] {
  return TEMPLATES.filter((item) => item.group === group);
}

/**
 * What a chat start asks: the saved template's question, prompts and their lines, or (a template that is
 * not a chat one, none, or one this build does not know) Ask Rika's "What do you want to do?".
 */
export function chatStart(saved: string): { ask: string; prompts: string[]; hints: string[] } {
  const found = TEMPLATES.find((item) => item.id === saved && item.ask) ?? TEMPLATES.find((item) => item.id === "rika-chat")!;
  return { ask: found.ask!, prompts: [...found.prompts], hints: [...(found.hints ?? [])] };
}

/** The modules the pressed answers want, each once. */
export function wantedModules(answers: readonly string[]): ModuleId[] {
  return [...new Set(TEMPLATES.filter((template) => answers.includes(template.id)).flatMap((template) => template.modules))];
}

export type Signals = { enabled: readonly string[]; counts?: { jobs: number; applications: number } };

/**
 * The template Rika offers: the one whose modules best match what is on (each one on
 * counts for it, each one off against), job records tipping a tie toward Career.
 */
export function suggestTemplate({ enabled, counts }: Signals): Template {
  const records = (counts?.jobs ?? 0) + (counts?.applications ?? 0);
  const score = (template: Template) =>
    template.modules.reduce((sum, id) => sum + (enabled.includes(id) ? 1 : -1), 0)
    + (template.id === "job-search" && enabled.includes("applyai") && records ? 1 : 0);
  // Rika offers one of the four plain answers; the rest of the library is for browsing.
  return USES.reduce((best, template) => (score(template) > score(best) ? template : best));
}

const list = (words: string[]) => (words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Rika's one-line case for a template: what it saw, and what the layout leads with. */
export function suggestionLine(template: Template, { enabled, counts }: Signals): string {
  const first = template.home.columns[0].map((id) => HOME_WIDGETS.find((widget) => widget.id === id)!.title);
  const layout = `The ${template.name} layout puts ${list(first)} first.`;
  if (template.id === "job-search" && enabled.includes("applyai") && counts && counts.jobs + counts.applications)
    return `You have ${plural(counts.applications, "application")} and ${plural(counts.jobs, "job")}. ${layout}`;
  return layout;
}

/** The template's modules that are not in the saved selection, in its own order. */
export function missingModules(template: Template, configured: readonly string[]): ModuleId[] {
  return template.modules.filter((id) => !configured.includes(id));
}

/** "It also uses Math, which is off." */
export function missingLine(labels: string[]): string {
  return labels.length ? `It also uses ${list(labels)}, which ${labels.length === 1 ? "is" : "are"} off.` : "";
}

/** The build's home as a template writes it: everything `arrangement` sets. */
export type TemplateHome = HomeLayout & {
  widths: number[]; heights: string[]; spans: string[]; rika: number; rika_side: RikaSide; start: HomeStart; chat_look: ChatLook; tones: string[]; template: TemplateId; template_offered: true;
};

/**
 * What applying writes to the build: the arrangement, Rika's place (off home is "rika" among
 * the hidden), the start, its look and colours, even shares and no hand-set heights or widths, which template it
 * was (a chat start's question), and that the offer was made.
 */
export function arrangement(template: Template): { ui: { home: TemplateHome } } {
  const { columns, hidden, panel, rika, rika_side, start, chat_look = "centred", tones } = template.home;
  return {
    ui: {
      home: {
        columns: columns.map((column) => [...column]), hidden: panel ? [...hidden] : [...hidden, "rika"], widths: [1, 1], heights: [], spans: [],
        rika, rika_side, start, chat_look, tones: [...tones], template: template.id, template_offered: true,
      },
    },
  };
}
