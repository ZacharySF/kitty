/* Synthetic facts the mocks share. */

/** Today's names in Rika's "Other templates" (origin/main's 18 templates). */
export const TODAY_NAMES = ["Student", "Career", "Builder", "Minimal", "Exam week", "Math and science", "Memorising", "Interview prep",
  "Internship hunt", "Agent ops", "Founder", "Planner", "Deep work", "Writer", "Researcher", "Goal setter", "Calm", "Everything"];

/** Today's home in the reference shots: Rika on the left, four colour-coded tiles. */
export const TODAY_HOME = {
  columns: [["goals", "week"], ["pipeline", "clock"]],
  tones: { goals: "var(--c1)", week: "var(--c2)", pipeline: "var(--c3)", clock: "var(--c4)" } as Record<string, string>,
};

export const ASK = "What do you want to do?";
export const PROMPTS = ["Plan my day", "What is due this week?", "Summarise my inbox"];
