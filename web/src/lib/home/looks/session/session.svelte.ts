import { ApiError, api } from "../../../api";
import { pinSession, pinnedSession, type SessionDetail } from "../../../usage/usage";

const POLL_MS = 5000;

/**
 * The agent session for a session look, read as HomeSession reads it: the one pinned in
 * Settings → AI → Usage, else the latest, again every five seconds while the page shows.
 * Call while the look initialises.
 */
export function agentSession() {
  const state = $state<{ session: SessionDetail | null; pinned: string | null }>({ session: null, pinned: null });

  async function load() {
    state.pinned = pinnedSession();
    try {
      state.session = (await api<{ session: SessionDetail | null }>(`/usage/session${state.pinned ? `?key=${state.pinned}` : ""}`)).session;
    } catch (error) {
      // The pinned session is gone (its agent's switch went off): follow the latest again.
      if (state.pinned && error instanceof ApiError && error.status === 404) {
        pinSession(null);
        await load();
      }
      /* Otherwise quiet on home: the look keeps what it last showed. */
    }
  }

  $effect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, POLL_MS);
    return () => window.clearInterval(timer);
  });

  return {
    get session() { return state.session; },
    get pinned() { return state.pinned; },
    /** Stop following the pinned session: the latest again. */
    unpin() {
      pinSession(null);
      void load();
    },
  };
}
