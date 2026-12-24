<script lang="ts">
  import { api } from "./api";
  import { prefersReducedMotion } from "./appearance";
  // The Brain is the brain module's download (its pack): loaded on demand, never in the base.
  import type BrainStageView from "./brain/BrainStage.svelte";
  import { buildStore, setPreferences } from "./build.svelte";
  import { mountGraph, type GraphHandle } from "./graph";
  import Loader from "./Loader.svelte";
  import { activeModules } from "./modules.svelte";
  import PackMissing from "./PackMissing.svelte";
  import { placeMap } from "./placeMap";
  import { placeSections } from "./places";
  import type { AnyView } from "./workspace";
  import { usePageTabs, useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Everything in the workspace at once: every record and edit as a point in a brain, or, in 2D, the sidebar's places
   * as a map that opens them. Without WebGL there is only the map.
   */
  let { revision, onview }: { revision: number; onview: (view: AnyView) => unknown } = $props();
  const pane = useWorkspaceContext();
  const canBrain = (() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  })();
  const look = $derived(canBrain ? buildStore.build.ui.brain.look : "2d");
  usePageTabs(() => canBrain ? { label: "Brain view", items: [{ id: "brain", label: "Brain" }, { id: "2d", label: "2D" }], current: look, select: (id) => void setPreferences({ ui: { brain: { look: id as "brain" | "2d" } } }) } : null);

  let Stage = $state.raw<typeof BrainStageView | null>(null);
  /** The module is on but its pack's files are missing (removed, or left from an older version). */
  let missing = $state(false);
  $effect(() => {
    if (look === "brain" && !Stage && !missing) import("./brain/BrainStage.svelte").then((loaded) => (Stage = loaded.default), () => (missing = true));
  });

  let counts = $state.raw<ReadonlyMap<string, number>>(new Map());
  let problem = $state("");
  const map = $derived(placeMap(placeSections(activeModules.enabled, activeModules.views), counts));
  let graph: GraphHandle | null = null;
  $effect(() => {
    void revision;
    if (look !== "2d" || !activeModules.enabled.length) return;
    // The map stands without its counts.
    api<{ sections: { view: string; count: number | null }[] }>("/atlas").then(({ sections }) => (counts = new Map(sections.map((item) => [item.view, item.count ?? 0]))), () => {});
  });
  $effect(() => graph?.update(map));
  $effect(() => graph?.setActive(pane.active));
  function draw(node: HTMLDivElement) {
    let gone = false;
    mountGraph(node, {
      ...map, layout: buildStore.build.ui.graph.layout, physics: buildStore.build.ui.graph.physics, reducedMotion: prefersReducedMotion(), active: pane.active,
      onSelect: (item) => { if (item.href) onview(item.href.slice(1) as AnyView); },
    }).then((handle) => { if (gone) handle.destroy(); else graph = handle; }, (cause) => (problem = (cause as Error).message));
    return () => {
      gone = true;
      graph?.destroy();
      graph = null;
    };
  }
</script>

<div class="stage" role="region" data-fills-window data-kitty-panel="graph" tabindex="-1" aria-label={look === "brain" ? "Every record and edit in your workspace, as a brain" : "Your pages, as a map"}>
  {#if look === "2d"}
    {#if problem}<p class="empty-state" role="alert">{problem}</p>{:else}<div class="map" {@attach draw}></div>{/if}
  {:else if missing}
    <PackMissing id="brain" label="Brain" {onview} />
  {:else if Stage}
    <Stage active={pane.active} {revision} />
  {:else}
    <Loader kind="view" label="Drawing the Brain…" />
  {/if}
</div>

<style>
  .stage {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 0 0 var(--r-panel) var(--r-panel);
  }
  .map {
    position: absolute;
    inset: 0;
  }
</style>
