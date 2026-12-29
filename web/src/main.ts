import { mount } from "svelte";
import App from "./App.svelte";
import QuickNoteWindow from "./QuickNoteWindow.svelte";
import BuildStatus from "./lib/BuildStatus.svelte";
import { loadBuild, lookApplied, toggleSafe } from "./lib/build.svelte";
import { isSafeShortcut } from "./lib/buildCore";
import { installDither } from "./lib/dither";
import { keepLive } from "./lib/live";
import { mendPress } from "./lib/pointerDrag";
import { takePen } from "./lib/ink/nativePen";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
// KaTeX's fonts are bundled here, so math (cards, Math, MathLive) never fetches a font.
import "katex/dist/katex.min.css";
import "./styles.css";
import "./lib/themes/engine.css";

// Safe mode (Q9) answers before anything else, even inside the terminal or an editor.
window.addEventListener("keydown", (event) => {
  if (!isSafeShortcut(event)) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) toggleSafe();
}, true);

async function start() {
  installDither();
  mendPress();
  takePen();
  // The build carries the theme, appearance and interface preferences: load it before the first paint.
  await loadBuild();
  // The theme's motif module (a small lazy chunk) is in before the first paint too.
  await lookApplied();
  // Every window stays on the live channel for build pushes.
  keepLive();
  // `#quick-note[/<id>]` is a standalone floating note, `#resume-window` the resumes alone and `#wall` the page on the other screen: not workspace views.
  const alone = /^#(quick-note|resume-window|wall)(\/|$)/.exec(window.location.hash)?.[1];
  if (alone) document.documentElement.dataset.surface = alone;
  const Surface = alone === "resume-window" ? (await import("./ResumeWindow.svelte")).default : alone === "wall" ? (await import("./WallWindow.svelte")).default : alone ? QuickNoteWindow : App;
  mount(Surface, { target: document.getElementById("app")! });
  // Outside #app, so the build's custom CSS (scoped to #app) can never hide it.
  const status = document.createElement("div");
  status.id = "kitty-build-status";
  document.body.append(status);
  mount(BuildStatus, { target: status });
}
void start();
