// Browser fixture for tests/themes.browser.test.mjs. Loads the app's global styles and
// theme engine, then mounts the app's sidebar and page header round a page of shared controls.
import { mount } from "svelte";
import "@nunera/bracket/styles.css";
import "/src/styles.css";
import "/src/lib/themes/engine.css";
import { installDither } from "/src/lib/dither.ts";
import { setTheme } from "/src/lib/build.svelte.ts";
import { installBuild } from "./buildStub.js";
import ThemeHarness from "./ThemeHarness.svelte";

installDither();
await installBuild();
mount(ThemeHarness, { target: document.getElementById("app") });
window.themeHarness = { setTheme };
