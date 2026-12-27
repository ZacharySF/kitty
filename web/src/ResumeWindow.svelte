<script lang="ts">
  import { onMount } from "svelte";
  import EmptyState from "./lib/EmptyState.svelte";
  import { percent } from "./lib/modulePicker";
  import { moduleStore as store } from "./lib/modulePicker.svelte";
  import AlonePage from "./lib/resume/AlonePage.svelte";
  import Resumes from "./lib/resume/Resumes.svelte";

  /** The resumes in a window of their own (docs/resume-module-design.md). */
  onMount(() => void store.load());
  const download = async () => (await store.fetch("typst")) && store.restart();
</script>

<svelte:head><title>Resumes</title></svelte:head>
<AlonePage>
  {#if store.modules?.missing.includes("typst")}
    <!-- rika! offers this in its Settings, which this window does not have. -->
    <div class="missing">
      <EmptyState title="Typst isn't installed">
        <p>It draws the pages.</p>
        {#snippet actions()}<button type="button" class="button primary" disabled={store.busy || store.restarting} onclick={download}>{store.restarting ? "Opening again…" : store.progress ? `${percent(store.progress)}%` : "Download"}</button>{/snippet}
      </EmptyState>
      {#if store.packsError}<p role="alert">{store.packsError}</p>{/if}
    </div>
  {:else}<Resumes alone />{/if}
</AlonePage>

<style>
  .missing {
    align-self: center;
    text-align: center;
  }
  [role="alert"] {
    margin: 0 auto;
  }
</style>
