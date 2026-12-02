/**
 * The Widget looks module's choice of look per widget (the build's `ui.home.looks`, one
 * `widget:look` entry per widget drawn in other than its default). Pure, so Node tests can import it.
 */
import type { WidgetLook } from "./types";

/** The look id saved for `widget`, or null. */
export function lookOf(saved: readonly string[], widget: string): string | null {
  return saved.find((item) => item.startsWith(`${widget}:`))?.slice(widget.length + 1) ?? null;
}

/** `saved` with `widget` drawn as `look`, or back to its default (null); other widgets' entries are kept. */
export function withLook(saved: readonly string[], widget: string, look: string | null): string[] {
  const rest = saved.filter((item) => !item.startsWith(`${widget}:`));
  return look === null ? rest : [...rest, `${widget}:${look}`];
}

/**
 * The look `widget` draws from its `looks`: with the module on, the saved one if the list has it;
 * otherwise the first (the default). Null when the widget has no looks: it keeps its own component.
 */
export function pickLook(looks: readonly WidgetLook[], saved: readonly string[], widget: string, on: boolean): WidgetLook | null {
  const id = on ? lookOf(saved, widget) : null;
  return looks.find((look) => look.id === id) ?? looks[0] ?? null;
}
