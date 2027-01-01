<script lang="ts">
  import { onMount } from "svelte";
  import { api, type TaskRecord } from "../../api";
  import Act from "../../settings/Act.svelte";
  import Row from "../../settings/Row.svelte";
  import Word from "../../settings/Word.svelte";
  import { choices, ON_OFF, onOff } from "../../settings/words";
  import { holdClock, holdLeft, mailLine, type RikaDraft } from "../rika";
  import { rika } from "../session.svelte";
  import type { MailState } from "./settings";

  /**
   * Settings → Rika → Email: the Gmail connection, what Rika sends by herself per kind of reply (all off), how long rika! holds a send before it goes, and Rika's drafts: each opens to the mail it answers and the
   * editable reply. Gmail's API cannot delay or unsend, so the hold happens on this machine.
   */
  let mail = $state<MailState | null>(null);
  let error = $state("");
  let note = $state("");
  let busy = $state("");
  let edits = $state<Record<string, string>>({});
  /** The draft whose mail and reply are open. */
  let opened = $state("");
  let now = $state(Date.now());

  /** The page's list, overlaid with what the stream has said since about the same drafts. */
  const drafts = $derived.by(() => {
    const listed = mail?.drafts ?? [];
    const live = new Map(rika.entries.flatMap((entry) => (entry.kind === "mail" ? [[entry.id, entry] as const] : [])));
    const newer = (a: RikaDraft, b: RikaDraft | undefined) => (b && (b.updated_at ?? "") >= (a.updated_at ?? "") ? b : a);
    const known = new Set(listed.map((draft) => draft.id));
    // Drafts written since the list loaded; older history entries stay out of it.
    const since = listed[0]?.created_at ?? "";
    const fresh = [...live.values()].filter((draft) => !known.has(draft.id) && (draft.created_at ?? "") >= since).reverse();
    return [...fresh, ...listed.map((draft) => newer(draft, live.get(draft.id)))].filter((draft) => draft.status !== "discarded");
  });
  const hold = $derived(mail?.mailbox.hold_seconds ?? 30);
  const holding = $derived(drafts.some((draft) => draft.status === "scheduled"));
  const asked = new Set<string>();
  $effect(() => {
    if (!holding) return;
    now = Date.now();
    const timer = setInterval(() => {
      now = Date.now();
      // A send past its time with no word from the stream: ask the server how it went.
      const overdue = drafts.find((draft) => draft.status === "scheduled" && !asked.has(draft.id) && Date.parse(draft.send_after ?? "") + 1500 < now);
      if (overdue) { asked.add(overdue.id); void refresh(); }
    }, 250);
    return () => clearInterval(timer);
  });

  async function run<T>(key: string, work: () => Promise<T>): Promise<T | undefined> {
    busy = key;
    error = "";
    try {
      return await work();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = "";
    }
  }
  async function refresh() {
    try {
      mail = await api<MailState>("/rika/mail");
      error = "";
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  onMount(() => void refresh());

  const set = async (change: Record<string, unknown>) => !!(await run("settings", async () => (mail = await api<MailState>("/rika/mail/settings", change))));
  const lasts = (seconds: number) => (seconds < 60 ? `${seconds} seconds` : seconds === 60 ? "1 minute" : `${seconds / 60} minutes`);
  const HOLD = $derived(choices(mail?.mailbox.hold_choices.map((seconds) => ({ value: String(seconds), label: lasts(seconds) })) ?? []));
  async function check() {
    note = "";
    const result = await run("check", () => api<{ new: number; drafts: RikaDraft[]; notes?: string[] }>("/rika/mail/check", {}));
    if (!result) return;
    await refresh();
    const found = result.new ? `${result.new} new message${result.new === 1 ? "" : "s"}, ${result.drafts.length} draft${result.drafts.length === 1 ? "" : "s"} written` : "No new mail";
    // Why a reply was not drafted (over today's AI budget, for one).
    note = [found, ...(result.notes ?? [])].join(". ");
  }
  async function connect() {
    note = "";
    await run("connect", async () => {
      const { task_id } = await api<{ task_id: string }>("/rika/mail/connect", {});
      note = "Finish signing in to Google in the browser window that opened.";
      let task = await api<TaskRecord>(`/tasks/${task_id}`);
      while (task.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        task = await api<TaskRecord>(`/tasks/${task_id}`);
      }
      if (task.status === "failed") throw new Error(task.error || "Gmail did not connect");
      note = "";
      await refresh();
    });
  }

  function adopt(draft: RikaDraft) {
    if (mail) mail = { ...mail, drafts: mail.drafts.map((item) => (item.id === draft.id ? draft : item)) };
  }
  /** Saves an edited reply; returns false when the save failed. */
  async function save(draft: RikaDraft): Promise<boolean> {
    const body = edits[draft.id];
    if (body === undefined || body === draft.body) {
      delete edits[draft.id];
      return true;
    }
    const saved = await run(`save:${draft.id}`, () => api<{ draft: RikaDraft }>(`/rika/mail/drafts/${encodeURIComponent(draft.id)}`, { body }));
    if (!saved) return false;
    delete edits[draft.id];
    adopt(saved.draft);
    return true;
  }
  async function act(draft: RikaDraft, verb: "send" | "undo" | "discard") {
    if (verb === "send" && !(await save(draft))) return;
    busy = `${verb}:${draft.id}`;
    const next = await rika.mailAction(draft.id, verb);
    busy = "";
    if (next) adopt(next);
    else error = rika.error;
  }
  const time = (value: string | null | undefined) => {
    const date = new Date(value ?? "");
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
</script>

<section class="set-group" aria-label="Email">
  {#if mail}
    {@const box = mail.mailbox}
    <Row label="Gmail">
      <span class="is">{box.demo ? "demo mailbox" : box.connected ? (box.account ?? "connected") : box.setup || "not connected"}</span>,
      {#if !box.demo && !box.connected}<Act label={busy === "connect" ? "connecting" : "connect"} name="Connect Gmail" disabled={busy === "connect"} onact={connect} />
      {:else}<Act label={busy === "check" ? "checking" : "check now"} name="Check mail now" disabled={busy === "check"} title={box.last_check ? `Last checked ${time(box.last_check)}` : undefined} onact={check} />{/if}
    </Row>
    {#if note}<p class="set-note" role="status">{note}</p>{/if}
    {#each mail.kinds as kind (kind.kind)}
      <Row label={`Auto-send ${kind.label.toLowerCase()}`} title={kind.hint}><Word value={onOff(kind.auto)} kind={ON_OFF} title={kind.hint}
        note={(next) => (next === "on" ? `Rika sends these without asking. After ${lasts(hold)} none can be taken back.` : "")}
        onchange={(next) => set(next === "on" ? { kind: kind.kind, auto: true, confirm: true } : { kind: kind.kind, auto: false })} /></Row>
    {/each}
    <Row label="Time to undo a send"><Word value={String(hold)} kind={HOLD} onchange={(next) => set({ hold_seconds: Number(next) })} /></Row>
    {#if drafts.length}
      <ul aria-label="Drafts">
        {#each drafts as draft (draft.id)}
          {@const left = holdLeft(draft, now)}
          {@const editable = draft.status === "draft" || draft.status === "cancelled"}
          <li data-status={draft.status} aria-label={`Reply to ${draft.to}: ${draft.subject}`}>
            <Row label="Reply to" title={mailLine(draft)}>
              <Act label={draft.original?.sender || draft.to} name={`${draft.original?.sender || draft.to}: ${draft.subject}`} expanded={opened === draft.id} onact={() => (opened = opened === draft.id ? "" : draft.id)} /> {draft.subject},
              {#if draft.status === "scheduled"}{#if left}<Act label={`undo send ${holdClock(left)}`} disabled={busy === `undo:${draft.id}`} onact={() => void act(draft, "undo")} />{:else}<span class="is">sending</span>{/if}
              {:else if draft.status === "sent"}<span class="is">{draft.sent_at ? `sent ${time(draft.sent_at)}` : "sent"}</span>
              {:else if draft.status === "failed"}<span class="bad">not sent</span>
              {:else}<span class="is">{draft.status === "cancelled" ? "not sent" : "draft"}</span>{/if}
            </Row>
            {#if opened === draft.id}
              {#if draft.original}<p class="set-note">{draft.original.snippet}</p>{/if}
              {#if draft.error}<p class={["set-note", draft.status === "failed" && "bad"]}>{draft.error}</p>{/if}
              {#if editable}
                <textarea class="set-writing" aria-label={`Reply to ${draft.to}`} rows="3" value={edits[draft.id] ?? draft.body} disabled={busy === `send:${draft.id}`}
                  oninput={(event) => (edits[draft.id] = event.currentTarget.value)} onblur={() => save(draft)}></textarea>
                <Row><Act label="send" disabled={busy === `send:${draft.id}`} onact={() => void act(draft, "send")} />, <Act label="discard" disabled={busy === `discard:${draft.id}`} onact={() => void act(draft, "discard")} /></Row>
              {:else}<p class="set-note is body">{draft.body}</p>{/if}
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#if error}<Row><span class="bad" role="alert">{error}</span>, <Act label="try again" onact={refresh} /></Row>{/if}
</section>

<style>
  .body {
    white-space: pre-line;
  }
</style>
