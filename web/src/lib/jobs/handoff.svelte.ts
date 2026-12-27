/** Words another page asked the job search to look for. The search takes them once it is on screen. */
export const sought = $state<{ text: string }>({ text: "" });
export function seekJobs(text: string): void {
  sought.text = text;
  location.hash = "#jobs";
}
