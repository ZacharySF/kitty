/**
 * Whether a drag brings a file or an address: what a page may take, and what would open in place of the app where none
 * does. A field takes the addresses let go on it as text.
 *
 * The desktop app's engine calls a file an address and keeps back which: the window reads it and hands it over (`onFiles`).
 */
export function bringsAddress(event: DragEvent): boolean {
  const types = event.dataTransfer?.types ?? [];
  if (types.includes("Files")) return !(event.target as Element).matches('input[type="file"]');
  return types.includes("text/uri-list") && !inField(event);
}
export const inField = (event: DragEvent) => !!(event.target as Element).closest("input, textarea, [contenteditable]");

/**
 * Files the desktop app's window hands over (desktop/src/dropped.rs): those let go on it, with where, and those copied in a
 * file manager and pasted, with no place; and the names of those too large for that. An element marked `data-takes-files`
 * gets what is let go on it or pasted in it (`on`), and nothing else does.
 */
export function onFiles(take: (files: File[], at: { clientX: number; clientY: number } | undefined, large: string[]) => void, on: Element | null = null): () => void {
  const typeOf = (name: string) => {
    const end = /\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? "";
    return end === "pdf" ? "application/pdf" : ["png", "gif", "webp", "avif", "jpeg"].includes(end) ? `image/${end}` : ({ jpg: "image/jpeg", svg: "image/svg+xml" }[end] ?? "");
  };
  const hear = (event: Event) => {
    const { pasted, x, y, files, large } = (event as CustomEvent<{ pasted?: true; x: number; y: number; files: { name: string; data: string }[]; large: string[] }>).detail;
    const under = pasted ? document.activeElement : document.elementFromPoint(x, y);
    if ((under?.closest("[data-takes-files]") ?? null) !== on) return;
    take(files.map(({ name, data }) => new File([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))], name, { type: typeOf(name) })), pasted ? undefined : { clientX: x, clientY: y }, large);
  };
  window.addEventListener("kitty:files", hear);
  return () => window.removeEventListener("kitty:files", hear);
}

/** The words a drag brings: an address, after its name when it has one, or the text. */
export function draggedText(data: DataTransfer): string {
  const address = data.getData("text/uri-list").split(/\r?\n/).find((line) => line && !line.startsWith("#"));
  if (!address) return data.getData("text/plain").trim();
  const name = new DOMParser().parseFromString(data.getData("text/html"), "text/html").body.textContent?.replace(/\s+/g, " ").trim();
  return name && name !== address ? `${name} ${address}` : address;
}
