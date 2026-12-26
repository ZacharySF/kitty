<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  /** A named one-line box. `late` hands its text over on Enter or on leaving, for what makes no sense half typed. */
  let { label, name = label, value, ontext, ondone, waiting = false, late = false, ...rest }: {
    label: string;
    name?: string;
    value: string;
    ontext: (text: string) => void;
    ondone?: () => void;
    waiting?: boolean;
    late?: boolean;
  } & HTMLInputAttributes = $props();

  const plain = (text: string) => text.replace(/\s+/g, " ").trim();
  let typed = $state<string | null>(null);
  const text = $derived(typed !== null && (waiting || late || plain(typed) === plain(value)) ? typed : value);

  function key(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.stopPropagation();
    if (event.key === "Escape" && late) typed = null;
    event.currentTarget.blur();
    ondone?.();
  }
  function leave() {
    if (!late || typed === null) return;
    const next = typed;
    typed = null;
    if (plain(next) !== plain(value)) ontext(next);
  }
</script>

<label class="field"><span>{label}</span><input value={text} aria-label={name} spellcheck="false" autocomplete="off" onkeydown={key} onblur={leave} {...rest}
  oninput={(event) => { typed = event.currentTarget.value; if (!late) ontext(typed); }} /></label>

<style>
  .field {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
  }
  span {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  span:empty {
    display: none;
  }
  /* A soft well, as soft as the card it is in. */
  :global(:root body) .field input {
    width: 100%;
    min-width: 0;
    height: 34px;
    border-color: transparent;
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    font-size: inherit;
  }
</style>
