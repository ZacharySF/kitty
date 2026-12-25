export const GRADES = [
  { n: 1, label: "Again", color: "var(--error)" },
  { n: 2, label: "Hard", color: "var(--warning)" },
  { n: 3, label: "Good", color: "var(--success)" },
  { n: 4, label: "Easy", color: "var(--c4)" },
] as const;

/** Until the card comes back, as short as it goes: 10m, 3h, 12d. */
export function interval(seconds: number) {
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}
