<script lang="ts">
  import { useRow } from "./row";

  /** Something to do, as a word. With a `note` the first press marks it and says that; the second, or Enter, does it. */
  let { label, name, note = "", title, href, expanded, disabled = false, onact }: {
    label: string;
    /** What it does, where the word alone would not say it ("Remove GitHub token"). */
    name?: string;
    note?: string;
    title?: string;
    /** A page outside the app. */
    href?: string;
    /** It shows and hides something. */
    expanded?: boolean;
    disabled?: boolean;
    onact?: () => unknown;
  } = $props();
  const row = useRow();
  let asked = $state(false);
  function ask(next: boolean) {
    if (asked === next) return;
    asked = next;
    row?.say(next ? () => note : null);
  }
  function press(event: MouseEvent) {
    if (note && !asked) return ask(true);
    // Something grave is not done by a double click.
    if (note && event.detail > 1) return;
    ask(false);
    onact?.();
  }
  function key(event: KeyboardEvent) {
    if (!asked || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    ask(false);
  }
</script>

{#if href}<a class="word" {href} {title} target="_blank" rel="noopener noreferrer" aria-label={name} data-word data-own-caret>{label}</a>
{:else}<button type="button" class="word" class:marked={asked} {title} {disabled} aria-label={name} aria-expanded={expanded} aria-describedby={asked && row ? row.id : undefined} data-word data-own-caret
  onclick={press} onkeydown={key} onblur={() => ask(false)}>{label}</button>{/if}
