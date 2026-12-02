<script lang="ts">
  /** The line glyphs the quick note looks draw (24-unit grid, stroked in currentColor). */
  let { name, size = 20, stroke = 2 }: { name: keyof typeof PATHS; size?: number; stroke?: number } = $props();
  const PATHS = {
    plus: "M12 5v14M5 12h14",
    send: "M12 19V5M6 11l6-6 6 6",
    mic: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21",
    stop: "M7 7h10v10H7z",
    check: "M5 12.5l4.5 4.5L19 7",
    note: "M6 4h12a1 1 0 0 1 1 1v9l-6 6H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM13 20v-5a1 1 0 0 1 1-1h5M9 9h6M9 12.5h3",
    enter: "M19 5v7a3 3 0 0 1-3 3H6M10 11l-4 4 4 4",
    chevron: "M9 6l6 6-6 6",
  } as const;
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill={name === "stop" ? "currentColor" : "none"} stroke="currentColor" stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
