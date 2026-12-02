/**
 * The template gallery's choices (TemplateGallery.svelte): how it shows the library (Grid,
 * List, Carousel or Help me pick, `ui.home.template_view`), how a template is drawn
 * (`ui.home.template_preview`), its Featured eight, its search, and Help me pick's three
 * questions and their scoring. Pure, so Node tests can import it.
 */
import type { ModuleId } from "../api";
import type { RikaSide } from "./layout.ts";
import { TEMPLATES, TEMPLATE_GROUPS, type HomeStart, type Template, type TemplateGroup, type TemplateId } from "./templates.ts";

export const GALLERY_VIEWS = [
  { id: "grid", label: "Grid" },
  { id: "list", label: "List" },
  { id: "carousel", label: "Carousel" },
  { id: "pick", label: "Help me pick" },
] as const;
export type GalleryView = (typeof GALLERY_VIEWS)[number]["id"];
/** The views that draw their own Use button under the chosen template; the gallery's owner hides its own then. */
export const OWN_USE: readonly GalleryView[] = ["list", "pick"];

/** Wireframe: widgets by title; Blocks: the same shapes without words; Names only: no picture. */
export const PREVIEW_STYLES = [
  { id: "wireframe", label: "Wireframe" },
  { id: "blocks", label: "Blocks" },
  { id: "names", label: "Names only" },
] as const;
export type PreviewStyle = (typeof PREVIEW_STYLES)[number]["id"];

/** The gallery's Featured pill: one or two from every group. */
export const FEATURED: TemplateId[] = ["rika-chat", "learn-chat", "student", "job-search", "builder", "planner", "deep-work", "zen"];

export function featuredTemplates(): Template[] {
  return FEATURED.map((id) => TEMPLATES.find((item) => item.id === id)).filter((item): item is Template => !!item);
}

/** Every word of `query` is somewhere in the template's name, about or group, any case. */
export function matchesSearch(template: Template, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const group = TEMPLATE_GROUPS.find((item) => item.id === template.group)?.label ?? template.group;
  const text = `${template.name} ${template.about} ${group}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

export function searchTemplates(list: readonly Template[], query: string): Template[] {
  return list.filter((template) => matchesSearch(template, query));
}

type Topic = Exclude<TemplateGroup, "chat">;
/** "What do you mostly do?": the library's groups but Chat, which is the start question's. */
export const PICK_GROUPS = TEMPLATE_GROUPS.filter((group): group is Extract<(typeof TEMPLATE_GROUPS)[number], { id: Topic }> => group.id !== "chat");
export const PICK_SIDES = [
  { id: "left", label: "Left" },
  { id: "middle", label: "Middle" },
  { id: "right", label: "Right" },
  { id: "top", label: "Top" },
  { id: "floating", label: "Floating" },
] as const satisfies readonly { id: RikaSide; label: string }[];
export const PICK_STARTS = [
  { id: "widgets", label: "Widgets" },
  { id: "chat", label: "Chat" },
] as const satisfies readonly { id: HomeStart; label: string }[];

/** What each chat start is about, so "Study" plus "Chat" finds Learn with Rika. */
export const CHAT_TOPICS: Record<TemplateId, Topic> = {
  "rika-chat": "plan", "learn-chat": "study", "career-chat": "career", "build-chat": "build", "plan-chat": "plan", "write-chat": "focus",
};
export function topicOf(template: Template): Topic {
  return template.group === "chat" ? (CHAT_TOPICS[template.id] ?? "plan") : template.group;
}

export type PickAnswers = { does: Topic; side: (typeof PICK_SIDES)[number]["id"]; start: HomeStart };

/** The answers that describe `template`: Help me pick starts from the suggested one. */
export function answersFor(template: Template): PickAnswers {
  const side = PICK_SIDES.find((item) => item.id === template.home.rika_side)?.id ?? "left";
  return { does: topicOf(template), side, start: template.home.start };
}

/**
 * Help me pick's one suggestion from `pool`: the group (a chat start by its topic) counts
 * most, then Rika's side, then the start; a tie goes to the first in library order. No
 * template stands Rika on top or floating, so those answers rest on the group and start
 * (`seated` then moves Rika there).
 */
export function pickTemplate(answers: PickAnswers, pool: readonly Template[] = TEMPLATES): Template | undefined {
  const score = (template: Template) =>
    (topicOf(template) === answers.does ? 4 : 0) + (template.home.rika_side === answers.side ? 2 : 0) + (template.home.start === answers.start ? 1 : 0);
  let best: Template | undefined;
  for (const template of pool) if (!best || score(template) > score(best)) best = template;
  return best;
}

/** The pick as Help me pick uses it: on top or floating, the template with Rika moved there; else the template as it is. */
export function seated(template: Template, side: PickAnswers["side"]): Template {
  return side === "top" || side === "floating" ? { ...template, home: { ...template.home, rika_side: side } } : template;
}

/** The module registry's names (src/kitty/modules.json), for the List view's small print. */
export const MODULE_LABELS: Record<ModuleId, string> = {
  applyai: "ApplyAI", workspace: "Workspace", math: "Math", learnharness: "LearnHarness", terminal: "Terminal", voice: "Voice", brain: "Brain",
};

/** "Uses Workspace and Math". */
export function usesLine(template: Template): string {
  const words = template.modules.map((id) => MODULE_LABELS[id] ?? id);
  return `Uses ${words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`}`;
}

const PLACES: Record<string, string> = { left: "on the left", middle: "in the middle", right: "on the right", top: "on top", floating: "floating" };

/** Where Rika stands in the template: "Rika on the left", "Rika in the drawer", or a chat start. */
export function placeLine(template: Template): string {
  if (template.home.start === "chat") return "Opens on a question to Rika";
  if (!template.home.panel) return "Rika in the drawer";
  return `Rika ${PLACES[template.home.rika_side] ?? template.home.rika_side}`;
}
