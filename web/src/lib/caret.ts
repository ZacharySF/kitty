/** Where the caret stands in what is being written in `node`: called, it stands there again. Nothing for anything else. */
export function caretIn(node: Element | null): (() => void) | null {
  const said = document.getSelection();
  if (!(node as HTMLElement | null)?.isContentEditable || !said?.rangeCount) return null;
  const words = said.getRangeAt(0).cloneRange();
  return () => {
    if (node!.contains(words.startContainer)) document.getSelection()?.setBaseAndExtent(words.startContainer, words.startOffset, words.endContainer, words.endOffset);
  };
}
