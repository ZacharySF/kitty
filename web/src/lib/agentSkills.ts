/**
 * Agent skills (docs/agent-skills-design.md; served by kitty.web_agent_skills): each
 * coding agent's skills, MCP tools and plugins, names only, and what a running agent
 * uses now. Shared by Rika's Agents tab, the Skills page and the new-agent checklist.
 */
export type AgentKind = "omp" | "claude" | "codex";
export const AGENT_KINDS: AgentKind[] = ["omp", "claude", "codex"];
export type AgentSkill = { name: string; description: string; path: string };
export type NamedFlag = { name: string; enabled: boolean };
export type KindCatalog = {
  kind: AgentKind;
  label: string;
  /** Whether rika! may read this kind's folders; off answers empty groups. */
  enabled: boolean;
  skills: AgentSkill[];
  mcp: NamedFlag[];
  plugins: NamedFlag[];
};
/** `can_open`: the desktop app's opener is there (a plain kitty-web site has none). */
export type Catalog = { kinds: KindCatalog[]; can_open: boolean };
/** What a running agent uses now; `label` is "skill · tool", or "—" when nothing answers. */
export type AgentNow = {
  skill: string | null;
  tool: string | null;
  /** omp's one-line intent (≤120 characters). */
  intent: string | null;
  via: "hook" | "extension" | "log" | null;
  label: string;
};
