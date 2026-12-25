/**
 * A panel takes the keyboard when it opens and gives it back to what had it when it closes. `first` is what takes it:
 * a selector inside the panel, or the panel itself (which needs `tabindex="-1"`).
 */
export function focusTrail(node: HTMLElement, first?: string) {
  const previous = document.activeElement as HTMLElement | null;
  ((first && node.querySelector<HTMLElement>(first)) || node).focus({ preventScroll: true });
  return {
    destroy() {
      // The panel may be off the page by now, and what had the keyboard in it with it: then nothing has.
      const at = document.activeElement;
      if ((!at || at === document.body || node.contains(at)) && previous?.isConnected) previous.focus({ preventScroll: true });
    },
  };
}
