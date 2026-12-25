/** The repeats an event editor offers by name; any other rule is "custom" and stays editable as text. */
export const REPEATS = [
  { value: "", label: "Never" },
  { value: "DAILY", label: "Every day" },
  { value: "WEEKLY", label: "Every week" },
  { value: "MONTHLY", label: "Every month" },
  { value: "YEARLY", label: "Every year" },
];
const CUSTOM = { value: "custom", label: "Custom" };

export const repeatOf = (rrule: string) => (rrule ? /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)$/.exec(rrule)?.[1] ?? CUSTOM.value : "");
export const repeatOptions = (rrule: string) => (repeatOf(rrule) === CUSTOM.value ? [...REPEATS, CUSTOM] : REPEATS);
/** The rule a named repeat stands for; Custom keeps the one that is there. */
export const repeatRule = (choice: string, rrule: string) => (choice === CUSTOM.value ? rrule : choice ? `FREQ=${choice}` : "");
