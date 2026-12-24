import { api } from "../api";

/** The Study timer is the one timer: Math only starts a cycle on its Math subject, creating that subject once. */
type Subject = { id: number; name: string };
type TimerState = { timer: { revision: number; status: "idle" | "running" | "paused" }; settings: { timezone: string } };

const MATH_SUBJECT = "Math";
const MATH_COLOR = "#5b8def";

/** Starts a Study cycle tagged Math, unless one is already running. */
export async function startMathFocus(): Promise<void> {
  const [state, { subjects }] = await Promise.all([api<TimerState>("/study/timer"), api<{ subjects: Subject[] }>("/study")]);
  if (state.timer.status !== "idle") return;
  const subject = subjects.find((item) => item.name.toLowerCase() === MATH_SUBJECT.toLowerCase())
    ?? (await api<{ item: Subject }>("/study/subjects", { action: "save", name: MATH_SUBJECT, color: MATH_COLOR })).item;
  window.dispatchEvent(new CustomEvent("kitty-study-unlock-sound"));
  await api("/study/timer", {
    action: "start",
    revision: state.timer.revision,
    request_id: crypto.randomUUID(),
    subject_id: subject.id,
    timezone: state.settings.timezone,
  });
  window.dispatchEvent(new CustomEvent("kitty-study-changed"));
}
