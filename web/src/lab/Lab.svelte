<script lang="ts">
  import { onMount, tick } from "svelte";
  import ThemeLayer from "../lib/themes/ThemeLayer.svelte";
  import { THEMES } from "../lib/themes/catalog";
  import Select from "../lib/ui/Select.svelte";
  import CardsSection from "./sections/CardsSection.svelte";
  import ChatSection from "./sections/ChatSection.svelte";
  import LibrarySection from "./sections/LibrarySection.svelte";
  import OnboardingSection from "./sections/OnboardingSection.svelte";
  import PlacementSection from "./sections/PlacementSection.svelte";
  import { SECTIONS } from "./spec";
  import { applyLabTheme, savedTheme } from "./theme";

  let theme = $state(savedTheme());
  const themes = THEMES.map((item) => ({ value: item.id, label: item.label, hint: item.scheme === "light" ? "Light" : "" }));

  /** `#<section>` opens a section, `#<section>:<qid>` its card; on load and on every hash change. */
  async function route() {
    const target = decodeURIComponent(window.location.hash.slice(1));
    if (!target) return;
    await tick();
    requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: "start" }));
  }

  onMount(() => {
    void route();
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  });
</script>

<ThemeLayer />
<div class="lab">
  <header class="lab-head">
    <div class="lab-title">
      <h1>Templates lab</h1>
      <label class="theme">
        <span class="eyebrow">Theme</span>
        <Select label="Theme" kind="search" options={themes} bind:value={theme} onchange={(id) => void applyLabTheme(id)} />
      </label>
    </div>
    <nav aria-label="Lab sections">
      {#each SECTIONS as section, index (section.id)}
        <a href={`#${section.id}`}><span class="n">{index + 1}</span>{section.title}</a>
      {/each}
    </nav>
  </header>

  <main>
    {#each SECTIONS as section, index (section.id)}
      <section class="lab-section" id={section.id} aria-labelledby={`${section.id}-heading`}>
        <h2 id={`${section.id}-heading`}><span class="n">{index + 1}.</span> {section.title}</h2>
        {#if section.id === "chat"}<ChatSection />
        {:else if section.id === "onboarding"}<OnboardingSection />
        {:else if section.id === "cards"}<CardsSection />
        {:else if section.id === "placement"}<PlacementSection />
        {:else}<LibrarySection />{/if}
      </section>
    {/each}
  </main>
</div>
