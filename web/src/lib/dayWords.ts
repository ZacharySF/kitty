const DAY = 86_400_000;

/** A stored time as the day it falls on, in the fewest words: "Today", "Yesterday", "Sat" (this coming week), "Dec 27", "Dec 27, 2025". */
export function dayWords(value: string, now = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const midnight = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  // Rounded: a day of a clock change is 23 or 25 hours long.
  const days = Math.round((midnight(date) - midnight(now)) / DAY);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days > 1 && days < 7) return date.toLocaleDateString("en-US", { weekday: "short" });
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}
