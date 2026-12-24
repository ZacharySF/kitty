// Browser fixture for tests/rika.browser.test.mjs. Mounts the real Rika UI: her dock and toasts over a page, or with
// `?page` her own page; `?modules=a,b` sets the active modules (voice input needs `voice`). The test serves /api/* and
// the stream with a scripted stand-in. The look comes from a stand-in build, as in every harness.
import { mount } from "svelte";
import "@nunera/bracket/styles.css";
import "/src/styles.css";
import "/src/lib/themes/engine.css";
import { loadBuild } from "/src/lib/build.svelte.ts";
import { setActiveModules } from "/src/lib/modules.svelte.ts";
import { createBuildStub } from "./buildStub.js";
import { rika } from "/src/lib/rika/session.svelte.ts";
import { setFocus, setFocusView } from "/src/lib/rika/focus.svelte.ts";
import RikaHarness from "./RikaHarness.svelte";

const build = createBuildStub();
const served = window.fetch.bind(window);
window.fetch = (url, init = {}) => build.fetch(url, init) ?? served(url, init);
await loadBuild();
const query = new URLSearchParams(location.search);
setActiveModules((query.get("modules") ?? "").split(",").filter(Boolean));
const navigations = [];
mount(RikaHarness, { target: document.getElementById("app"), props: { page: query.has("page"), opened: (view) => navigations.push(view) } });
// `focus(view, item)` stands in for App and the open view (rika/focus.svelte.ts).
window.rikaHarness = { navigations, connected: () => rika.connected, focus: (view, item) => { setFocusView(view); setFocus(item); } };
