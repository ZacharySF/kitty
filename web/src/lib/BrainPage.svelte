<script lang="ts">
  // The Brain is the brain module's download (its pack): loaded on demand, never in the base.
  import type BrainStageView from "./brain/BrainStage.svelte";
  import Loader from "./Loader.svelte";
  import PackMissing from "./PackMissing.svelte";
  import type { AnyView } from "./workspace";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /** Everything in the workspace at once: every record and edit as a point in a brain. */
  let { revision, onview }: { revision: number; onview: (view: AnyView) => unknown } = $props();
  const pane = useWorkspaceContext();
  let Stage = $state.raw<typeof BrainStageView | null>(null);
  /** The module is on but its pack's files are missing (removed, or left from an older version). */
  let missing = $state(false);
  import("./brain/BrainStage.svelte").then((loaded) => (Stage = loaded.default), () => (missing = true));
</script>

<div class="stage" role="region" data-fills-window data-kitty-panel="graph" tabindex="-1" aria-label="Every record and edit in your workspace, as a brain">
  {#if missing}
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
</style>
