import { api } from "../../../api";
import type { MemoryStats } from "../../../flashcards/stats/types";
import type { Overview } from "./view";

/**
 * What the Flashcards looks draw: the overview the shipping widget reads (today's queue, the
 * decks) and, for a look that shows the pace, tomorrow or past reviews, the memory stats. Read
 * again whenever `revision` changes. Call while a component initialises.
 */
export function loadCards(revision: () => number | undefined, { memory: withMemory = false } = {}) {
  let overview = $state<Overview | null>(null);
  let memory = $state<MemoryStats | null>(null);
  let error = $state("");
  let request = 0;
  $effect(() => {
    void revision();
    const current = ++request;
    api<Overview>("/flashcards").then(
      (result) => { if (current === request) { overview = result; error = ""; } },
      (cause) => { if (current === request) error = (cause as Error).message; },
    );
    if (withMemory) {
      const query = new URLSearchParams({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
      // The stats only add detail: without them the look still shows the queue.
      api<MemoryStats>(`/flashcards/stats?${query}`).then(
        (result) => { if (current === request) memory = result; },
        () => { if (current === request) memory = null; },
      );
    }
  });
  return {
    get overview() { return overview; },
    get memory() { return memory; },
    get error() { return error; },
  };
}
