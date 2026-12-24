/**
 * Wire types for Settings → Rika: learned shortcuts, email auto-send and Rika's memory. Served by kitty.web_rika
 * (routes, memory) and kitty.web_rika_mail.
 */
import type { RikaDraft } from "../rika";

export type RouteTier = "direct" | "fast" | "standard" | "deep";
export type Route = {
  signature: string;
  label: string;
  tier: RouteTier;
  path: string[];
  uses: number;
  escalations: number;
  avg_tokens: number;
  avg_cost_usd: number;
  shortcut: { template: string; uses: number; active: boolean } | null;
  example: string;
  updated_at: string;
};
/** `GET /api/rika/routes` (its day's totals are not shown here). */
export type RoutesState = { routes: Route[] };

export type AutoKind = "scheduling" | "confirmation" | "thanks";
export type MailState = {
  mailbox: {
    connected: boolean;
    demo: boolean;
    account: string | null;
    setup: string | null;
    can_delay: false;
    hold_seconds: number;
    hold_choices: number[];
    last_check: string | null;
  };
  kinds: { kind: AutoKind; label: string; hint: string; auto: boolean; sent: number }[];
  drafts: RikaDraft[];
};

export type Preference = { id: number; text: string; source: "stated" | "added"; created_at: string; updated_at: string };
export type MemorySource = { source: string; label: string; items: number; refreshed_at: string | null };
export type MemoryHit = { source: string; ref: string; title: string; snippet: string; view: string | null };
export type MemoryState = {
  preferences: Preference[];
  index: { sources: MemorySource[]; total: number };
  results: MemoryHit[];
  notes_shared: boolean;
};
