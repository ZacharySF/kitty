/** What the quick note looks show and how they take input; no Svelte, so it is unit tested. */

export type Day = { date: Date; label: string; count: number };

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** How many of `stamps` fall on each local day of the `days` days ending today, oldest first. */
export function dayCounts(stamps: readonly string[], now = new Date(), days = 7): Day[] {
  const week: Day[] = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    week.push({ date, label: date.toLocaleDateString([], { weekday: "narrow" }), count: 0 });
  }
  const byKey = new Map(week.map((day) => [dayKey(day.date), day]));
  for (const stamp of stamps) {
    const date = new Date(stamp);
    if (Number.isNaN(date.getTime())) continue;
    const day = byKey.get(dayKey(date));
    if (day) day.count += 1;
  }
  return week;
}

/** Newest first, as the classic widget lists them; a copy. */
export function newestFirst<T extends { id: number; created_at: string }>(notes: readonly T[]): T[] {
  return [...notes].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
}

/** Enter saves from any look's field; Shift+Enter keeps a new line, and an IME's Enter picks a word. */
export function savesOnEnter(event: { key: string; shiftKey: boolean; isComposing: boolean }): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}

/** The field while dictating: what was typed, the phrases already heard, then the one being heard. */
export function dictated(prefix: string, segments: readonly { text: string }[], partial: string): string {
  return [prefix, ...segments.map((segment) => segment.text), partial].map((part) => part.trim()).filter(Boolean).join(" ");
}

/** A frame of 16-bit PCM's loudness, 0 to 1 (the square root of its RMS, so speech reads clearly). */
export function level(pcm: ArrayBuffer): number {
  const samples = new Int16Array(pcm, 0, Math.floor(pcm.byteLength / 2));
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += (sample / 32768) ** 2;
  return Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length)));
}

/** "14:05" for a note from today, else "Mon" within the week, else "3 Nov". */
export function when(stamp: string, now = new Date()): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return "";
  if (dayKey(date) === dayKey(now)) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const days = (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - date.getTime()) / 86_400_000;
  return days < 6 ? date.toLocaleDateString([], { weekday: "short" }) : date.toLocaleDateString([], { day: "numeric", month: "short" });
}
