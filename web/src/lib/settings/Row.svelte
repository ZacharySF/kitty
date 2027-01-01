<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { provideRow } from "./row";

  /** One line of settings: what it is, in grey, and right behind it the words that can be changed. While one of them is, the
   *  line ends with what must be known before (what it costs, who gets the data, what cannot be taken back). */
  let { label = "", children, ...rest }: { label?: string; children?: Snippet } & HTMLAttributes<HTMLDivElement> = $props();
  const uid = $props.id(), id = `${uid}-says`;
  let sentence = $state.raw<(() => string) | null>(null);
  provideRow({ get label() { return label; }, id, say: (next) => (sentence = next) });
</script>

<div {...rest} class="set-row">{#if label}<span class="set-label">{label}</span>{" "}{/if}{@render children?.()}<small {id} aria-live="polite">{sentence?.() ?? ""}</small></div>
