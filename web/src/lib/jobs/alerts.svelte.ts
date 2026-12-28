import { alertName, sameAlert, type Filters, type JobAlert } from "./filters";

const KEY = "kitty.jobs.alerts";
function kept(): JobAlert[] {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(found) ? found : [];
  } catch {
    return [];
  }
}

/** The filters somebody wants to hear about, on this computer. Notifications ask what is new to each (notifications.svelte.ts). */
class JobAlerts {
  list = $state.raw<JobAlert[]>(kept());

  private keep(list: JobAlert[]) {
    this.list = list;
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* They last until the window closes. */ }
  }
  of(search: string, filters: Filters): JobAlert | undefined {
    return this.list.find((alert) => sameAlert(alert, { search, filters }));
  }
  add(search: string, filters: Filters, tracks: { name: string; label: string }[]) {
    if (!this.of(search, filters)) this.keep([...this.list, { name: alertName(search, filters, tracks), search, filters: { ...filters, age: null }, since: new Date().toISOString() }]);
  }
  remove(alert: JobAlert) {
    this.keep(this.list.filter((one) => one !== alert));
  }
  /** What is there now was looked at. */
  seen(name: string): JobAlert | undefined {
    const found = this.list.find((alert) => alert.name === name);
    this.keep(this.list.map((alert) => (alert === found ? { ...alert, since: new Date().toISOString() } : alert)));
    return found;
  }
}
export const jobAlerts = new JobAlerts();
