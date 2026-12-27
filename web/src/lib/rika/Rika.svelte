<script lang="ts">
  import { onMount, untrack } from "svelte";
  import "./rika.css";
  import { morningBrief } from "../goals/brief.svelte";
  import AgentChat from "./AgentChat.svelte";
  import RikaDock from "./RikaDock.svelte";
  import RikaToasts from "./RikaToasts.svelte";
  import { places } from "./places.svelte";
  import { rika } from "./session.svelte";

  /**
   * Rika in the window (docs/rika-design.md): her dock over or beside any page but her own (`onpage`: she is
   * already the page), her reply toasts where the conversation is not on screen, and the agent chat a link of hers opened. Ctrl + R (Ctrl + J too) brings
   * her up or closes her, from anywhere but a terminal or a modal dialog; Ctrl + R is never a reload. `onnavigate`
   * runs her "open view" actions.
   */
  let { onpage, onnavigate }: { onpage: boolean; onnavigate: (view: string) => void } = $props();

  function keydown(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (!((key === "r" && (event.ctrlKey || event.metaKey)) || (key === "j" && event.ctrlKey)) || event.altKey || event.shiftKey) return;
    if ((event.target as Element | null)?.closest?.("[data-kitty-terminal]")) return;
    event.preventDefault();
    if (event.repeat || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    event.stopPropagation();
    rika.toggle();
  }
  // The capture phase: an editor that uses these keys never sees them.
  $effect(() => {
    window.addEventListener("keydown", keydown, { capture: true });
    return () => window.removeEventListener("keydown", keydown, { capture: true });
  });
  $effect(() => { if (onpage) untrack(() => rika.closeDock()); });
  // Ctrl K "Morning brief" opens the chip's popover, which sits in the conversation.
  let briefOpen = false;
  $effect(() => {
    const opened = morningBrief.open && !briefOpen;
    briefOpen = morningBrief.open;
    if (opened && !rika.panelVisible) untrack(() => { rika.dock = { ...rika.dock, open: true, auto: false }; });
  });
  onMount(() => rika.start((view) => onnavigate(view)));
</script>

{#if !rika.panelVisible}<RikaToasts />{/if}
{#if rika.dock.open && !onpage}<RikaDock onpage={() => onnavigate("rika")} />{/if}
{#if places.chat}<AgentChat place={places.chat} />{/if}
