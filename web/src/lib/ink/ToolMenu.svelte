<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "../Icon.svelte";
  import Popover from "../ui/Popover.svelte";

  /** A tool of a drawing bar with choices of its own: pressed again while it is held, it opens them. */
  let { label, key, icon, active, choices, onchoose, children }: { label: string; key?: string; icon: string; active: boolean; choices: string; onchoose: () => void; children: Snippet<[() => void]> } = $props();
  let open = $state(false);
</script>

<Popover bind:open label={choices} placement="top-start" class="pill-menu">
  {#snippet trigger(props)}
    <button class="pill-btn" aria-label={label} aria-keyshortcuts={key} title={key ? `${label} · ${key}` : label} {...props} aria-pressed={active}
      onclick={() => { if (active) (props.onclick as () => void)(); else onchoose(); }}><Icon name={icon} size={17} /></button>
  {/snippet}
  {@render children(() => (open = false))}
</Popover>
