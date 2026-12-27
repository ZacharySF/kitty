import { api } from "../lib/api";

type Said = { type: string } & Record<string, unknown>;
const handlers = new Map<string, Set<(message: Said) => void>>();
let asking = false;

/** One request waits until there is news and is asked again; rika! has a socket for this (lib/live.ts). */
async function listen(): Promise<void> {
  let after = -1;
  for (;;) {
    try {
      const { at, said } = await api<{ at: number; said: Said[] }>(`/news?after=${after}`);
      after = at;
      for (const message of said) for (const handler of [...(handlers.get(message.type) ?? [])]) handler(message);
    } catch {
      await new Promise((done) => setTimeout(done, 2000)); // it was stopped, or is starting again
    }
  }
}

export function onLive(type: string, handler: (message: Said) => void): () => void {
  const set = handlers.get(type) ?? new Set();
  handlers.set(type, set);
  set.add(handler);
  if (!asking) {
    asking = true;
    void listen();
  }
  return () => set.delete(handler);
}
