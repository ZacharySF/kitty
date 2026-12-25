<!-- Browser fixture for tests/brain.browser.test.mjs: a page holding the Brain's stage, or the real Brain page. -->
<script lang="ts">
  import BrainPage from "../src/lib/BrainPage.svelte";
  import BrainStage from "../src/lib/brain/BrainStage.svelte";
  import PageHarness from "./PageHarness.svelte";

  let { kind }: { kind: "stage" | "page" } = $props();
  let stage: BrainStage | undefined = $state();

  export function screenPoint(id: string) {
    return stage?.screenPoint(id) ?? null;
  }
  export function worldPoint(id: string) {
    return stage?.worldPoint(id) ?? null;
  }
  export function pointColour(id: string) {
    return stage?.pointColour(id) ?? null;
  }
</script>

<PageHarness view="brain" title="Brain">
  {#if kind === "stage"}<BrainStage bind:this={stage} active={true} revision={0} />
  {:else}<BrainPage revision={0} onview={() => {}} />{/if}
</PageHarness>
