import { TEMPLATES, TEMPLATE_GROUPS, templatesIn, type Template, type TemplateGroup } from "../../lib/home/templates";

/* The real templates, read for the mocks. */

export const byId = (id: string): Template => TEMPLATES.find((item) => item.id === id) ?? TEMPLATES[0];

/** `widget:c3` tones as HomeMock's `{ widget: "var(--c3)" }`. */
export function tonesOf(template: Template): Record<string, string> {
  return Object.fromEntries(template.home.tones.map((pair) => {
    const [widget, tone] = pair.split(":");
    return [widget, `var(--${tone})`];
  }));
}

export const sideLabel = (template: Template) =>
  !template.home.panel ? "Rika in the drawer" : `Rika ${template.home.rika_side}`;
export const startLabel = (template: Template) => (template.home.start === "chat" ? "Opens on chat" : "Opens on widgets");

/** A few from every group, for the card grids. */
export const SAMPLE: Template[] = TEMPLATE_GROUPS.map((group) => templatesIn(group.id as TemplateGroup)[0]).filter(Boolean);

export const GROUPS = TEMPLATE_GROUPS;
export { TEMPLATES, templatesIn };
