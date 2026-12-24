export type Proposal = { event_id: number; job_id: number; company: string; title: string; to_status: string; occurred_at: string; evidence: string | null };
/** `GET /api/mail`. `client_present`: the owner's Google client file is there; `ready`: Gmail may be read. */
export type Mail = {
  client_present: boolean;
  token_present: boolean;
  ready: boolean;
  last_check: { started_at: string; error: string | null } | null;
  proposals: Proposal[];
};
