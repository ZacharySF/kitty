// Browser fixture for tests/themes.browser.test.mjs. Loads the app's global styles and
// theme engine, then mounts the app's sidebar and page header round a page of shared controls.
import { mount } from "svelte";
import "/src/styles.css";
import "/src/lib/themes/engine.css";
import { installDither } from "/src/lib/dither.ts";
import { buildStore, setTheme } from "/src/lib/build.svelte.ts";
import { installBuild } from "./buildStub.js";
import ThemeHarness from "./ThemeHarness.svelte";

installDither();
await installBuild();
// `?page=calendar|notes|rika`: the open page, forwarded to ThemeLayer (stage.svelte.ts); "today" (Home) without it.
const page = new URLSearchParams(location.search).get("page") ?? "today";
mount(ThemeHarness, { target: document.getElementById("app"), props: { page } });
window.themeHarness = { setTheme, error: () => buildStore.error };
