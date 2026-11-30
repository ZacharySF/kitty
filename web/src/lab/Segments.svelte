<script lang="ts">
  import { ToggleGroup } from "@nunera/bracket";

  /** Bracket's ToggleGroup that keeps one segment pressed (it clears on a second click otherwise). */
  let { items, value = $bindable(""), label, size = "sm" }: {
    items: { id: string; label: string }[];
    value?: string;
    label: string;
    size?: "sm" | "md";
  } = $props();
</script>

<ToggleGroup {items} {label} {size} bind:value={() => value, (next) => { if (typeof next === "string" && next) value = next; }} />
