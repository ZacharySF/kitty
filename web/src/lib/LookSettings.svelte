<script lang="ts">
  import { setAppearance } from "./appearance";
  import { buildStore, setPreferences, setTheme } from "./build.svelte";
  import { moduleStore } from "./modulePicker.svelte";
  import More from "./settings/More.svelte";
  import Row from "./settings/Row.svelte";
  import Word from "./settings/Word.svelte";
  import { choices, ON_OFF, onOff } from "./settings/words";
  import { DEFAULT_THEME, getTheme, type ThemeId } from "./themes/catalog";
  import { desktop } from "./themes/desktopLook.svelte";
  import { themesHere, toggleTheme } from "./themes/installed";
  import { PLACE, homeOf, placeOf } from "./themes/place";

  /**
   * Settings → Look: the theme, how large the letters are, how much moves and what drifts behind; under "more" the themes
   * Ctrl Y goes through. Every choice is a build preference, applied at once; a refused save reverts it.
   */
  const LETTERS = choices([{ value: "compact", label: "standard", also: "normal small" }, { value: "comfortable", label: "larger", also: "big bigger" }]);
  const MOTION = choices([{ value: "off", label: "off", also: "none no" }, { value: "calm", label: "calm", also: "on" }, { value: "lively", label: "lively" }]);
  const ui = $derived(buildStore.build.ui);
  const theme = $derived(getTheme(buildStore.build.theme.base).id);
  const installed = $derived(ui.themes.installed);
  const themes = $derived(themesHere(desktop.look));
  const names = $derived(choices(themes.map(({ id, label }) => ({ value: id, label }))));
  /** The sky outside is seen from here: a city or coordinates, or the city of this computer's time zone. */
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const motion = $derived(ui.appearance.motion === "reduced" ? "off" : ui.animations.on ? "lively" : "calm");
  const problem = $derived(moduleStore.packsError || moduleStore.error);
  async function wear(id: ThemeId) {
    if (id !== DEFAULT_THEME && !installed.includes(id) && !(await keep(id))) return false;
    return setTheme(id);
  }
  async function setMotion(next: string) {
    // Lively moves come in their own download.
    if (next === "lively" && !(await moduleStore.fetch("animations"))) return false;
    return setPreferences({ ui: { appearance: { motion: next === "off" ? "reduced" : "full" }, animations: { on: next === "lively" } } });
  }
  const keep = async (id: string) => (await moduleStore.fetch("themes")) && setPreferences({ ui: { themes: { installed: toggleTheme(installed, id) } } });
</script>

<section class="set-group" aria-label="Look">
  <Row label="Theme"><Word value={theme} kind={names} onchange={wear} /></Row>
  {#if theme === "sky" || theme === "speed"}
    <Row label="Seen from"><Word value={placeOf(ui.themes.place, zone)?.name ?? ui.themes.place} kind={PLACE} onchange={(place) => setPreferences({ ui: { themes: { place: place === homeOf(zone).name ? "" : place } } })} /></Row>
  {/if}
  {#if problem}<p class="set-note bad" role="alert">{problem}</p>{/if}
  <Row label="Letters"><Word value={ui.appearance.density} kind={LETTERS} onchange={(density) => setAppearance({ density })} /></Row>
  <Row label="Motion"><Word value={motion} kind={MOTION} onchange={setMotion} /></Row>
  <Row label="Drifting petals"><Word value={onOff(ui.appearance.background === "petals")} kind={ON_OFF} onchange={(next) => setAppearance({ background: next === "on" ? "petals" : "nebula" })} /></Row>
  <Row label="Theme ornaments"><Word value={onOff(ui.appearance.motif)} kind={ON_OFF} onchange={(next) => setAppearance({ motif: next === "on" })} /></Row>
</section>
<More>
  <section class="set-group" aria-labelledby="look-kept">
    <h2 id="look-kept">Themes Ctrl Y goes through</h2>
    {#each themes.filter(({ id }) => id !== DEFAULT_THEME) as { id, label } (id)}
      <Row {label}><Word value={onOff(installed.includes(id))} kind={ON_OFF} onchange={() => keep(id)} /></Row>
    {/each}
  </section>
</More>
