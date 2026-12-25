/** A panel's first field, for `focusTrail`. */
export const FIRST_FIELD = "input:not([type=checkbox], [type=radio], [type=file], [type=hidden]), textarea, [data-autofocus]";

/**
 * A panel takes the keyboard when it opens and gives it back to what had it when it closes. `first` is what takes it:
 * a selector inside the panel, or the panel itself (which needs `tabindex="-1"`); with `null` the opener keeps it.
 */
export function focusTrail(node: HTMLElement, first?: string | null) {
  const previous = document.activeElement as HTMLElement | null;
  if (first !== null) ((first && node.querySelector<HTMLElement>(first)) || node).focus({ preventScroll: true });
  return {
    destroy() {
      // Closing takes a moment, in which something else may have taken the keyboard; that keeps it. What had it in a
      // panel that is off the page by now has lost it: then nothing has.
      const now = document.activeElement;
      if ((!now || now === document.body || node.contains(now)) && previous?.isConnected) previous.focus({ preventScroll: true });
    },
  };
}
