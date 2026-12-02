<script lang="ts">
  import { untrack } from "svelte";
  import { api, downloadApi, followApiLink, safeUrl, type TaskRecord } from "./api";
  import OverflowMenu from "./ui/OverflowMenu.svelte";
  import TaskStatus from "./TaskStatus.svelte";
  import Select from "./ui/Select.svelte";
  import Loader from "./Loader.svelte";
  import ReportSummary, { type Summary } from "./ReportSummary.svelte";

  let {
    section,
    demo = false,
  }: { section: "finder" | "reports" | "mail" | "triage"; demo?: boolean } =
    $props();
  type Candidate = {
    id: number;
    display_name: string;
    area: string | null;
    score: number | null;
    reason: string | null;
    ats_kind: string | null;
    board_url: string | null;
    website: string | null;
    evidence: string[];
    decision: string;
  };
  type Rate = {
    key: string;
    applications: number;
    responses: number;
    response_rate: number;
    advanced: number;
    advance_rate: number;
    offers: number;
    open_count: number;
  };
  type Proposal = {
    event_id: number;
    company: string;
    title: string;
    current_status: string;
    to_status: string;
    occurred_at: string;
    evidence: string | null;
  };
  type Mail = {
    client_present: boolean;
    token_present: boolean;
    ready: boolean;
    scope: string;
    last_check: {
      started_at: string;
      status: string;
      fetched: number;
      proposed: number;
      error: string | null;
    } | null;
    proposals: Proposal[];
  };
  type Estimate = {
    estimate_id: string;
    model: string;
    cap_usd: number;
    to_send: number;
    cached: number;
    rules: number;
    now: { usd: number; input_tokens: number; output_tokens: number };
    batch: { usd: number; input_tokens: number; output_tokens: number };
  };
  type PendingBatch = {
    run_id: number;
    batch_id: string;
    sent: number;
    estimate_usd: number;
  };
  type FinderRun = {
    started_at: string;
    proposed: number;
    sources: { name: string; status: string; found: number; failed: boolean }[];
  };
  let loading = $state(true);
  let busy = $state(false);
  let error = $state("");
  let notice = $state("");
  let task = $state<TaskRecord | null>(null);
  let candidates = $state<Candidate[]>([]);
  let counts = $state<Record<string, number>>({});
  let watchlist = $state<{ name: string; tracks: string[] }[]>([]);
  let lastFinderRun = $state<FinderRun | null>(null);
  let decision = $state("pending");
  let selected = $state(0);
  let cap = $state(15);
  let rates = $state<Record<string, Rate[]>>({});
  let summary = $state<Summary | null>(null);
  let showTables = $state(false);
  let mail = $state<Mail | null>(null);
  let days = $state(30);
  let model = $state("");
  /** triage.yaml first_pass.model: ranks every job before `model` re-ranks the shortlist. */
  let firstPass = $state<string | null>(null);
  /** Only provider anthropic sends Message Batches. */
  let batches = $state(true);
  let configuredCap = $state(0);
  let approvedCap = $state(0);
  let tracks = $state<string[]>([]);
  let track = $state("");
  let limit = $state(50);
  let pending = $state<PendingBatch[]>([]);
  let estimate = $state<Estimate | null>(null);
  let confirmation = $state<{
    title: string;
    description: string;
    action: () => Promise<void>;
  } | null>(null);
  const running = $derived(busy || task?.status === "running");
  const titles = {
    finder: "Find companies",
    reports: "Reports",
    mail: "Email updates",
    triage: "Rank jobs",
  };
  /** An ISO time as "Nov 30, 3:15 PM"; anything unparsable as it came. */
  const when = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };

  async function load() {
    loading = true;
    error = "";
    try {
      if (section === "finder") {
        const data = await api<{
          candidates: Candidate[];
          counts: Record<string, number>;
          watchlist: typeof watchlist;
          last_run: FinderRun | null;
        }>(`/finder?decision=${decision}`);
        candidates = data.candidates;
        counts = data.counts;
        watchlist = data.watchlist;
        lastFinderRun = data.last_run;
        selected = Math.min(selected, Math.max(0, candidates.length - 1));
      } else if (section === "reports") {
        const report = await api<{ sections: Record<string, Rate[]>; summary: Summary }>("/reports");
        rates = report.sections;
        summary = report.summary;
      } else if (section === "mail") {
        mail = await api<Mail>("/mail");
      } else {
        const data = await api<{
          model: string;
          cap_usd: number;
          first_pass: string | null;
          batches: boolean;
          tracks: string[];
          pending: PendingBatch[];
        }>("/triage");
        model = data.model;
        firstPass = data.first_pass;
        batches = data.batches;
        configuredCap = data.cap_usd;
        tracks = data.tracks;
        pending = data.pending;
        if (!estimate) approvedCap = configuredCap;
      }
    } catch (cause) {
      error =
        cause instanceof Error ? cause.message : "Unable to load insights.";
    } finally {
      loading = false;
    }
  }

  async function request(path: string, body: Record<string, unknown> = {}) {
    busy = true;
    error = "";
    notice = "";
    try {
      const result = await api<{ task?: TaskRecord }>(path, body);
      if (result.task) {
        task = result.task;
        if (task.status !== "running") await complete(task);
      } else {
        notice = "Decision saved.";
        await load();
      }
    } catch (cause) {
      error =
        cause instanceof Error ? cause.message : "Action could not complete.";
    } finally {
      busy = false;
    }
  }

  function confirm(
    title: string,
    description: string,
    action: () => Promise<void>,
  ) {
    if (!running) confirmation = { title, description, action };
  }
  async function accept() {
    const action = confirmation?.action;
    confirmation = null;
    if (action) await action();
  }
  function cancelFocus(node: HTMLButtonElement) {
    node.focus();
  }

  async function complete(completed: TaskRecord) {
    task = completed;
    if (section === "triage" && completed.status === "completed") {
      const result = completed.result as Partial<Estimate> | null;
      if (result?.estimate_id) {
        estimate = result as Estimate;
        approvedCap = estimate.cap_usd;
      }
    }
    await load();
  }

  function decide(candidate: Candidate, action: "approve" | "reject") {
    confirm(
      `${action === "approve" ? "Approve" : "Reject"} ${candidate.display_name}?`,
      action === "approve"
        ? "Adds it to your watchlist for future discovery."
        : "It won't be proposed again.",
      () => request(`/finder/${candidate.id}/${action}`, { confirm: true }),
    );
  }
  function propose(proposal: Proposal, action: "confirm" | "reject") {
    confirm(
      action === "confirm"
        ? `Confirm ${proposal.to_status}?`
        : "Reject mail proposal?",
      `${proposal.company} — ${proposal.title}. ${action === "confirm" ? `${proposal.current_status} → ${proposal.to_status}.` : "The current status stays."}`,
      () =>
        request(`/mail/proposals/${proposal.event_id}/${action}`, {
          confirm: true,
        }),
    );
  }
  function runTriage(mode: "now" | "batch" | "rules" | "collect") {
    const paid = mode === "now" || mode === "batch";
    if (paid && !estimate) return;
    confirm(
      paid
        ? `Approve ${mode} triage spending?`
        : mode === "rules"
          ? "Apply free rules tiers?"
          : "Collect pending batches?",
      paid
        ? `Sends redacted resume context and job descriptions to ${estimate?.model}. Hard cap $${approvedCap.toFixed(2)}.${mode === "batch" ? " Results can take 24 hours." : ""}`
        : mode === "rules"
          ? "Recalculates rule-based tiers. Manual tiers stay. Free."
          : "Fetches finished batches. Sends no new requests.",
      async () => {
        await request("/triage/run", {
          confirm: true,
          mode,
          ...(paid
            ? { estimate_id: estimate?.estimate_id, cap_usd: approvedCap }
            : {}),
        });
        if (paid) estimate = null;
      },
    );
  }
  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      target.closest(
        "input,textarea,select,button,a,summary,dialog,[role=dialog],[contenteditable]:not([contenteditable=false])",
      )
    )
      return;
    if (confirmation) {
      if (event.key === "Escape") {
        event.preventDefault();
        confirmation = null;
      }
      return;
    }
    if (running || loading) return;
    if (event.key === "u" || (event.key === "r" && section !== "finder")) {
      event.preventDefault();
      void load();
    }
    if (section === "finder") {
      if (event.key === "j" || event.key === "ArrowDown") {
        event.preventDefault();
        selected = Math.min(candidates.length - 1, selected + 1);
      }
      if (event.key === "k" || event.key === "ArrowUp") {
        event.preventDefault();
        selected = Math.max(0, selected - 1);
      }
      const candidate = candidates[selected];
      if (
        candidate?.decision === "pending" &&
        ["a", "Enter", "r", "x"].includes(event.key)
      ) {
        event.preventDefault();
        decide(
          candidate,
          ["a", "Enter"].includes(event.key) ? "approve" : "reject",
        );
      }
      if (event.key === "R" && !demo) {
        event.preventDefault();
        confirm(
          "Run company finder?",
          "Fetch public sources and store proposals without changing the watchlist.",
          () => request("/finder/run", { confirm: true, cap }),
        );
      }
    }
  }
  $effect(() => {
    void section;
    untrack(() => {
      task = null;
      estimate = null;
      confirmation = null;
      notice = "";
      void load();
    });
  });
