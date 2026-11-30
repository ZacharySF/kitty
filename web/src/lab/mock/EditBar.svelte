<script lang="ts">
  import { ToggleGroup } from "@nunera/bracket";
  import { TONES } from "../../lib/home/tones";

  /** Home's edit bar (the global `.edit-bar`), static; `side` adds Rika's Left / Middle / Right control. */
  let { side = "" }: { side?: "" | "left" | "middle" | "right" } = $props();
</script>

<div class="edit-bar">
  <span class="count">Editing home</span>
  <i class="rule"></i>
  <span class="text-button widgets">Widgets</span>
  {#if side}
    <span class="sides"><span class="label">Rika</span><ToggleGroup size="sm" label="Rika's place" value={side}
      items={[{ id: "left", label: "Left" }, { id: "middle", label: "Middle" }, { id: "right", label: "Right" }]} /></span>
  {/if}
  <span class="swatches">
    {#each [{ id: "", color: "" }, ...TONES] as tone (tone.id)}
      <span class="swatch" class:none={!tone.id} style:--tone={tone.color || null}></span>
    {/each}
  </span>
  <span class="text-button hide">Hide Rika</span>
  <span class="pill primary">Done</span>
</div>

<style>
  .edit-bar {
    position: absolute;
  }
  .widgets,
  .hide {
    padding: 0 8px;
    color: var(--ink);
    font-size: 14px;
  }
  .sides {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin: 0 4px;
  }
  .label {
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 600;
  }
  .swatches {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 4px;
  }
  .swatch {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--ink) 10%, transparent), transparent 55%),
      color-mix(in srgb, var(--tone) 36%, var(--solid-void, var(--canvas)));
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 14%, transparent);
  }
  .swatch.none {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 40%, transparent);
  }
</style>
