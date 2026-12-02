import type { Component } from "svelte";
import type { View } from "../../workspace";

/**
 * A widget look (the Widget looks module): one way to draw a home widget. Every look of a
 * widget takes the props its shipping component takes and fetches its own data, as that
 * component does. A widget's first look is its default, drawn when the module is off.
 */
export type WidgetLookProps = {
  /** Its heading's id; the widget's region is labelled by it. */
  id: string;
  revision?: number;
  onview?: (view: View) => unknown;
  /** Edit mode: a widget with nothing to show right now still shows its title. */
  placeholder?: boolean;
};
export type WidgetLook = {
  /** Stable, `[a-z][a-z0-9-]{0,19}`: kept in the build as `ui.home.looks` entries `widget:look`. */
  id: string;
  /** Shown in the widget's Style picker: at most four words. */
  label: string;
  load: () => Promise<{ default: Component<WidgetLookProps> }>;
};