</script>

<svelte:window onkeydown={keydown} />
<section class="panel insights" aria-labelledby="insights-title">
  <header class="panel-heading">
    <div>
      <h2 id="insights-title">{titles[section]}</h2>
    </div>
    <OverflowMenu label="More actions" items={[{ label: "Refresh", kbd: section === "finder" ? "u" : "r", disabled: loading || running, onselect: () => void load() }]} />
  </header>
  <div class="body">
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    <TaskStatus {task} oncomplete={complete} />
    {#if loading}<Loader label="Loading insights…" />{/if}

    {#if section === "finder"}
      <form
        class="controls calm"
        onsubmit={(event) => {
          event.preventDefault();
          confirm(
            "Run company finder?",
            "Fetches public sources and stores proposals. Your watchlist is unchanged.",
            () => request("/finder/run", { confirm: true, cap }),
          );
        }}
      >
        <Select label="Decision" kind="segments" value={decision} onchange={(next) => { decision = next; void load(); }}
          options={[{ value: "pending", label: "Pending", count: counts.pending ?? 0 }, { value: "approved", label: "Approved", count: counts.approved ?? 0 },
            { value: "rejected", label: "Rejected", count: counts.rejected ?? 0 }]} />
        <span class="spacer"></span>
        <label class="calm-inline"
          >Up to <input
            type="number"
            min="0"
            max="1000"
            bind:value={cap}
            required
            aria-label="Proposal cap"
          /> companies</label
        >
        <button class="button primary" disabled={demo || running}
          >Find companies</button
        >
      </form>
      {#if lastFinderRun}<details>
          <summary
            >Last run {when(lastFinderRun.started_at)} · {lastFinderRun.proposed}
            proposed</summary
          >
          <ul>
            {#each lastFinderRun.sources as source}<li>
                {source.name}: {source.status} · {source.found} found{source.failed
                  ? " · Source could not complete."
                  : ""}
              </li>{/each}
          </ul>
        </details>{/if}
      {#if !loading && candidates.length === 0}<p class="empty-state">
          No {decision} company proposals.
        </p>{/if}
      <div class="cards">
        {#each candidates as candidate, index (candidate.id)}
          <article class:selected={index === selected}>
            <button
              class="candidate-title"
              onclick={() => (selected = index)}
              aria-pressed={index === selected}>{candidate.display_name}</button
            >
            <div class="badges">
              <span class="badge">{candidate.area ?? "Unclassified"}</span><span
                class="badge">Score {candidate.score ?? "—"}</span
              ><span class="badge"
                >{candidate.ats_kind ?? "No supported board"}</span
              >
            </div>
            <p>{candidate.reason ?? "No reason recorded."}</p>
            <ul>
              {#each candidate.evidence as line}<li>{line}</li>{/each}
            </ul>
            <div class="controls">
              {#if candidate.board_url && safeUrl(candidate.board_url)}<a
                  class="button"
                  href={safeUrl(candidate.board_url)}
                  target="_blank"
                  rel="noreferrer">Review board</a
                >{/if}
              {#if candidate.website && safeUrl(candidate.website)}<a
                  class="button"
                  href={safeUrl(candidate.website)}
                  target="_blank"
                  rel="noreferrer">Website</a
                >{/if}
              {#if candidate.decision === "pending"}<button
                  class="button primary"
                  disabled={running}
                  onclick={() => decide(candidate, "approve")}
                  >Add to watchlist</button
                ><button
                  class="button"
                  disabled={running}
                  onclick={() => decide(candidate, "reject")}>Reject</button
                >{/if}
            </div>
          </article>
        {/each}
      </div>
      <details>
        <summary>Watchlist ({watchlist.length} companies)</summary>
        <ul>
          {#each watchlist as company}<li>
              {company.name}{company.tracks.length
                ? ` — ${company.tracks.join(", ")}`
                : ""}
            </li>{/each}
        </ul>
      </details>
    {:else if section === "reports"}
      {#if summary}<ReportSummary {summary} {rates} tables={showTables} ontables={() => (showTables = !showTables)} />{/if}
      <div class="controls">
        <a
          class="button primary"
          href="/api/reports/export?format=json&dataset=all"
          download onclick={followApiLink}>Download all JSON</a
        ><a
          class="button"
          href="/api/reports/export?format=csv&dataset=all"
          download onclick={followApiLink}>Download all CSV (ZIP)</a
        >
        <OverflowMenu label="More exports" placement="bottom-start" items={(["jobs", "applications", "status_events"] as const).flatMap((dataset) => (["csv", "json"] as const).map((format) => ({
          label: `${dataset.replaceAll("_", " ")} ${format.toUpperCase()}`,
          onselect: () => void downloadApi(`/reports/export?format=${format}&dataset=${dataset}`),
        })))} />
      </div>
      <div id="report-tables" hidden={!showTables}>
      {#each Object.entries(rates) as [name, rows]}
        <section aria-label={`Response rates by ${name}`}>
          <h3>By {name}</h3>
          {#if rows.length === 0}<p class="empty-state">
              No applications yet.
            </p>{:else}<div class="table-scroll">
              <table>
                <thead
                  ><tr
                    ><th scope="col">{name}</th><th scope="col">Applied</th><th
                      scope="col">Heard back</th
                    ><th scope="col">Response rate</th><th scope="col">OA+</th
                    ><th scope="col">OA+ rate</th><th scope="col">Offers</th><th
                      scope="col">Open</th
                    ></tr
                  ></thead
                ><tbody
                  >{#each rows as row}<tr
                      ><th scope="row">{row.key}</th><td>{row.applications}</td
                      ><td>{row.responses}</td><td
                        >{(row.response_rate * 100).toFixed(0)}%</td
                      ><td>{row.advanced}</td><td
                        >{(row.advance_rate * 100).toFixed(0)}%</td
                      ><td>{row.offers}</td><td>{row.open_count}</td></tr
                    >{/each}</tbody
                >
              </table>
            </div>{/if}
        </section>
      {/each}
      </div>
    {:else if section === "mail"}
      {#if mail}
        {#if !mail.client_present}<details>
            <summary>Set up Gmail (one time)</summary>
            <ol>
              <li>In Google Cloud, make a project and turn on the Gmail API.</li>
              <li>On the consent screen, add yourself as a test user.</li>
              <li>
                Make a “Desktop app” client and save its file as
                <code>config/gmail_client.json</code>.
              </li>
              <li>Come back and choose Connect Gmail.</li>
            </ol>
          </details>{/if}
        <div class="controls">
          <button
            class="button"
            disabled={demo || running || !mail.client_present}
            onclick={() =>
              confirm(
                "Authorize read-only Gmail access?",
                "Opens Google's consent page. You grant read-only access yourself.",
                () => request("/mail/auth", { confirm: true }),
              )}>{mail.token_present ? "Reconnect Gmail" : "Connect Gmail"}</button
          >
        </div>
        <form
          class="controls"
          onsubmit={(event) => {
            event.preventDefault();
            confirm(
              "Read recruiting mail?",
              `Reads up to 200 messages from the last ${days} days. You confirm every change.`,
              () => request("/mail/check", { confirm: true, days }),
            );
          }}
        >
          <label
            >Days to look back<input
              type="number"
              min="1"
              max="3650"
              required
              bind:value={days}
            /></label
          ><button
            class="button primary"
            disabled={demo || running || !mail.ready}>Check Gmail</button
          >
        </form>
        {#if mail.last_check}<p class="muted" title={`${mail.last_check.status} · ${mail.last_check.fetched} new messages · ${mail.last_check.proposed} proposals`}>
            Checked {when(mail.last_check.started_at)}
          </p>
          {#if mail.last_check.error}<p class="error-banner">
              {mail.last_check.error}
            </p>{/if}{/if}
        <h3>Status proposals</h3>
        {#if mail.proposals.length === 0}<p class="empty-state">
            No proposals waiting.
          </p>{/if}
        <div class="cards">
          {#each mail.proposals as proposal (proposal.event_id)}<article>
              <h3>{proposal.company} — {proposal.title}</h3>
              <p>
                <span class="badge">{proposal.current_status}</span> →
                <span class="badge">{proposal.to_status}</span>
                · {when(proposal.occurred_at)}
              </p>
              <blockquote>
                {proposal.evidence ?? "No evidence recorded."}
              </blockquote>
              <div class="controls">
                <button
                  class="button primary"
                  disabled={running}
                  onclick={() => propose(proposal, "confirm")}
                  >Confirm</button
                ><button
                  class="button"
                  disabled={running}
                  onclick={() => propose(proposal, "reject")}
                  >Reject</button
                >
              </div>
            </article>{/each}
        </div>
      {/if}
    {:else}
      <!-- One row of same-height controls; the model and its limit are a quiet note after them. -->
      <form
        class="triage-row"
        aria-label="Sort jobs with AI"
        onsubmit={(event) => {
          event.preventDefault();
          estimate = null;
          void request("/triage/estimate", { track: track || null, limit });
        }}
      >
        <Select label="Track" kind="list" options={[{ value: "", label: "All tracks" }, ...tracks.map((name) => ({ value: name, label: name }))]}
          bind:value={track} onchange={() => (estimate = null)} />
        <label class="inline-field"
          >Jobs to send<input
            type="number"
            min="1"
            max="1000"
            required
            bind:value={limit}
            oninput={() => (estimate = null)}
          /></label
        >
        <button class="button primary" disabled={running}>See the price</button>
        <button class="button" type="button" disabled={running} onclick={() => runTriage("rules")}>Sort with free rules</button>
        <span class="triage-meta" title={firstPass ? "First pass, then the shortlist's model, and the spending limit" : "AI model and its spending limit"}>{firstPass ? `${firstPass}, then ` : ""}{model || "Loading…"} · up to ${configuredCap.toFixed(2)}</span>
      </form>
      {#if estimate}<article class="estimate">
          <h3>Review estimate</h3>
          <p>
            {estimate.to_send} jobs to send · {estimate.cached} cached answers · {estimate.rules}
            free rule updates
          </p>
          <dl>
            <div>
              <dt>Now</dt>
              <dd>
                Up to ${estimate.now.usd.toFixed(4)} · {estimate.now.input_tokens.toLocaleString()}
                input / {estimate.now.output_tokens.toLocaleString()} output tokens
              </dd>
            </div>
            <div>
              <dt>Batch</dt>
              <dd>
                Up to ${estimate.batch.usd.toFixed(4)} · {estimate.batch.input_tokens.toLocaleString()}
                input / {estimate.batch.output_tokens.toLocaleString()} output tokens
              </dd>
            </div>
          </dl>
          <p class="muted">Stops before your cap. Expires in 30 minutes.</p>
          <label
            >Your maximum spend (USD)<input
              type="number"
              min="0.0001"
              step="any"
              max={estimate.cap_usd}
              bind:value={approvedCap}
            /></label
          >
          <div class="controls">
            <button
              class="button primary"
              disabled={demo ||
                running ||
                !Number.isFinite(approvedCap) ||
                approvedCap <= 0 ||
                approvedCap > estimate.cap_usd}
              onclick={() => runTriage("now")}>Run now</button
            >{#if batches}<button
              class="button"
              disabled={demo ||
                running ||
                !Number.isFinite(approvedCap) ||
                approvedCap <= 0 ||
                approvedCap > estimate.cap_usd}
              onclick={() => runTriage("batch")}>Run as batch</button
            >{/if}
          </div>
        </article>{/if}
      <div class="batches">
        {#if pending.length}<span class="triage-meta">{pending.length} {pending.length === 1 ? "batch" : "batches"} waiting</span>{/if}
        {#if pending.length}<button
            class="button"
            disabled={demo || running}
            onclick={() => runTriage("collect")}>Collect results</button
          >{/if}
      </div>
      {#if pending.length}<ul class="batch-list">
          {#each pending as batch}<li>
              {batch.batch_id} · {batch.sent} jobs · estimated ${batch.estimate_usd.toFixed(4)}
            </li>{/each}
        </ul>{/if}
    {/if}
  </div>
</section>

{#if confirmation}
  <div class="modal-backdrop" role="presentation">
    <div
      class="confirm-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="insight-confirm-title"
      tabindex="-1"
      onkeydown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          confirmation = null;
        }
        if (event.key === "Tab") {
          const buttons =
            event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <h2 id="insight-confirm-title">{confirmation.title}</h2>
      <p>{confirmation.description}</p>
      <div class="controls">
        <button
          class="button"
          use:cancelFocus
          onclick={() => (confirmation = null)}>Cancel</button
        ><button class="button primary" onclick={accept}>Confirm</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .insights {
    min-width: 0;
  }
  .panel-heading,
  .controls,
  .badges {
    display: flex;
    gap: 0.7rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .panel-heading {
    justify-content: space-between;
  }
  .body {
    padding: 1.25rem;
    display: grid;
    gap: 1.2rem;
  }
  #report-tables > section {
    min-width: 0;
  }
  #report-tables:not([hidden]) {
    display: grid;
    gap: 1.2rem;
  }
  h2,
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 1rem;
  }
  p,
  li,
  blockquote,
  dd {
    overflow-wrap: anywhere;
  }
  .controls .spacer {
    flex: 1 1 auto;
  }
  .controls {
    align-items: center;
  }
  label {
    display: grid;
    gap: 0.35rem;
    font-size: 0.85rem;
  }
  input {
    max-width: 100%;
    padding: 0.6rem;
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--border);
    border-radius: 0.45rem;
  }
  /* Job ranking: one card-like row, every control the shared control height on one centre line. */
  .triage-row,
  .batches {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .triage-row {
    padding: 12px 14px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-panel);
  }
  .inline-field {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .inline-field input {
    box-sizing: border-box;
    width: 76px;
    height: var(--control-h);
    padding: 0 10px;
    border-radius: var(--r-control);
    font-size: var(--fs-control);
  }
  .triage-meta {
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .triage-row .triage-meta {
    margin-left: auto;
  }
  .batch-list {
    margin: 0;
    padding-left: 1.2rem;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .cards {
    display: grid;
    gap: 1rem;
  }
  article {
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: 0.7rem;
    display: grid;
    gap: 0.8rem;
    min-width: 0;
  }
  article.selected {
    border-color: var(--accent);
  }
  .candidate-title {
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    font-weight: 650;
    text-align: left;
    padding: 0.2rem 0;
    cursor: pointer;
  }
  .table-scroll {
    overflow: auto;
    margin-top: 0.7rem;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.9rem;
  }
  th,
  td {
    padding: 0.75rem;
    text-align: left;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  dl {
    margin: 0;
    display: grid;
    gap: 0.7rem;
  }
  dt {
    font-weight: 600;
  }
  dd {
    margin: 0.25rem 0 0;
  }
  blockquote {
    margin: 0;
    padding: 0.6rem 1rem;
    border-left: 3px solid var(--border);
  }
  summary {
    cursor: pointer;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.5);
    display: grid;
    place-items: center;
    z-index: 100;
    padding: 1rem;
  }
  .confirm-dialog {
    width: min(34rem, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 1.5rem;
    border-radius: 1rem;
    background: var(--surface);
    color: var(--ink);
    display: grid;
    gap: 1rem;
    box-shadow: 0 1rem 4rem rgb(0 0 0 / 0.2);
  }
  @media (max-width: 600px) {
    .body {
      padding: 1rem;
    }
    .controls > label {
      width: 100%;
    }
    th,
    td {
      padding: 0.5rem;
    }
  }
</style>
