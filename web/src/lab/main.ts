import { mount } from "svelte";
import "@nunera/bracket/styles.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/fredoka";
import "@fontsource-variable/jetbrains-mono";
import "../styles.css";
import "../lib/themes/engine.css";
import "../lib/rika/rika.css";
import "./lab.css";
import Lab from "./Lab.svelte";
import { applyLabTheme, savedTheme } from "./theme";

/* The templates design lab: static mocks in the app's own CSS and themes. No build, no API. */
void applyLabTheme(savedTheme()).then(() => {
  mount(Lab, { target: document.getElementById("lab")! });
});
