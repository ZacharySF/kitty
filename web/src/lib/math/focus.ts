import { api } from "../api";
import { createClass, loadClasses } from "../noteClasses";
import { deviceZone, type TimerResult } from "../studyTimer.svelte";

/** Starts the one focus timer on the class Math, which is made once; a timer already running stays as it is. */
export async function startMathFocus(): Promise<void> {
  const [{ timer }, classes] = await Promise.all([api<TimerResult>("/study/timer"), loadClasses(true)]);
  if (timer.status !== "idle") return;
  const math = classes.find((one) => one.name.toLowerCase() === "math") ?? (await createClass("Math"));
  window.dispatchEvent(new CustomEvent("kitty-study-unlock-sound"));
  await api("/study/timer", { action: "start", revision: timer.revision, request_id: crypto.randomUUID(), subject_id: math.id, timezone: deviceZone });
  window.dispatchEvent(new CustomEvent("kitty-study-changed"));
}
