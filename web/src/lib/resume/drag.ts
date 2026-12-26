/** Drags a `data-row` by its grip; `onmove(from, to)` gets positions among the rows of its list. Escape lets go. */
export function dragging(event: PointerEvent, onmove: (from: number, to: number) => void): void {
  event.preventDefault();
  const row = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-row]")!;
  const list = row.parentElement!;
  const rows = [...list.children].filter((child): child is HTMLElement => (child as HTMLElement).dataset.row !== undefined);
  const from = rows.indexOf(row);
  const mark = document.createElement("div");
  mark.style.cssText = "position:absolute;inset-inline:0;z-index:3;height:2px;background:var(--accent);pointer-events:none";
  let to = from;
  row.style.opacity = "0.45";
  const over = (move: PointerEvent) => {
    const before = rows.findIndex((one) => move.clientY < one.getBoundingClientRect().top + one.offsetHeight / 2);
    to = before < 0 ? rows.length : before;
    const edge = to < rows.length ? rows[to].getBoundingClientRect().top : rows[rows.length - 1].getBoundingClientRect().bottom;
    mark.style.top = `${edge - list.getBoundingClientRect().top - 1}px`;
    if (!mark.isConnected) list.append(mark);
  };
  const stop = (end: PointerEvent | null) => {
    removeEventListener("pointermove", over);
    removeEventListener("pointerup", stop);
    removeEventListener("keydown", cancel, true);
    mark.remove();
    row.style.opacity = "";
    const landed = to > from ? to - 1 : to;
    if (end && landed !== from) onmove(from, landed);
  };
  const cancel = (key: KeyboardEvent) => {
    if (key.key !== "Escape") return;
    key.stopPropagation();
    stop(null);
  };
  addEventListener("pointermove", over);
  addEventListener("pointerup", stop);
  addEventListener("keydown", cancel, true);
}
