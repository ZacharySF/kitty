<script lang="ts">
  import { onMount } from "svelte";
  import type { Room } from "../ink/marks";
  import { sought } from "../ink/sought.svelte";
  import ExamCorrected from "./ExamCorrected.svelte";
  import ExamFilm from "./ExamFilm.svelte";
  import ExamProblem from "./ExamProblem.svelte";
  import ExamSheet from "./ExamSheet.svelte";
  import { nightOf, type Night } from "./pages";
  import { WHAT, type NightView } from "./view";

  /** The black page his pages for an exam stand on, over the calendar, until Escape or Back. */
  let { view, onleave }: { view: NightView; onleave: () => void } = $props();
  let root = $state<HTMLElement>(), w = $state(0), h = $state(0), theme = $state.raw({ ink: "", paper: "" });
  let night = $state.raw<Night | null>(null), failed = $state(false);
  $effect(() => {
    const { scope } = view;
    let gone = false;
    failed = false;
    nightOf(scope).then((found) => { if (!gone) night = found; }, () => { if (!gone) failed = true; });
    return () => { gone = true; night = null; };
  });
  onMount(() => {
    const look = () => { const style = getComputedStyle(document.documentElement); theme = { ink: style.getPropertyValue("--ink").trim(), paper: style.getPropertyValue("--solid-void").trim() }; };
    look();
    root!.focus({ preventScroll: true });
    window.addEventListener("kitty:theme", look);
    return () => window.removeEventListener("kitty:theme", look);
  });
  const go = (page: number, room: Room) => sought.goTo(page, room);
  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onleave();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (only Escape, which leads back) -->
<section class="night" data-kitty-escape tabindex="-1" aria-label={`${view.scope.course}: ${WHAT[view.what]}`} bind:this={root} bind:clientWidth={w} bind:clientHeight={h} onkeydown={key}>
  {#if failed}<p role="alert">Your pages could not be loaded.</p>
  {:else if night && w && theme.paper}
    {#if view.what === "sheet"}<ExamSheet scope={view.scope} pages={night.pages} {w} {h} paper={theme.paper} {go} />
    {:else if view.what === "replay"}<ExamFilm pages={night.pages} {w} {h} {...theme} />
    {:else if view.what === "corrected"}<ExamCorrected pages={night.pages} {w} {h} paper={theme.paper} {go} />
    {:else}<ExamProblem scope={view.scope} pages={night.pages} {w} {h} paper={theme.paper} />{/if}
  {/if}
</section>

<style>
  .night { position: absolute; inset: 0; z-index: 20; overflow: hidden; background: var(--solid-void); color: var(--ink); animation: come 200ms ease-out; }
  .night:focus { outline: none; }
  @keyframes come { from { opacity: 0; } }
  p { position: absolute; top: 50%; left: 50%; margin: 0; translate: -50% -50%; color: var(--subtle); }
  @media (prefers-reduced-motion: reduce) { .night { animation: none; } }
  :global(:root[data-motion="reduced"]) .night { animation: none; }
</style>
