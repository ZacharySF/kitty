<script lang="ts">
  import { ICONS, ICON_STROKE } from "./icons";

  let { name, size = 18 }: { name: string; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={ICON_STROKE}
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={ICONS[name] ?? ICONS.atlas} /></svg>
