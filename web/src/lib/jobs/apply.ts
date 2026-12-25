/** Where one job of the Apply step stands, and the one thing to do next (Apply.svelte draws a card from it). */

/** `GET /api/automation/status` (kitty.web_automation). */
export type Report = {
  job_id: number;
  status: string;
  filled: string[];
  unanswered: string[];
  note: string | null;
  error: string | null;
  recovery?: { action: string; result: string }[];
};
export type Run = {
  running: boolean;
  phase: string;
  job_ids: number[];
  reports: Report[];
  observed: { job_id: number; label: string }[];
  error: string | null;
  /** Jobs whose filled form is a tab she brought forward when asked: it is really there. */
  opened: number[];
  activity?: { job_id: number; action: string } | null;
};
/** `GET /api/questions`: what employers ask, and which jobs ask it. */
export type Asked = { id: number; text: string; kind: string; job_ids: number[]; choices: string[] };

export type Next = "fill" | "answer" | "stop" | "open" | "site" | "sent" | "resume" | "restart" | "remove" | "again";
export type Standing = {
  /** One sentence; `ask` when it waits for you. */
  words: string;
  ask: boolean;
  next: Next | null;
  /** How far: getting ready, filling in, sending. */
  step: 0 | 1 | 2;
  /** What `answer` asks. */
  questions: Asked[];
};
export const NEXT: Record<Next, string> = {
  fill: "Fill it in", answer: "Answer", stop: "Stop", open: "Open the form", site: "Open the form", sent: "I sent it", resume: "Choose",
  restart: "Restart Firefox", remove: "Remove", again: "Continue",
};

const ANSWERED = ["answered", "profile"];
/** A question as it is compared: forms add their own stars and spaces. */
const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** What a stopped form still needs, from the note it stopped with: the questions that can be typed here, and what only
    the form itself takes (a file, a box to tick, self-identification, an answer it refused). Null when no field is missing. */
function missing(note: string, jobId: number, asked: Asked[]): { questions: Asked[]; left: string[] } | null {
  const found = /^consent: the application's own .*? stay yours: (.+)\. Tick them/.exec(note) ?? /required profile records need manual completion: ([^.]+)\./.exec(note)
    ?? /(?:missing or invalid|needs required answers): (.+)/.exec(note);
  if (!found) return null;
  const questions: Asked[] = [];
  const left: string[] = [];
  for (const item of found[1].split("; ")) {
    const known = asked.find((question) => question.job_ids.includes(jobId) && norm(question.text) === norm(item));
    if (!known) left.push(item.replace(/ \((?:file upload|hidden_target_refused.*)\)$/, ""));
    else if (known.kind === "demographic") left.push("self-identification");
    else if (!ANSWERED.includes(known.kind)) questions.push(known);
  }
  return { questions, left: [...new Set(left)] };
}
const some = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", "));

const PHASES: Record<string, string> = { authenticating: "Signing in…", verifying: "Reading the sign-in email…", recovering: "Getting a stuck form going…", stopping: "Stopping…" };
/** Stops with something for you to do in the form's tab. */
const YOURS: [RegExp, string][] = [
  [/^login:/, "Needs you to sign in"],
  [/^(captcha|verification):/, "The site wants to check it's you"],
  [/^consent:/, "Terms to accept on the form"],
  [/^owner:/, "You took over this form"],
  [/^resume upload is not verified/i, "Check the resume on the form"],
];
/** Stops with nothing for you to do: the page or Firefox failed, or the run ended first. */
const FAILED = /^(loading|site_error|browser|network|vetoed):|tab closed|no such|websocket|connection|disconnected|cancelled|time budget|preparation (approval|plan)|evidence could not/i;

export function standing(job: {
  id: number;
  is_active: boolean;
  fill_state: string | null;
  fill_blocker: string | null;
  resume: unknown;
}, run: Run | null, asked: Asked[], opened: boolean): Standing {
  const at = (words: string, next: Next | null, step: Standing["step"], ask = false, questions: Asked[] = []): Standing => ({ words, next, step, ask, questions });
  const report = run?.reports.find((item) => item.job_id === job.id);
  const filling = !!run?.running && !["watching", "opening", "restarting"].includes(run.phase);
  if (filling && !report && run!.job_ids.includes(job.id))
    return run!.activity?.job_id === job.id ? at(PHASES[run!.phase] ?? "Filling in…", "stop", 1) : at("Waiting its turn", null, 0);
  if (!job.is_active) return at("The posting has closed", "remove", 0);
  if (!job.resume) return at("Needs a resume", "resume", 0, true);
  const state = report?.status ?? job.fill_state ?? "unattempted";
  const note = report?.error || report?.note || job.fill_blocker || "";
  if (state === "unattempted") return at("Ready to fill in", "fill", 0);
  if (state === "ready") return at("Filled in, check it and send", opened ? "sent" : "open", 2);
  if (note.startsWith("unsupported_flow:")) return at("Fill in yourself", opened ? "sent" : "site", 1);
  if (note.startsWith("restart_firefox:")) return at("Firefox has to restart first", "restart", 1, true);
  if (note.startsWith("closed:")) return at("The posting has closed", "remove", 0);
  if (note.startsWith("keyring_locked:")) return at("Unlock your keyring first", "again", 1, true);
  const yours = (words: string) => at(words, opened ? "again" : "open", 1, true);
  const blank = missing(note, job.id, asked);
  if (blank?.questions.length)
    return at(blank.questions.length === 1 ? "1 question needs your answer" : `${blank.questions.length} questions need your answer`, "answer", 1, true, blank.questions);
  if (blank?.left.length) return yours(`Left on the form: ${some(blank.left)}`);
  if (blank) return at("Answered, ready to finish", "again", 1);
  const stop = YOURS.find(([pattern]) => pattern.test(note));
  if (stop) return yours(stop[1]);
  if (state === "error" || FAILED.test(note)) return at("It did not finish", "again", 1, true);
  return note ? yours("Some of it is left to you") : at("Ready to go on", "again", 1);
}

/** The jobs "Fill in all" starts on: the ones nothing is asked of you for. */
export const fillable = (cards: { id: number; standing: Standing }[]): number[] =>
  cards.filter((card) => card.standing.next === "fill" || (card.standing.next === "again" && !card.standing.ask)).map((card) => card.id);

/** Nearest deadline first; the ones without one after, in the order they came. */
export function byDeadline<T extends { deadline_at: string | null }>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) => (a.deadline_at ? Date.parse(a.deadline_at) : Infinity) - (b.deadline_at ? Date.parse(b.deadline_at) : Infinity) || 0);
}
