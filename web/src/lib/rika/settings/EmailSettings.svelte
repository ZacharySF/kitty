<script lang="ts">
  import { onMount } from "svelte";
  import { api, type TaskRecord } from "../../api";
  import SettingSwitch from "../../SettingSwitch.svelte";
  import Select from "../../ui/Select.svelte";
  import { holdClock, holdLeft, mailLine, type RikaDraft } from "../rika";
  import { rika } from "../session.svelte";
  import type { MailState } from "./settings";

  /**
   * Settings → Rika → Email: the Gmail connection, one auto-send switch per kind of reply (all off until you confirm
   * one), how long rika! holds a send before it goes, and Rika's drafts: each opens to the mail it answers and the
   * editable reply. Gmail's API cannot delay or unsend, so the hold happens on this machine.
   */
  const uid = $props.id();
  let mail = $state<MailState | null>(null);
  let error = $state("");
  let note = $state("");
  let busy = $state("");
  let asking = $state<MailState["kinds"][number] | null>(null);
  let dialog = $state<HTMLDialogElement>();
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

  function flip(kind: MailState["kinds"][number]) {
    if (kind.auto) void run(`kind:${kind.kind}`, async () => (mail = await api<MailState>("/rika/mail/settings", { kind: kind.kind, auto: false })));
    else {
      asking = kind;
      dialog?.showModal();
    }
  }
  function closeAsk() {
    dialog?.close();
    asking = null;
  }
  async function confirmAuto() {
    const kind = asking;
    closeAsk();
    if (kind) await run(`kind:${kind.kind}`, async () => (mail = await api<MailState>("/rika/mail/settings", { kind: kind.kind, auto: true, confirm: true })));
  }
  function setHold(value: string) {
    void run("hold", async () => (mail = await api<MailState>("/rika/mail/settings", { hold_seconds: Number(value) })));
  }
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
  <div class="set-head"><h2>Email</h2></div>
  {#if mail}
    {@const box = mail.mailbox}
    <div class="set-row">
      <span class="set-label">Gmail</span>
      <span class="set-desc">{box.demo ? "Demo mailbox" : box.connected ? (box.account ?? "Connected") : box.setup || "Not connected"}</span>
      <span class="set-end">
        {#if !box.demo && !box.connected}
          <button type="button" class="button" disabled={busy === "connect"} onclick={connect}>{busy === "connect" ? "Connecting…" : "Connect"}</button>
        {:else}
          <button type="button" class="button" disabled={busy === "check"} title={box.last_check ? `Last checked ${time(box.last_check)}` : undefined} onclick={check}>{busy === "check" ? "Checking…" : "Check mail now"}</button>
        {/if}
      </span>
    </div>
    {#if note}<p class="set-note" role="status">{note}</p>{/if}
    {#each mail.kinds as kind (kind.kind)}
      <SettingSwitch label={`Auto-send ${kind.label.toLowerCase()}`} name={`Auto-send ${kind.label}`} note={kind.hint} checked={kind.auto} disabled={busy === `kind:${kind.kind}`} onchange={() => flip(kind)} />
    {/each}
    <div class="set-row">
      <span class="set-label">Time to undo a send</span>
      <span class="set-end">
        <Select label="Time to undo a send" kind="list" value={String(hold)} options={box.hold_choices.map((seconds) => ({ value: String(seconds), label: seconds < 60 ? `${seconds} seconds` : seconds === 60 ? "1 minute" : `${seconds / 60} minutes` }))} onchange={setHold} disabled={busy === "hold"} />
      </span>
    </div>
    {#if drafts.length}
      <ul class="rows" aria-label="Drafts">
        {#each drafts as draft (draft.id)}
          {@const left = holdLeft(draft, now)}
          {@const editable = draft.status === "draft" || draft.status === "cancelled"}
          <li data-status={draft.status} aria-label={`Reply to ${draft.to}: ${draft.subject}`}>
            <div class="set-row">
              <button type="button" class="open" aria-expanded={opened === draft.id} title={mailLine(draft)} onclick={() => (opened = opened === draft.id ? "" : draft.id)}>
                <span class="to">{draft.original?.sender || draft.to}</span><span class="subject">{draft.subject}</span>
              </button>
              <span class="set-end">
                {#if draft.status === "scheduled"}
                  {#if left}<button type="button" class="button" disabled={busy === `undo:${draft.id}`} onclick={() => act(draft, "undo")}>Undo send {holdClock(left)}</button>
                  {:else}Sending…{/if}
                {:else if draft.status === "sent"}{draft.sent_at ? `Sent ${time(draft.sent_at)}` : "Sent"}
                {:else if draft.status === "failed"}<span class="bad">Not sent</span>
                {:else if draft.status === "cancelled"}Not sent
                {:else}Draft{/if}
              </span>
            </div>
            {#if opened === draft.id}
              <div class="mail">
                {#if draft.original}<p class="original">{draft.original.snippet}</p>{/if}
                {#if draft.error}<p class={{ bad: draft.status === "failed" }}>{draft.error}</p>{/if}
                {#if editable}
                  <textarea aria-label={`Reply to ${draft.to}`} rows="4" value={edits[draft.id] ?? draft.body} disabled={busy === `send:${draft.id}`}
                    oninput={(event) => (edits[draft.id] = event.currentTarget.value)} onblur={() => save(draft)}></textarea>
                  <div class="acts">
                    <button type="button" class="button" disabled={busy === `discard:${draft.id}`} onclick={() => act(draft, "discard")}>Discard</button>
                    <button type="button" class="button primary" disabled={busy === `send:${draft.id}`} onclick={() => act(draft, "send")}>Send</button>
                  </div>
                {:else}<p class="body">{draft.body}</p>{/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {:else if !error}
    <p class="set-note" role="status">Loading email…</p>
  {/if}
  {#if error}<p class="set-note bad" role="alert">{error} <button type="button" class="text-button" onclick={refresh}>Retry</button></p>{/if}
</section>

<dialog bind:this={dialog} class="workspace-dialog auto-ask" aria-labelledby={`${uid}-ask-title`} oncancel={() => (asking = null)}>
  {#if asking}
    <header><h2 id={`${uid}-ask-title`}>Auto-send {asking.label.toLowerCase()}?</h2></header>
    <p>Rika sends these replies without asking. You get {hold} s to undo; after that Gmail can't unsend them. Every other reply stays a draft.</p>
    <footer>
      <button type="button" class="button" onclick={closeAsk}>Cancel</button>
      <button type="button" class="button primary" onclick={confirmAuto}>Turn on</button>
    </footer>
  {/if}
</dialog>

<style>
  /* The switches' own words are longer than a setting's name. */
  .set-group :global(.set-label) {
    min-width: 210px;
  }
  .open {
    display: flex;
    flex: 1;
    gap: 12px;
    min-width: 0;
    min-height: 30px;
    align-items: center;
    padding: 0;
    background: none;
    color: var(--ink);
    font: 500 var(--fs-control) / 1.3 var(--font-ui);
    text-align: left;
  }
  .to {
    flex: none;
    width: 198px;
  }
  .to,
  .subject {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .subject {
    min-width: 0;
    color: var(--muted);
    font-weight: 400;
  }
  .open:hover .subject {
    color: var(--ink);
  }
  .mail {
    display: grid;
    gap: 10px;
    padding: 2px 0 14px;
    font-size: var(--fs-control);
    line-height: 1.5;
  }
  .mail p {
    margin: 0;
  }
  .original {
    color: var(--muted);
  }
  .mail .bad {
    color: var(--error);
  }
  .body {
    white-space: pre-line;
  }
  textarea {
    width: 100%;
    min-width: 0;
    min-height: 5.5em;
    resize: vertical;
    /* The whole reply shows where the engine sizes fields to content; elsewhere it scrolls. */
    field-sizing: content;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .auto-ask {
    max-width: 460px;
  }
  .auto-ask p {
    margin: 0;
    line-height: 1.55;
  }
  @container (max-width: 440px) {
    .set-group :global(.set-label) {
      min-width: 0;
    }
    .open {
      display: grid;
      gap: 0;
    }
    .to {
      width: auto;
    }
  }
</style>
