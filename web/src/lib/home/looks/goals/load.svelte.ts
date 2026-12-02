import { listGoals } from "../../../goals/api";
import type { Goal } from "../../../goals/goals";
import { activeGoals } from "./view";

/**
 * The goals home shows, as the shipping widget loads them: read again whenever `revision`
 * changes. Call while a component initialises.
 */
export function loadGoals(revision: () => number | undefined) {
  let goals = $state<Goal[] | null>(null);
  let error = $state("");
  let request = 0;
  $effect(() => {
    void revision();
    const current = ++request;
    listGoals().then(
      (all) => { if (current === request) { goals = activeGoals(all); error = ""; } },
      (cause) => { if (current === request) error = (cause as Error).message; },
    );
  });
  return {
    get goals() { return goals; },
    get error() { return error; },
  };
}
