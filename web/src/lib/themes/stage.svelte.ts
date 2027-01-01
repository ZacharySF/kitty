import { prefersReducedMotion } from "svelte/motion";
import { createSubscriber } from "svelte/reactivity";
import { buildStore } from "../build.svelte";
import { FULLSCREEN_ATTRIBUTE, PANEL_FULLSCREEN_EVENT } from "../panelFullscreen";
import { PLAIN, type AnyView } from "../workspace";
import { changing } from "./change.svelte";

/** What a theme's art goes by: the page that is open, and whether anything may move. */
class ThemeStage {
  /** The open page (ThemeLayer.svelte keeps it). */
  view = $state<AnyView>("today");
  /** Home is black while a focus runs, and lies over the art (home/Focus.svelte). */
  covered = $state(false);
  /** How many figures of the theme stand on what is seen now. */
  #figures = $state(0);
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
  /** The open page is empty and the theme's figure stands there: the art behind it goes out, so nothing is seen twice. */
  get empty(): boolean {
    return !this.home && this.#figures > 0;
  }
  /** For `{@attach}` on such a figure: it counts while it is on the screen, not in a tab that is hidden. */
  figure = (picture: Element) => {
    let seen = false;
    const count = (now: boolean) => {
      if (now !== seen) this.#figures += now ? 1 : -1;
      seen = now;
    };
    const watch = new IntersectionObserver((all) => count(all.at(-1)!.isIntersecting));
    watch.observe(picture);
    return () => {
      watch.disconnect();
      count(false);
    };
  };
  /** Nobody sees the art: the window is hidden, the page stands on plain ground, one thing fills the screen (a page, a study timer in Cram), or a focus runs on Home. */
  get unseen(): boolean {
    this.#changes();
    const { documentElement: root, fullscreenElement: full, hidden } = document;
    return this.covered || hidden || PLAIN.includes(this.view) || root.hasAttribute(FULLSCREEN_ATTRIBUTE) || (!!full && full !== root);
  }
  /** Less motion, by Settings or by the system. */
  get reduced(): boolean {
    return buildStore.build.ui.appearance.motion === "reduced" || prefersReducedMotion.current;
  }
  /** Nothing of the art moves: it stands as it was last drawn. */
  get still(): boolean {
    return this.unseen || this.reduced;
  }
  /** Nothing moves now: it is still, or the look before it is on its way out, and two pictures of the window are enough to draw. */
  get waits(): boolean {
    return this.still || changing();
  }
}

export const stage = new ThemeStage();
