<script lang="ts">
  import { setAppearance } from "./appearance";
  import { buildStore, setPreferences, setTheme } from "./build.svelte";
  import { moduleStore } from "./modulePicker.svelte";
  import SettingSwitch from "./SettingSwitch.svelte";
  import { DEFAULT_THEME, getTheme, type ThemeId } from "./themes/catalog";
  import { desktop } from "./themes/desktopLook.svelte";
  import { shownThemes, themesHere, toggleTheme } from "./themes/installed";
  import { homeOf, placeOf } from "./themes/place";
  import ThemeTiles from "./themes/ThemeTiles.svelte";
  import Select from "./ui/Select.svelte";

  /**
   * Settings → Look: the theme (and which ones are kept), then how big the words are, how much moves and what drifts
   * behind. Every choice is a build preference, applied at once; a refused save reverts it.
   */
  const ui = $derived(buildStore.build.ui);
  const theme = $derived(getTheme(buildStore.build.theme.base).id);
  const installed = $derived(ui.themes.installed);
  let choosing = $state(false);
  /** The sky outside is seen from here: a city or coordinates, or the city of this computer's time zone. */
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let nowhere = $state(false);
  function seeFrom(field: HTMLInputElement) {
    const place = field.value.trim();
    nowhere = !placeOf(place, zone);
    if (!nowhere) void setPreferences({ ui: { themes: { place } } });
  }
  const motion = $derived(ui.appearance.motion === "reduced" ? "off" : ui.animations.on ? "lively" : "calm");
  const problem = $derived(moduleStore.packsError || moduleStore.error);
  async function setMotion(next: string) {
    // Lively moves come in their own download.
    if (next === "lively" && !(await moduleStore.fetch("animations"))) return;
    await setPreferences({ ui: { appearance: { motion: next === "off" ? "reduced" : "full" }, animations: { on: next === "lively" } } });
  }
  async function keep(id: string) {
    if (await moduleStore.fetch("themes")) await setPreferences({ ui: { themes: { installed: toggleTheme(installed, id) } } });
  }
</script>

<section class="set-group" aria-labelledby="look-theme">
  <div class="set-head">
    <h2 id="look-theme">Theme</h2>
    <span class="set-end"><button type="button" class="button" onclick={() => (choosing = !choosing)}>{choosing ? "Done" : "Choose themes"}</button></span>
  </div>
  {#if choosing}
    <p class="set-note">Tick the themes to keep. Ctrl + Y steps through them.</p>
    <ThemeTiles themes={themesHere(desktop.look)} selected={[DEFAULT_THEME, ...installed]} locked={DEFAULT_THEME} kind="checkbox" name="look-kept" label="Themes to keep" onpick={(id) => void keep(id)} />
  {:else}
    <ThemeTiles themes={shownThemes(installed, theme, desktop.look)} selected={[theme]} kind="radio" name="look-theme" label="Theme" onpick={(id) => void setTheme(id as ThemeId)} />
  {/if}
  {#if (theme === "sky" || theme === "speed") && !choosing}
    <div class="set-row">
      <label class="set-label" for="look-place">Seen from</label>
      <span class="set-end"><input id="look-place" autocomplete="off" spellcheck="false" placeholder={homeOf(zone).name} value={ui.themes.place} onchange={(event) => seeFrom(event.currentTarget)} /></span>
    </div>
    {#if nowhere}<p class="set-note bad" role="alert">No such city. Another one near it, or latitude, longitude.</p>{/if}
  {/if}
  {#if problem}<p class="set-note bad" role="alert">{problem}</p>{/if}
</section>
<section class="set-group" aria-label="Details">
  <div class="set-row">
    <span class="set-label">Text size</span>
    <span class="set-end"><Select label="Text size" kind="segments" value={ui.appearance.density} options={[{ value: "compact", label: "Standard" }, { value: "comfortable", label: "Larger" }]}
      onchange={(density) => void setAppearance({ density: density as "compact" | "comfortable" })} /></span>
  </div>
  <div class="set-row">
    <span class="set-label">Motion</span>
    <span class="set-end"><Select label="Motion" kind="segments" value={motion} options={[{ value: "off", label: "Off" }, { value: "calm", label: "Calm" }, { value: "lively", label: "Lively" }]} onchange={(next) => void setMotion(next)} /></span>
  </div>
  <SettingSwitch label="Drifting petals" checked={ui.appearance.background === "petals"} onchange={() => void setAppearance({ background: ui.appearance.background === "petals" ? "nebula" : "petals" })} />
  <SettingSwitch label="Theme ornaments" checked={ui.appearance.motif} onchange={() => void setAppearance({ motif: !ui.appearance.motif })} />
</section>
