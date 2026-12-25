// Browser fixture for tests/resumes.browser.test.mjs: the Resumes page alone, against a real kitty-web.
import { mount } from "svelte";
import "/src/styles.css";
import "/src/lib/themes/engine.css";
import { installDither } from "/src/lib/dither.ts";
import { keepLive } from "/src/lib/live.ts";
import ResumesHarness from "./ResumesHarness.svelte";

installDither();
keepLive();
mount(ResumesHarness, { target: document.getElementById("host") });
