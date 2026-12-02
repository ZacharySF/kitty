/**
 * Every home widget's looks (the Widget looks module), and the one a build draws for a widget.
 * A widget's first look is its default (the one drawn while the module is off); a widget with
 * no looks (Agents) keeps the component it has always drawn.
 */
import type { BuildUi } from "../../buildCore.ts";
import type { HomeWidgetId } from "../layout.ts";
import { LOOKS as agenda } from "./agenda/index.ts";
import { LOOKS as cards } from "./cards/index.ts";
import { LOOKS as clock } from "./clock/index.ts";
import { LOOKS as focus } from "./focus/index.ts";
import { LOOKS as goals } from "./goals/index.ts";
import { LOOKS as next } from "./next/index.ts";
import { LOOKS as note } from "./note/index.ts";
import { pickLook } from "./pick.ts";
import { LOOKS as pipeline } from "./pipeline/index.ts";
import { LOOKS as session } from "./session/index.ts";
import type { WidgetLook } from "./types";
import { LOOKS as week } from "./week/index.ts";

const BY_WIDGET: Partial<Record<HomeWidgetId, readonly WidgetLook[]>> = { agenda, cards, clock, focus, goals, next, note, pipeline, session, week };

/** `widget`'s looks, its default first; none for a widget without any. */
export function looksFor(widget: HomeWidgetId): readonly WidgetLook[] {
  return BY_WIDGET[widget] ?? [];
}

/** The look the build draws `widget` in (`looks` overrides the saved `ui.home.looks` while editing); null: its own component. */
export function lookFor(widget: HomeWidgetId, ui: Pick<BuildUi, "looks" | "home">, looks: readonly string[] = ui.home.looks ?? []): WidgetLook | null {
  return pickLook(looksFor(widget), looks, widget, ui.looks?.on ?? false);
}
