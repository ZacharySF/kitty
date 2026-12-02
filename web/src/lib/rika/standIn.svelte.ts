import { untrack } from "svelte";
import { rika } from "./session.svelte";

/**
 * Rika's conversation on home (the panel, or the chat start) while its tab is the one shown
 * (`active`): it stands in for the drawer and the reply toasts, and Ctrl + J, Ctrl K and
 * anything else that would open the drawer call `focus` (its field) instead. Call it while
 * the component initialises.
 */
export function standInForDrawer(active: () => boolean, focus: () => void) {
  $effect(() => {
    if (active()) return untrack(() => rika.showPanel());
  });
  let seen = rika.focusRequest;
  $effect(() => {
    const request = rika.focusRequest;
    if (!active() || request === seen) return;
    seen = request;
    focus();
  });
}
