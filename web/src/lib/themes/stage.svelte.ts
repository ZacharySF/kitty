import { prefersReducedMotion } from "svelte/motion";
import { createSubscriber } from "svelte/reactivity";
import { buildStore } from "../build.svelte";
import { FULLSCREEN_ATTRIBUTE, PANEL_FULLSCREEN_EVENT } from "../panelFullscreen";
import type { AnyView } from "../workspace";

/** What a theme's art goes by: the page that is open, and whether anything may move. */
class ThemeStage {
  /** The open page (ThemeLayer.svelte keeps it). */
  view = $state<AnyView>("today");
  #changes = createSubscriber((update) => {
    document.addEventListener("visibilitychange", update);
    document.addEventListener("fullscreenchange", update);
    window.addEventListener(PANEL_FULLSCREEN_EVENT, update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      document.removeEventListener("fullscreenchange", update);
      window.removeEventListener(PANEL_FULLSCREEN_EVENT, update);
    };
  });

  get home(): boolean {
    return this.view === "today";
  }
  /** Nobody sees the art: the window is hidden, or one thing fills the screen (a page, a study timer in Cram). */
  get unseen(): boolean {
    this.#changes();
    const { documentElement: root, fullscreenElement: full, hidden } = document;
    return hidden || root.hasAttribute(FULLSCREEN_ATTRIBUTE) || (!!full && full !== root);
  }
  /** Less motion, by Settings or by the system. */
  get reduced(): boolean {
    return buildStore.build.ui.appearance.motion === "reduced" || prefersReducedMotion.current;
  }
  /** Nothing of the art moves: it stands as it was last drawn. */
  get still(): boolean {
    return this.unseen || this.reduced;
  }
}

export const stage = new ThemeStage();
