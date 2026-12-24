/**
 * Wire types and pure helpers for Rika's career memory (kitty.core.rika.learnings, served
 * by /api/rika/learnings): skills the postings the user acts on keep asking for,
 * patterns in the jobs they choose, their resume review habits and notes they added.
 */
export type LearningKind = "posting_skill" | "posting_pattern" | "resume_edit" | "note";
export type SkillDetail = { group: string; postings: number; against: number; fact: boolean };
export type PatternDetail = { facet: string; postings: number };
export type EditDetail = { accepted: number; rejected: number };
export type Learning = {
  id: number;
  kind: LearningKind;
  key: string;
  text: string;
  weight: number;
  /** Job ids for posting learnings, Workshop proposal ids for resume edits. */
  evidence: (number | string)[];
  detail: Partial<SkillDetail & PatternDetail & EditDetail>;
  pinned: boolean;
  created_at: string;
  updated_at: string;
};
export type EvidenceJob = { title: string; company: string };
export type LearningsState = {
  learnings: Learning[];
  jobs: Record<string, EvidenceJob>;
  refreshed_at: string | null;
  forgotten: number;
};

const FACETS: Record<string, string> = {
  season: "Season", remote: "Remote", location: "Location", track: "Track", level: "Level", company: "Company",
};
const postings = (count: number) => `${count} posting${count === 1 ? "" : "s"}`;

/** What a learning is, in a few words beside it on the Memory tab: "Skill in 27 postings", "Edit you keep". */
export function learningNote(item: Learning): string {
  if (item.kind === "note") return "Note";
  if (item.kind === "resume_edit") return (item.detail.accepted ?? 0) >= (item.detail.rejected ?? 0) ? "Edit you keep" : "Edit you turn down";
  return `${item.kind === "posting_skill" ? "Skill" : FACETS[item.detail.facet ?? ""] ?? "Pattern"} in ${postings(item.detail.postings ?? 0)}`;
}

/** The first `count` posting skills, for the Workshop's "Rika remembers" strip. */
export function topSkills(items: Learning[], count = 5): Learning[] {
  return items.filter((item) => item.kind === "posting_skill").slice(0, count);
}

/** "4 postings · confirmed fact", a skill's tooltip in the Workshop's strip. */
export function skillLine(item: Learning): string {
  const against = item.detail.against ? ` · ${item.detail.against} skipped` : "";
  return `${postings(item.detail.postings ?? 0)}${against} · ${item.detail.fact ? "confirmed fact" : "no confirmed fact"}`;
}

/** The evidence jobs of a posting learning that still exist, as "Title · Company". */
export function evidenceJobs(item: Learning, jobs: Record<string, EvidenceJob>): { id: number; label: string }[] {
  if (!item.kind.startsWith("posting_")) return [];
  return item.evidence.flatMap((id) => {
    const job = jobs[String(id)];
    return job ? [{ id: Number(id), label: [job.title, job.company].filter(Boolean).join(" · ") }] : [];
  });
}
