import { api, type Job } from "../api";
import { activeModules } from "../modules.svelte";
import { stageLabel } from "../track/board";
import type { Mail, Proposal } from "../track/mail";
import { viewEnabled } from "../workspace";
import type { News } from "./things";

/** As many lines as Home has for news. */
const MOST = 2;
/** So long a new job is news, in ms: over a weekend. */
const FRESH = 3 * 86_400_000;
const EVERY = 5 * 60_000;
const KEY = "kitty.home.news";
/** What was opened, the last so many. */
const MEMORY = 200;

/** What companies answered, and new jobs that fit: read while Home is on the screen, and gone once they are opened. */
class JobNews {
  #answers = $state.raw<Proposal[]>([]);
  #jobs = $state.raw<Job[]>([]);
  #opened = $state.raw<string[]>(kept());
  /** It was read once, or could not be. */
  loaded = $state(false);
  readonly #all = $derived([
    ...this.#answers.map((one): News => ({ key: `answer ${one.event_id}`, title: one.title, company: one.company, said: stageLabel(one.to_status), job: null })),
    ...this.#jobs.map((one): News => ({ key: `job ${one.id}`, title: one.title, company: one.company, said: one.location ?? (one.is_remote ? "Remote" : ""), job: one.id })),
  ]);

  /** The lines to show; an answer comes before a job, and `jobs` leaves those out. */
  lines(jobs: boolean): News[] {
    return this.#all.filter((one) => !this.#opened.includes(one.key) && (jobs || one.job === null)).slice(0, MOST);
  }
  open(key: string) {
    this.#opened = [key, ...this.#opened].slice(0, MEMORY);
    try { localStorage.setItem(KEY, JSON.stringify(this.#opened)); } catch { /* Gone until the window closes. */ }
  }
  /** Keeps it fresh while the caller is on screen; answers with what ends it. */
  use(): () => void {
    const wake = () => { if (!document.hidden) void this.#load(); };
    const timer = setInterval(wake, EVERY);
    document.addEventListener("visibilitychange", wake);
    wake();
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }
  async #load() {
    try {
      if (!viewEnabled("jobs", activeModules.enabled)) return;
      const since = new Date(Date.now() - FRESH).toISOString();
      const [mail, found] = await Promise.all([api<Mail>("/mail"), api<{ jobs: Job[] }>(`/jobs?${new URLSearchParams({ view: "inbox", tier: "A", since, limit: "12" })}`)]);
      this.#answers = mail.proposals;
      this.#jobs = found.jobs;
    } catch { /* Jobs says on its own page what is wrong; here there is no news then. */ }
    finally { this.loaded = true; }
  }
}
function kept(): string[] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(found) ? found.filter((one) => typeof one === "string") : [];
  } catch { return []; }
}
export const jobNews = new JobNews();
