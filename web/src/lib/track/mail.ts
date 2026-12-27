export type Proposal = { event_id: number; job_id: number; company: string; title: string; to_status: string; occurred_at: string; evidence: string | null };
/** `GET /api/mail`. `client_present`: the owner's Google client file is there; `ready`: Gmail may be read. */
export type Mail = {
  client_present: boolean;
  token_present: boolean;
  ready: boolean;
  last_check: { started_at: string; error: string | null } | null;
  proposals: Proposal[];
};
/** The Track page's one line about email: what came, else that the last check could not read it. */
export function mailNews(mail: Mail | null): string {
  const count = mail?.proposals.length ?? 0;
  if (count) return `${count} ${count === 1 ? "update" : "updates"} from email`;
  return mail?.last_check?.error ? "Rika couldn’t read your email" : "";
}
