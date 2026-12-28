/**
 * The running notifier behind the toast stack, the bell and quiet hours (Q60). It polls
 * every reminder source the active modules provide, plus Rika's urgent goal matches
 * (docs/rika-design.md Q15 A), and runs `step` over what is due.
 * It lives in the page, so it only checks while kitty is open: in the desktop app,
 * **Keep running on close** keeps the hidden window (and this notifier) running.
 * With **System alerts** on (the default in the desktop app) a notice goes to the
 * desktop's own notifications (systemNotify.ts) instead of a toast in the page; the
 * notification center keeps the list either way.
 */
import { api } from "./api";
import { buildStore, onBuildChange } from "./build.svelte";
import { jobAlerts } from "./jobs/alerts.svelte";
import { alertQuery } from "./jobs/filters";
import {
  DEFAULT_QUIET, QUIET_EVENT, SYSTEM_KEY, calendarNotice, digestLine, emptyLedger, jobNotice, newsNotice, readLedger, quietOf, rikaNotice, step,
  writeLedger, type CalendarReminder, type JobNews, type JobReminder, type Ledger, type Notice, type QuietHours, type RikaAlert,
} from "./notify";
import { NOTICE_EVENT, closeSystem, inDesktopApp, sendSystem, systemReady } from "./systemNotify";

export type Toast = { id: number; notice: Notice | null; digest: Notice[] | null; left: number };
/** How long a toast stays before it leaves for the notification center. */
export const TOAST_MS = 8000;
const MAX_TOASTS = 4;
const POLL_MS = 30_000;
/** The searches run every hour, so there is no hurry to count what they found. */
const NEWS_MS = 5 * 60_000;
const CALENDAR_SNOOZE_MS = 10 * 60_000;
const PROBLEM_SNOOZE_MS = 24 * 60 * 60_000;

class Notifier {
  visible = $state<Notice[]>([]);
  toasts = $state<Toast[]>([]);
  ledger = $state<Ledger>(emptyLedger());
  quiet = $state<QuietHours>(DEFAULT_QUIET);
  system = $state(false);
  error = $state("");
  drawer = $state(false);
  readonly unread = $derived(this.visible.filter(n => !this.ledger.read.includes(n.key)).length);
  readonly heldNotices = $derived(this.visible.filter(n => this.ledger.held.includes(n.key)));
  /** Opens a notice's page (App.svelte sets it); a click on a system notification calls it. */
  onopen: ((notice: Notice) => void) | null = null;
  private sources = { calendar: false, job: false, rika: false };
  private nextToast = 1;
  private busy = false;
  private news = { of: jobAlerts.list, at: 0, found: [] as JobNews[] };

