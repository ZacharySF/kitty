<script lang="ts">
  import Select from "../ui/Select.svelte";
  import { DURATIONS, OPERATIONS, type MathSettings, type Operation } from "./settings";

  /** How a sprint runs; changes apply from the next one and are remembered. */
  let { settings, onchange }: { settings: MathSettings; onchange: (next: MathSettings) => void } = $props();
  const FORMATS = [{ value: "zetamac", label: "Typed" }, { value: "mc", label: "Multiple choice" }];
  const LENGTHS = DURATIONS.map((seconds) => ({ value: String(seconds), label: seconds < 60 ? `${seconds} s` : `${seconds / 60} min` }));

  function toggle(op: Operation) {
    const ops = settings.ops.includes(op) ? settings.ops.filter((item) => item !== op) : OPERATIONS.map((item) => item.op).filter((item) => item === op || settings.ops.includes(item));
    if (ops.length) onchange({ ...settings, ops });
  }
</script>

<div class="row"><span>Sprint answers</span><Select label="Sprint answers" options={FORMATS} value={settings.mode} onchange={(mode) => onchange({ ...settings, mode: mode === "mc" ? "mc" : "zetamac" })} /></div>
<div class="row"><span>Sprint length</span><Select kind="list" label="Sprint length" options={LENGTHS} value={String(settings.duration_s)} onchange={(value) => onchange({ ...settings, duration_s: Number(value) })} /></div>
<fieldset>
  <legend>Operations</legend>
  {#each OPERATIONS as item (item.op)}<label><input type="checkbox" checked={settings.ops.includes(item.op)} onchange={() => toggle(item.op)} />{item.label}<small>{item.range}</small></label>{/each}
</fieldset>
<label><input type="checkbox" checked={settings.focus} onchange={(event) => onchange({ ...settings, focus: event.currentTarget.checked })} />Start the focus timer too</label>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .row,
  label,
  legend {
    font-size: var(--fs-control);
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: 6px;
    padding: 0;
  }
  label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 38px;
    border-top: 1px solid var(--hairline);
  }
  small {
    margin-left: auto;
    color: var(--muted);
    font-size: var(--fs-label);
  }
</style>
