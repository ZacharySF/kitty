<script lang="ts">
  /** One on/off setting: its label, a few words about it and the switch; pressing anywhere on the row turns it. */
  let { label, note = "", name = label, checked, disabled = false, onchange }: {
    label: string;
    note?: string;
    /** What the switch is called where the label alone would not say it ("Auto-send Thanks"). */
    name?: string;
    checked: boolean;
    disabled?: boolean;
    onchange: () => void;
  } = $props();
  const uid = $props.id();
</script>

<label class="set-row">
  <span class="set-label">{label}</span>
  {#if note}<span class="set-desc" id={`${uid}-note`}>{note}</span>{/if}
  <span class="set-end"><button type="button" class="set-switch" role="switch" aria-checked={checked} aria-label={name}
    aria-describedby={note ? `${uid}-note` : undefined} {disabled} onclick={onchange}><i></i></button></span>
</label>
