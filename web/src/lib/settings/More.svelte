<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import Act from "./Act.svelte";
  import Row from "./Row.svelte";
  import { useFolds } from "./row";

  /** The rarer rows of a page. All of them are under the one word "more" at its end, wherever they are written. */
  let { children }: { children: Snippet } = $props();
  const folds = useFolds();
  let open = $state(false);
  if (folds) $effect.pre(() => untrack(() => folds.add(children)));
</script>

{#if !folds}
  <Row><Act label={open ? "less" : "more"} expanded={open} onact={() => (open = !open)} /></Row>
  {#if open}{@render children()}{/if}
{/if}
