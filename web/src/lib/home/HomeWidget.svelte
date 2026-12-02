<script lang="ts" module>
  import type { Component } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import type { WidgetLook, WidgetLookProps } from "./looks/types";

  /** Looks loaded so far (every widget's, shared), and those that failed to load (their widget draws its own component). */
  const loaded = new SvelteMap<WidgetLook, Component<WidgetLookProps>>();
  const failed = new SvelteSet<WidgetLook>();
</script>

<script lang="ts">
  import { buildStore } from "../build.svelte";
  import HomeAgents from "../HomeAgents.svelte";
  import HomeCards from "../HomeCards.svelte";
  import HomeClock from "../HomeClock.svelte";
  import HomeFocus from "../HomeFocus.svelte";
  import HomeGoals from "../HomeGoals.svelte";
  import HomePipeline from "../HomePipeline.svelte";
  import HomeQuickNote from "../HomeQuickNote.svelte";
  import HomeSession from "../HomeSession.svelte";
  import HomeUpNext from "../HomeUpNext.svelte";
  import HomeWeek from "../HomeWeek.svelte";
  import TodayAgenda from "../TodayAgenda.svelte";
  import type { View } from "../workspace";
  import { HOME_WIDGETS, type HomeWidgetId } from "./layout";
  import { lookFor } from "./looks/registry";
  import "./looks/tiles/tiles.css";

  /**
   * One home widget by its id: on home's board, or placed on another page (pageEdit/PageWidgets.svelte).
   * It draws the look the build picks (home/looks/registry.ts), loaded on first use; until then
   * only its title, hidden, holds its place. A widget without looks draws its own component.
   */
  let { widget, idPrefix, revision, onview, placeholder = false, looks }: {
    widget: HomeWidgetId;
    /** Its heading's id is `<idPrefix>-<widget>`. */
    idPrefix: string;
    revision: number;
    onview: (view: View) => unknown;
    /** Edit mode: a widget with nothing to show right now still shows its title. */
    placeholder?: boolean;
    /** Home's edit mode: the looks being picked, before Done saves them as `ui.home.looks`. */
    looks?: readonly string[];
  } = $props();
  const id = $derived(`${idPrefix}-${widget}`);
  const look = $derived(lookFor(widget, buildStore.build.ui, looks));
  const Look = $derived(look ? loaded.get(look) : undefined);
  const title = $derived(HOME_WIDGETS.find((item) => item.id === widget)?.title ?? widget);
  $effect(() => {
    const wanted = look;
    if (!wanted || loaded.has(wanted) || failed.has(wanted)) return;
    wanted.load().then((module) => loaded.set(wanted, module.default), () => failed.add(wanted));
  });
</script>

{#if Look}<Look {id} {revision} {onview} {placeholder} />
{:else if look && !failed.has(look)}<section class="home-widget look-loading" aria-labelledby={id} aria-busy="true"><h3 {id} class="sr-only">{title}</h3></section>
{:else if widget === "agenda"}<TodayAgenda {id} {revision} {onview} />
{:else if widget === "note"}<HomeQuickNote {id} {onview} />
{:else if widget === "next"}<HomeUpNext {id} {revision} {onview} />
{:else if widget === "focus"}<HomeFocus {id} {onview} />
{:else if widget === "goals"}<HomeGoals {id} {revision} {onview} />
{:else if widget === "week"}<HomeWeek {id} {revision} {onview} />
{:else if widget === "cards"}<HomeCards {id} {revision} {onview} />
{:else if widget === "pipeline"}<HomePipeline {id} {revision} {onview} />
{:else if widget === "clock"}<HomeClock {id} />
{:else if widget === "session"}<HomeSession {id} {placeholder} />
{:else}<HomeAgents {id} {onview} {placeholder} />{/if}

<style>
  /* Positioned, so its hidden title stays inside the board's scroller instead of stretching the page. */
  .look-loading {
    position: relative;
    min-height: 96px;
  }
</style>
