import { mount } from "svelte";
import { DEFAULT_BUILD } from "../lib/buildCore";
import { installDither } from "../lib/dither";
import { mendPress } from "../lib/pointerDrag";
import { applyBuildLook } from "../lib/themes";
import "@fontsource-variable/inter";
import "../styles.css";
import "../lib/themes/engine.css";
import Editor from "./Editor.svelte";

/** The Resumes page alone, for the editor that runs without rika! (editor/, scripts/export_resume_editor.py). */
installDither();
mendPress();
document.documentElement.dataset.surface = "resume-window";
void applyBuildLook(DEFAULT_BUILD.theme, false).then(() => mount(Editor, { target: document.getElementById("app")! }));
