import { api } from "../../../api";
import { summarize, type PipelineAnswer, type Summary } from "./data";

/**
 * Applications for a pipeline look, read as HomePipeline reads them: `GET /api/pipeline`
 * again whenever `revision` changes. Call while the look initialises.
 */
export function pipeline(revision: () => number | undefined) {
  const state = $state<{ answer: PipelineAnswer | null; error: string }>({ answer: null, error: "" });
  const summary = $derived<Summary | null>(state.answer ? summarize(state.answer) : null);
  $effect(() => {
    void revision();
    api<PipelineAnswer>("/pipeline")
      .then((answer) => { state.answer = answer; state.error = ""; })
      .catch((cause) => (state.error = (cause as Error).message));
  });
  return {
    get answer() { return state.answer; },
    get error() { return state.error; },
    get summary() { return summary; },
  };
}
