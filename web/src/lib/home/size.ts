/** The largest of `steps` (px) at which every line of `text` fits into `room` px in the face `family`, else the smallest. */
export function sizeFor(text: string, family: string, steps: readonly number[], room: number): number {
  if (!family || room <= 0) return steps[0];
  pen.font = `400 100px ${family}`;
  const longest = Math.max(...text.split("\n").map((line) => pen.measureText(line).width)) / 100;
  return steps.find((step) => longest * step <= room) ?? steps.at(-1)!;
}
const pen = document.createElement("canvas").getContext("2d")!;