  /** Starts polling the sources the active modules provide; returns the stop function. */
  start(sources: { calendar: boolean; job: boolean; rika: boolean }): () => void {
    this.sources = sources;
    this.ledger = readLedger(localStorage);
    this.quiet = quietOf(buildStore.build.ui.notifications.quiet);
    // Before notifications covered every source the switch was calendar-only.
    const stored = localStorage.getItem(SYSTEM_KEY) ?? localStorage.getItem("kitty-calendar-notifications");
    // The desktop app needs no permission, so system alerts are on there until switched off.
    const ready = Promise.all([inDesktopApp(), systemReady()]).then(([desktop, able]) => {
      this.system = able && (stored === null ? desktop : stored === "true");
    });
    void ready.then(() => this.refresh());
    // A click on a system notification: its body opens the notice, its buttons snooze or clear it.
    const clicked = (event: Event) => {
      const { key, action } = (event as CustomEvent<{ key: string; action: string }>).detail ?? {};
      const notice = this.visible.find(item => item.key === key);
      if (!notice) return;
      if (action === "snooze") void this.snooze(notice);
      else if (action === "done") void this.clear(notice);
      else this.onopen?.(notice);
    };
    window.addEventListener(NOTICE_EVENT, clicked);
    const timer = setInterval(() => void this.refresh(), POLL_MS);
    const wake = () => void this.refresh();
    // Quiet hours are a build preference: Settings' dial while it moves, then every build change.
    const quiet = (event: Event) => {
      this.quiet = (event as CustomEvent<QuietHours | undefined>).detail ?? quietOf(buildStore.build.ui.notifications.quiet);
      void this.refresh();
    };
    const stopBuild = onBuildChange((next, previous) => {
      if (JSON.stringify(next.ui.notifications.quiet) !== JSON.stringify(previous.ui.notifications.quiet))
        window.dispatchEvent(new CustomEvent(QUIET_EVENT));
    });
    window.addEventListener("focus", wake);
    window.addEventListener(QUIET_EVENT, quiet);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", wake);
      window.removeEventListener(QUIET_EVENT, quiet);
      window.removeEventListener(NOTICE_EVENT, clicked);
      stopBuild();
    };
  }

  /** What came in for each job alert: counted every few minutes, and at once when an alert changed. */
  private async jobNews(): Promise<JobNews[]> {
    const alerts = jobAlerts.list;
    if (this.news.of !== alerts || Date.now() - this.news.at > NEWS_MS) {
      const before = this.news.found;
      const counted = await Promise.all(alerts.map(async (alert): Promise<JobNews> => {
        const { total } = await api<{ total: number }>(`/jobs/facets?${new URLSearchParams(alertQuery(alert))}`);
        return before.find((one) => one.name === alert.name && one.since === alert.since && one.total === total) ?? { name: alert.name, since: alert.since, total, at: new Date().toISOString() };
      }));
      this.news = { of: alerts, at: Date.now(), found: counted.filter((one) => one.total) };
    }
    return this.news.found;
  }

  async refresh(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const [calendar, job, rika, news] = await Promise.all([
        this.sources.calendar ? api<{ items: CalendarReminder[] }>("/calendar/reminders") : null,
        this.sources.job ? api<{ due: JobReminder[] }>("/reminders") : null,
        this.sources.rika ? api<{ alerts: RikaAlert[] }>("/rika/alerts") : null,
        this.sources.job ? this.jobNews() : [],
      ]);
      const notices = [...(calendar?.items.map(calendarNotice) ?? []), ...(job?.due.map(jobNotice) ?? []), ...(rika?.alerts.map(rikaNotice) ?? []), ...news.map(newsNotice)];
      const result = step(this.ledger, notices, this.quiet, new Date());
      this.visible = result.visible;
      this.save(result.ledger);
      for (const notice of result.toasts) void this.toast({ notice, digest: null });
      if (result.digest) void this.toast({ notice: null, digest: result.digest });
      this.error = "";
    } catch (cause) {
      this.error = (cause as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private save(ledger: Ledger) {
    this.ledger = ledger;
    try { writeLedger(localStorage, ledger); } catch { /* private mode: state lasts for this page */ }
  }

  /** A notice goes to the system when System alerts is on, and to a toast in the page when it is off or the system refused. */
  private async toast(toast: Omit<Toast, "id" | "left">) {
    const inPage = () => { this.toasts = [...this.toasts, { ...toast, id: this.nextToast++, left: TOAST_MS }].slice(-MAX_TOASTS); };
    // Job-search reminders stay in the page (design labs, Notifications: the events that reach Linux).
    if (!this.system || toast.notice?.source === "job") return inPage();
    const sent = await sendSystem({
      key: toast.notice?.key ?? "kitty-digest",
      title: toast.notice ? toast.notice.title : "Morning digest",
      body: toast.notice ? toast.notice.body : `Held during quiet hours: ${digestLine(toast.digest ?? [])}`,
      actions: toast.notice !== null,
    });
    if (!sent) inPage();
  }

  dismiss(id: number) {
    this.toasts = this.toasts.filter(toast => toast.id !== id);
  }

  read(...keys: string[]) {
    this.save({ ...this.ledger, read: [...new Set([...this.ledger.read, ...keys])] });
    void closeSystem(keys);
  }

  markAllRead() {
    this.read(...this.visible.map(n => n.key));
  }

  /** Calendar reminders and Rika alerts come back in ten minutes; job-search reminders move a day (the reminders API). */
  async snooze(notice: Notice) {
    this.toasts = this.toasts.filter(toast => toast.notice?.key !== notice.key);
    try {
      if (notice.target.kind === "job") await api(`/reminders/${notice.target.id}/snooze`, {});
      else this.save({ ...this.ledger, snoozed: { ...this.ledger.snoozed, [notice.key]: new Date(Date.now() + CALENDAR_SNOOZE_MS).toISOString() } });
      this.read(notice.key);
      await this.refresh();
    } catch (cause) {
      this.error = (cause as Error).message;
    }
  }

  /** Dismisses a calendar reminder, marks a job-search reminder done or new jobs seen, or marks a Rika match not relevant; a backup problem comes back in a day while it lasts. */
  async clear(notice: Notice) {
    const { target } = notice;
    try {
      if (target.kind === "job") await api(`/reminders/${target.id}/complete`, {});
      else if (target.kind === "jobs") jobAlerts.seen(target.name);
      else if (target.kind === "rika" && target.goal_id === null) this.save({ ...this.ledger, snoozed: { ...this.ledger.snoozed, [notice.key]: new Date(Date.now() + PROBLEM_SNOOZE_MS).toISOString() } });
      else if (target.kind === "rika") await api(`/goals/matches/${encodeURIComponent(String(target.id))}`, { decision: "dismiss" });
      else await api("/calendar/reminders/dismiss", { event_id: target.event_id, occurrence: target.occurrence, minutes: target.minutes });
      this.toasts = this.toasts.filter(toast => toast.notice?.key !== notice.key);
      void closeSystem([notice.key]);
      await this.refresh();
    } catch (cause) {
      this.error = (cause as Error).message;
    }
  }

  async toggleSystem() {
    if (this.system) {
      this.system = false;
      localStorage.setItem(SYSTEM_KEY, "false");
      return;
    }
    if (await inDesktopApp()) {
      this.system = true;
      localStorage.setItem(SYSTEM_KEY, "true");
      return;
    }
    if (!("Notification" in window)) {
      this.error = "System notifications are unavailable here.";
      return;
    }
    try {
      this.system = (await Notification.requestPermission()) === "granted";
      localStorage.setItem(SYSTEM_KEY, String(this.system));
      if (!this.system) this.error = "Notification permission was not granted.";
    } catch {
      this.error = "Notification permission cannot be requested here.";
    }
  }
}

export const notifier = new Notifier();
