import { api } from "../api";
import { rika } from "./session.svelte";

/** A part of an agent's chat as `GET /api/rika/reach/chat` gives it (kitty.core.rika.chat_tools `chat`). */
export type AgentTurn = { line: number; at: string; who: "you" | "agent" | "task" | "summary" | "tool"; text: string };
export type AgentChat = {
  id: string; agent: string; title: string; subagent: string; folder: string; day: string;
  changed: string[]; changed_files: number;
  subagents: { name: string; task: string; changed_files: number }[];
  turns: AgentTurn[]; next_line: number | null;
};
/** Where a chat link leads: `chat:omp/<id>[/<subagent>][#<line>]`. */
export type ChatPlace = { id: string; subagent: string; line: number };

/** Follows the links in Rika's replies: a file opens in its program, an agent's chat beside the page. */
class Places {
  chat = $state<ChatPlace | null>(null);

  async follow(link: string): Promise<void> {
    const found = link.match(/^chat:([a-z]+\/[^/#]+)(?:\/([^#]+))?(?:#(\d+))?$/);
    if (found) {
      this.chat = { id: found[1], subagent: decodeURIComponent(found[2] ?? ""), line: Number(found[3] ?? 0) };
      return;
    }
    try {
      await api("/rika/reach/open", { link });
      rika.error = "";
    } catch (cause) {
      rika.error = (cause as Error).message;
    }
  }
}
export const places = new Places();
