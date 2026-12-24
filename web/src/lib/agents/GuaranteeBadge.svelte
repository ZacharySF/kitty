<script lang="ts" module>
  import type { Guarantee } from "./agents";

  const SHIELD = "M12 3 20 6v6c0 5-8 9-8 9s-8-4-8-9V6Z";
  /** Each level has its own mark, so it reads without colour (one-accent themes, colour blindness). */
  const MARKS: Record<Guarantee, string> = {
    full: `${SHIELD}m-4 9 3 3 5-6`,
    attribution: `${SHIELD}M12 8v5m0 3h.01`,
    none: `${SHIELD}M4 4l16 16`,
  };
</script>

<script lang="ts">
  import { ICON_STROKE } from "../icons";
  import { GUARANTEE_HINTS, GUARANTEE_LABELS, guaranteeOf } from "./agents";

  /**
   * An agent's mediation guarantee (Full / Attribution only / Not mediated) in the theme's
   * roles: success, warning, error. `detail` replaces the
   * tooltip (a launch's message).
   */
  let { guarantee, detail = "" }: { guarantee: unknown; detail?: string } = $props();
  const level = $derived(guaranteeOf(guarantee));
  const label = $derived(GUARANTEE_LABELS[level]);
</script>

<span class="guarantee" data-guarantee={level} role="img" aria-label={`Guarantee: ${label}`} title={detail || `${label}: ${GUARANTEE_HINTS[level]}`}
  ><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={ICON_STROKE} stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true"><path d={MARKS[level]} /></svg
  ><span aria-hidden="true">{label}</span></span>

<style>
  .guarantee {
    --tone: var(--muted);
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    /* Mixed toward the ink so the label keeps its contrast on light themes too. */
    color: color-mix(in srgb, var(--tone) 72%, var(--ink));
    font: 500 var(--fs-label) / 1.4 var(--font-ui);
    white-space: nowrap;
    cursor: help;
  }
  .guarantee[data-guarantee="full"] {
    --tone: var(--success);
  }
  .guarantee[data-guarantee="attribution"] {
    --tone: var(--warning);
  }
  .guarantee[data-guarantee="none"] {
    --tone: var(--error);
  }
</style>
