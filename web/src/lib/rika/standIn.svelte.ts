import { untrack } from "svelte";
import { rika } from "./session.svelte";

/**
 * A place that shows Rika, while its tab is the one on screen (`active`): Ctrl + R, Ctrl K and anything else that
 * brings her up call `focus` (its field) instead of opening her dock. While `conversation` it shows what she says, so
 * her replies raise no toasts there. With `tells` it says by itself what waits for a yes, so nothing opens her dock for that.
 * Call it while the component initialises.
 */
export function standsForRika({ active, focus, conversation = () => false, tells = false }: { active: () => boolean; focus: () => void; conversation?: () => boolean; tells?: boolean }): void {
  $effect(() => {
    if (!active()) return;
    const talks = conversation();
    return untrack(() => {
      const release = [rika.showField(), ...(talks ? [rika.showConversation()] : []), ...(tells ? [rika.showWaiting()] : [])];
      return () => { for (const stop of release) stop(); };
    });
  });
  let seen = rika.focusRequest;
  $effect(() => {
    const request = rika.focusRequest;
    if (!active() || request === seen) return;
    seen = request;
    focus();
  });
}
