<!-- Import and sync: ICS and CSV files, and Google Calendar with its reviewed requests. Mounted with the calendar so a running Google task keeps polling (and
     refreshing the calendar) while another section is open; the panels render only when `visible`. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { api, type TaskRecord } from "../api";
  import GoogleConflict, { type ConflictEvent } from "../GoogleConflict.svelte";
  import { currentTheme, THEME_EVENT } from "../themes";
  import { getTheme } from "../themes/catalog";
  import Select from "../ui/Select.svelte";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import { addDays } from "./dates";
  import { blockText } from "./palette";
  import type { Cal, CalendarEvent } from "./types";

  type Painted = Pick<CalendarEvent, "calendar_id" | "subject_id" | "color">;
  let { visible, active, demo, tz, anchor, paint, run, load, onerror, onnotice, onundo }: {
    visible: boolean;
    /** The calendar is the active pane: Escape closes a pending operation review only then. */
    active: boolean;
    demo: boolean;
    tz: string;
    anchor: string;
    paint: (item: Painted) => string;
    /** The calendar's save wrapper: clears the error and notice, counts pending work, reports failures. */
    run: (work: () => Promise<unknown>) => Promise<unknown>;
    load: () => Promise<void>;
    onerror: (message: string) => void;
    onnotice: (message: string) => void;
    onundo: (id: number | null) => void;
  } = $props();
  const pane = useWorkspaceContext();
  type GoogleStatus = {
    client_present: boolean;
    authorized: boolean;
    tasks_authorized: boolean;
    steps: string[];
    selected: Cal[];
    notice: string;
    limits: string[];
    public_operations: Record<string, string[]>;
    calendar_conflicts: {
      calendar_id: string;
      local: {
        name: string;
        timezone: string;
        color: string;
        revision: number;
      };
      remote: { values: { name: string; timezone: string; color: string } };
    }[];
    capabilities: {
      google: string[];
      account_dependent: string[];
      unsupported: Record<string, string>;
    };
  };
  type Preview = {
    row?: number;
    event?: Record<string, unknown>;
    exceptions?: unknown[];
    duplicate?: boolean;
    error?: string;
    selected?: boolean;
  };
  let importRows = $state<Preview[]>([]);
  let importNotice = $state("");
  /** The previewed file's name, shown beside the import buttons until the preview is confirmed or cancelled. */
  let importName = $state("");
  let icsInput = $state<HTMLInputElement>();
  let csvInput = $state<HTMLInputElement>();
  let clientInput = $state<HTMLInputElement>();
  let googleStatus = $state<GoogleStatus | null>(null);
  let googleResult = $state<unknown>(null);
  let googleTask = $state<TaskRecord | null>(null);
  let linked = $state<string[]>([]);
  let includeTasks = $state(false);
  let syncDirection = $state("pull");
  let sendUpdates = $state("none");
  let syncApproved = $state(false);
  /** A proposed Google write (kitty effects kernel): approving sends back exactly this id and digest. */
  type ProposedEffect = { id: string; digest: string; expires_at: string };
  type SyncPreview = {
    calendars: Record<string, unknown>[];
    events: Record<string, unknown>[];
    effect: ProposedEffect;
  };
  let syncPreview = $state<SyncPreview | null>(null);
  let pendingGoogle = $state<{
    resource?: string;
    action?: string;
    calendar_id?: string;
    id?: string;
  }>({});
  let pendingPath = $state("");
  let remoteCalendars = $state<Record<string, unknown>[]>([]);
  let googleConflicts = $state<
    {
      id: number;
      local_revision: number;
      local: CalendarEvent & { deleted?: boolean };
      remote: ConflictEvent | null;
    }[]
  >([]);
  let resource = $state("calendarList");
  let action = $state("list");
  let remoteCalendarId = $state("primary");
  let remoteId = $state("");
  let remoteEtag = $state("");
  let remoteData = $state("{}");
  let remoteParams = $state("{}");
  let meet = $state(false);
  let notifySharing = $state(false);
  let webhookConfirmed = $state(false);
  type OperationReview = {
    resource: string;
    action: string;
    method: string;
    url: string;
    params: Record<string, unknown>;
    body: unknown;
    if_match: string | null;
    current: Record<string, unknown> | null;
    recipients: string[];
    items: Record<string, unknown>[];
    notes: string[];
    effect: ProposedEffect;
  };
  let operationRequest = $state<Record<string, unknown> | null>(null);
  let operationReview = $state<OperationReview | null>(null);
  let operationApproved = $state(false);
  let clearConfirmed = $state(false);
  const resourceActions: Record<string, string[]> = $derived(
    googleStatus?.public_operations || {
      calendarList: ["list", "get", "create", "update", "delete"],
      calendars: ["get", "create", "update", "delete"],
      events: [
        "list",
        "get",
        "create",
        "update",
        "delete",
        "rsvp",
        "instances",
      ],
      colors: ["list", "get"],
      settings: ["list", "get"],
      acl: ["list", "get", "create", "update", "delete"],
      freebusy: ["freebusy"],
      tasklists: ["list", "get", "create", "update", "delete"],
      tasks: ["list", "get", "create", "update", "delete"],
    },
  );
  const actionLabels: Record<string, string> = {
    list: "List resources",
    get: "Read resource + ETag",
    create: "Create resource",
    update: "Patch selected fields",
    replace: "Replace full resource (PUT)",
    delete: "Delete resource",
    rsvp: "Update reviewed RSVP responses",
    instances: "List recurring instances",
    freebusy: "Check provider availability",
    move: "Move event/task (explicit source & target)",
    import: "Import a private event copy (iCalUID)",
    quickAdd: "Create event from Google-parsed text",
    watch: "Register a public HTTPS change channel",
    clear: "Clear primary events / completed tasks",
    stop: "Stop a registered change channel",
  };
  async function exportFile() {
    await run(async () => {
      const result = await api<{ content: string; filename: string }>(
        "/calendar/export",
      );
      const url = URL.createObjectURL(
        new Blob([result.content], { type: "text/calendar" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
    });
  }
  async function importFile(input: HTMLInputElement, format: string) {
    const file = input.files?.[0];
    if (!file) return;
    await run(async () => {
      const result = await api<{ items: Preview[]; notice: string }>(
        "/calendar/import/preview",
        { content: await file.text(), format, timezone: tz },
      );
      importRows = result.items.map((v) => ({
        ...v,
        selected: !!v.event && !v.duplicate && !v.error,
      }));
      importNotice = result.notice;
      importName = file.name;
    });
    input.value = "";
  }
  function clearImport() {
    importRows = [];
    importName = "";
  }
  async function applyImport() {
    await run(async () => {
      const result = await api<{
        created: string[];
        duplicates: string[];
        undo_ids: number[];
      }>("/calendar/import", {
        confirmed: true,
        items: importRows.filter((v) => v.selected),
      });
      onnotice(`Imported ${result.created.length}.${result.duplicates.length ? ` ${result.duplicates.length} were already here.` : ""}`);
      onundo(result.undo_ids.at(-1) || null);
      clearImport();
      await load();
    });
  }
  async function refreshSources() {
    await run(async () => {
      const result = await api<{ changed: number; review_errors: unknown[] }>(
        "/calendar/import-jobs",
        {},
      );
      onnotice(`${result.changed} linked dates changed.${result.review_errors.length ? ` ${result.review_errors.length} need a look below.` : ""}`);
      if (result.review_errors.length) googleResult = result.review_errors;
      await load();
    });
  }
  async function loadGoogle() {
    await run(async () => {
      googleStatus = await api<GoogleStatus>("/calendar/google/status");
      googleConflicts = (
        await api<{ items: typeof googleConflicts }>(
          "/calendar/google/conflicts",
        )
      ).items;
      linked = googleStatus.selected.map((c) => c.id);
    });
  }
  async function googleWork(path: string, body: unknown) {
    pendingGoogle =
      body && typeof body === "object" ? (body as typeof pendingGoogle) : {};
    pendingPath = path;
    await run(async () => {
      const result = await api<{ task: TaskRecord }>(path, body);
      googleTask = result.task;
      syncApproved = false;
      syncPreview = null;
      googleResult = null;
    });
  }
  /** A sync request; a push approves the frozen preview's proposal by its id and digest (single use). */
  function syncRequest(full = false) {
    return {
      calendar_ids: linked,
      direction: syncDirection,
      send_updates: sendUpdates,
      confirmed: true,
      external_approved: syncApproved,
      ...(syncDirection === "both" && syncPreview
        ? { effect_id: syncPreview.effect.id, digest: syncPreview.effect.digest }
        : {}),
      ...(full ? { full: true } : {}),
    };
  }
  async function pollTask() {
    if (!googleTask || googleTask.status !== "running") return;
    await run(async () => {
      const result = await api<TaskRecord>(`/tasks/${googleTask!.id}`);
      googleTask = result;
      if (
        result.status === "completed" &&
        pendingPath === "/calendar/google/operation/preview"
      ) {
        operationReview = result.result as OperationReview;
        operationApproved = false;
        clearConfirmed = false;
      } else if (result.status === "completed") {
        googleResult = result.result;
        const items = (result.result as { items?: Record<string, unknown>[] })
          ?.items;
        if (
          pendingGoogle.resource === "calendarList" &&
          pendingGoogle.action === "list" &&
          items
        )
          remoteCalendars = items;
        await loadGoogle();
        await load();
      }
      if (result.status === "failed")
        onerror(result.error || "Google operation failed");
    });
  }
  async function uploadClient(input: HTMLInputElement) {
    if (!input.files?.[0]) return;
    await run(async () => {
      await api("/calendar/google/client", {
        confirmed: true,
        client: await input.files![0].text(),
      });
      await loadGoogle();
    });
    input.value = "";
  }
  const disconnect = (revoke: boolean) => run(async () => {
    if (!window.confirm(revoke ? "Take back rika!'s access at Google and forget it here?" : "Forget the Google connection here? Your events stay.")) return;
    await api("/calendar/google/disconnect", { confirmed: true, revoke });
    await loadGoogle();
  });
  const unlink = (c: Cal) => run(async () => {
    if (!window.confirm(`Unlink ${c.name}? Its events stay here and at Google.`)) return;
    await api("/calendar/google/unselect", { calendar_id: c.id, revision: c.revision, confirmed: true });
    await loadGoogle();
    await load();
  });
  /** Every pending write, deleted events included, and who Google may email. */
  const previewSync = () => run(async () => {
    syncPreview = await api<SyncPreview>("/calendar/google/preview", { calendar_ids: linked, send_updates: sendUpdates });
    syncApproved = false;
  });
  function template() {
    const allowed = resourceActions[resource];
    if (!allowed.includes(action)) action = allowed[0];
    meet = false;
    notifySharing = false;
    if (resource === "calendars" && !remoteId) remoteId = "primary";
    if (resource === "settings" && action === "get" && !remoteId)
      remoteId = "timezone";
    if (resource === "tasks" && remoteCalendarId === "primary")
      remoteCalendarId = "@default";
    const values: Record<string, unknown> = {
      calendarList:
        action === "create"
          ? { id: "calendar-id@example.com" }
          : action === "update"
            ? { selected: true }
            : {},
      calendars:
        action === "create" || action === "update"
          ? { summary: "My calendar", timeZone: tz }
          : {},
      events:
        action === "create" || action === "import"
          ? {
              summary: "New event",
              start: { date: anchor },
              end: { date: addDays(anchor, 1) },
              ...(action === "import"
                ? {
                    iCalUID: `${crypto.randomUUID()}@kitty.local`,
                    eventType: "default",
                  }
                : {}),
            }
          : action === "rsvp"
            ? {
                attendees: [
                  { email: "you@example.com", responseStatus: "accepted" },
                ],
              }
            : {},
      acl:
        action === "create" || action === "update"
          ? {
              scope: { type: "user", value: "person@example.com" },
              role: "reader",
            }
          : {},
      freebusy: {
        timeMin: new Date().toISOString(),
        timeMax: new Date(Date.now() + 86400000).toISOString(),
        timeZone: tz,
        items: [{ id: "primary" }],
      },
      tasks:
        action === "create"
          ? { title: "New task", due: anchor + "T00:00:00Z" }
          : {},
      tasklists: action === "create" ? { title: "New task list" } : {},
    };
    remoteData = JSON.stringify(values[resource] || {}, null, 2);
    if (action === "watch")
      remoteData = JSON.stringify(
        {
          id: crypto.randomUUID(),
          type: "web_hook",
          address: "",
          params: { ttl: "604800" },
        },
        null,
        2,
      );
    if (resource === "events" && action === "quickAdd") {
      remoteData = JSON.stringify(
        { text: `Study block on ${anchor} from 9am to 10am` },
        null,
        2,
      );
      sendUpdates = "none";
    }
    if (resource === "channels")
      remoteData = JSON.stringify({ id: "", resourceId: "" }, null, 2);
    remoteParams = JSON.stringify(
      action === "move"
        ? resource === "events"
          ? { destination: "" }
          : { destinationTasklist: remoteCalendarId }
        : {},
      null,
      2,
    );
    operationRequest = null;
    operationReview = null;
    operationApproved = false;
    clearConfirmed = false;
    webhookConfirmed = false;
  }
  async function reviewOperation() {
    let request: Record<string, unknown>;
    try {
      const data = JSON.parse(remoteData);
      const params = JSON.parse(remoteParams);
      if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        !params ||
        typeof params !== "object" ||
        Array.isArray(params)
      )
        throw new Error("Expected JSON objects");
      if (action === "watch" && !webhookConfirmed)
        throw new Error(
          "Configure and confirm your own public HTTPS receiver before preparing a watch.",
        );
      if (resource === "events" && action === "move" && !params.destination)
        throw new Error(
          "Enter the exact target calendar ID in params.destination.",
        );
      if (
        resource === "events" &&
        action === "quickAdd" &&
        sendUpdates !== "none"
      )
        throw new Error(
          "Safe quick add requires notification policy none; use structured create for reviewed attendees.",
        );
      request = {
        resource,
        action,
        calendar_id: remoteCalendarId,
        id: remoteId,
        etag: remoteEtag || undefined,
        data,
        params: {
          ...params,
          ...(resource === "events" &&
          [
            "create",
            "update",
            "replace",
            "delete",
            "rsvp",
            "move",
            "quickAdd",
          ].includes(action)
            ? { sendUpdates }
            : {}),
        },
        meet,
        notify: notifySharing,
        webhook_confirmed: webhookConfirmed,
      };
    } catch (e) {
      onerror(
        e instanceof SyntaxError
          ? "Resource data and query parameters must be valid JSON objects."
          : e instanceof Error
            ? e.message
            : String(e),
      );
      return;
    }
    operationReview = null;
    operationApproved = false;
    clearConfirmed = false;
    if (["list", "get", "instances", "freebusy"].includes(action)) {
      operationRequest = null;
      await googleWork("/calendar/google/operation", request);
      return;
    }
    operationRequest = request;
    // The server reads the live target and returns the exact frozen request to approve.
    await googleWork("/calendar/google/operation/preview", request);
  }
  async function sendReviewedOperation() {
    if (!operationRequest || !operationReview) return;
    // The server sends the reviewed request only if this proposal is unchanged and unused.
    const body = {
      ...operationRequest,
      effect_id: operationReview.effect.id,
      digest: operationReview.effect.digest,
      confirmed: true,
      external_approved: true,
      clear_confirmed: clearConfirmed,
    };
    operationRequest = null;
    operationReview = null;
    operationApproved = false;
    clearConfirmed = false;
    await googleWork("/calendar/google/operation", body);
  }
  function useGoogleResult() {
    if (
      !googleResult ||
      typeof googleResult !== "object" ||
      Array.isArray(googleResult) ||
      resource !== pendingGoogle.resource
    )
      return;
    const result = googleResult as Record<string, unknown>;
    if (typeof result.id !== "string" || typeof result.etag !== "string")
      return;
    remoteId = result.id;
    remoteEtag = result.etag;
    if (pendingGoogle.calendar_id) remoteCalendarId = pendingGoogle.calendar_id;
    if (resource === "calendars" || resource === "tasklists")
      remoteCalendarId = result.id;
    operationRequest = null;
    operationReview = null;
    operationApproved = false;
    onnotice("ID and ETag filled in.");
  }
  $effect(() => {
    syncDirection;
    sendUpdates;
    linked;
    untrack(() => {
      syncApproved = false;
      syncPreview = null;
    });
  });

  let theme = $state(getTheme(currentTheme()));
  onMount(() => {
    void loadGoogle();
    const timer = setInterval(() => void pollTask(), 1200);
    const syncTheme = () => (theme = getTheme(currentTheme()));
    window.addEventListener(THEME_EVENT, syncTheme);
    return () => {
      clearInterval(timer);
      window.removeEventListener(THEME_EVENT, syncTheme);
    };
  });
  const connected = $derived(!!googleStatus?.authorized);
  /** Google takes one request at a time, and none in the demo. */
  const busy = $derived(demo || googleTask?.status === "running");
</script>

<svelte:window onkeydown={(e) => {
  if (active && e.key === "Escape") operationReview = null;
}} />

{#if visible}
  <div class="page">
    <section aria-labelledby={`${pane.id}-imports-title`}>
      <h2 id={`${pane.id}-imports-title`}>Files</h2>
      <!-- The native pickers stay hidden; plain buttons open them and the picked file's name follows. -->
      <input type="file" hidden accept=".ics,text/calendar" bind:this={icsInput} onchange={(e) => importFile(e.currentTarget, "ics")} />
      <input type="file" hidden accept=".csv,text/csv" bind:this={csvInput} onchange={(e) => importFile(e.currentTarget, "csv")} />
      <div class="controls">
        <button type="button" class="button" onclick={() => icsInput?.click()}>Import ICS…</button>
        <button type="button" class="button" title="Columns: title, date; optional job_id, kind, timezone, url, description" onclick={() => csvInput?.click()}>Import CSV…</button>
        <button type="button" class="button" onclick={exportFile}>Export ICS</button>
        <button type="button" class="button" title="Read the dates of linked applications again" onclick={refreshSources}>Refresh linked dates</button>
        {#if importName}<span class="muted">{importName}</span>{/if}
      </div>
      {#if importRows.length}
        <ul class="lines">
          {#each importRows as row}
            <li><label><input type="checkbox" bind:checked={row.selected} disabled={!!row.error || !!row.duplicate} />
              <span class="grow">{row.event?.title || row.error}{#if row.duplicate}<small>Already here</small>{/if}</span>
              <small>{[row.event?.start, row.event?.end].filter(Boolean).join(" – ")}</small></label></li>
          {/each}
        </ul>
        {#if importNotice}<p>{importNotice}</p>{/if}
        <div class="controls">
          <button type="button" class="button primary" onclick={applyImport} disabled={!importRows.some((v) => v.selected)}>Import selected</button>
          <button type="button" class="button" onclick={clearImport}>Cancel</button>
        </div>
      {/if}
    </section>

    <section aria-labelledby={`${pane.id}-google-title`}>
      <h2 id={`${pane.id}-google-title`}>Google Calendar</h2>
      {#if googleStatus}
        <p>{demo ? "Off in the demo" : connected ? googleStatus.tasks_authorized ? "Connected, with Tasks" : "Connected" : googleStatus.client_present ? "Ready to connect" : "Not connected"}</p>
        {#if !connected}
          <details>
            <summary>How to set up</summary>
            <ol>{#each googleStatus.steps as step}<li>{step}</li>{/each}</ol>
            {#if googleStatus.notice}<p>{googleStatus.notice}</p>{/if}
            {#each [...Object.values(googleStatus.capabilities.unsupported), ...googleStatus.limits] as limit}<p>{limit}</p>{/each}
          </details>
          <input type="file" hidden accept=".json,application/json" bind:this={clientInput} onchange={(e) => uploadClient(e.currentTarget)} />
          <div class="controls">
            <button type="button" class="button" title="The Desktop app OAuth client from Google Cloud" disabled={demo} onclick={() => clientInput?.click()}>Upload client JSON…</button>
            <button type="button" class="button" disabled={busy || !googleStatus.client_present}
              onclick={() => googleWork("/calendar/google/authorize", { confirmed: true, include_tasks: includeTasks })}>Connect…</button>
            <label><input type="checkbox" bind:checked={includeTasks} disabled={demo} />Include Google Tasks</label>
          </div>
        {:else}
          <div class="controls">
            <button type="button" class="button" disabled={busy} onclick={() => googleWork("/calendar/google/operation", { resource: "calendarList", action: "list" })}>Find calendars</button>
            <button type="button" class="button" title="Forget the connection here; Google keeps the access you gave" disabled={busy} onclick={() => disconnect(false)}>Disconnect</button>
            <button type="button" class="button" title="Also take the access back at Google" disabled={busy} onclick={() => disconnect(true)}>Revoke access</button>
          </div>
        {/if}
      {/if}
      {#if remoteCalendars.length || (connected && googleStatus?.selected.length)}
        <ul class="lines">
          {#each googleStatus?.selected ?? [] as c (c.id)}
            <li><label><input type="checkbox" checked={linked.includes(c.id)}
              onchange={() => (linked = linked.includes(c.id) ? linked.filter((id) => id !== c.id) : [...linked, c.id])} /><span class="grow">{c.name}</span></label>
              <button type="button" class="text-button" aria-label={`Unlink ${c.name}`} disabled={busy} onclick={() => unlink(c)}>Unlink</button></li>
          {/each}
          {#each remoteCalendars.filter((c) => !googleStatus?.selected.some((selected) => selected.google_id === c.id)) as c (c.id)}
            <li><span class="grow">{String(c.summary)}</span>
              <button type="button" class="text-button" aria-label={`Link ${String(c.summary)}`} disabled={busy || !connected}
                onclick={() => googleWork("/calendar/google/select", { google_id: c.id, confirmed: true })}>Link</button></li>
          {/each}
        </ul>
      {/if}
      {#if connected && googleStatus?.selected.length}
        <div class="fields">
          <label>Direction<Select label="Direction" bind:value={syncDirection} options={[{ value: "pull", label: "From Google" }, { value: "both", label: "Both ways" }]} /></label>
          {#if syncDirection === "both"}<label>Email guests<Select label="Email guests" bind:value={sendUpdates}
            options={[{ value: "none", label: "None" }, { value: "all", label: "All" }, { value: "externalOnly", label: "External" }]} /></label>{/if}
        </div>
        {#if syncPreview}<details open><summary>What would change</summary><pre>{JSON.stringify({ calendars: syncPreview.calendars, events: syncPreview.events }, null, 2)}</pre></details>{/if}
        <label><input type="checkbox" bind:checked={syncApproved} disabled={syncDirection === "both" && !syncPreview} />{syncDirection === "both" ? "Approve these changes and emails" : "Approve fetching from Google"}</label>
        <div class="controls">
          {#if syncDirection === "both"}<button type="button" class="button" disabled={busy || !linked.length} onclick={previewSync}>Preview changes</button>{/if}
          <button type="button" class="button" disabled={busy || !linked.length || !syncApproved} onclick={() => googleWork("/calendar/google/sync", syncRequest())}>Sync</button>
          <button type="button" class="button" disabled={busy || !linked.length || !syncApproved} onclick={() => googleWork("/calendar/google/sync", syncRequest(true))}>Sync everything again</button>
        </div>
      {/if}
      {#each googleStatus?.calendar_conflicts || [] as conflict}
        <article class="conflict">
          <h3>{conflict.local.name}: settings differ</h3>
          <ul class="setting-diff" aria-label="Settings that differ">
            {#each [["Name", "name"], ["Time zone", "timezone"], ["Colour", "color"]] as const as [label, key]}
              {#if conflict.local[key] !== conflict.remote.values[key]}<li><span>{label}</span><span>Here: {conflict.local[key]}</span><span>Google: {conflict.remote.values[key]}</span></li>{/if}
            {/each}
          </ul>
          <div class="controls">
            {#each [["local", "Keep these"], ["remote", "Use Google's"]] as [choice, title]}
              <button type="button" class="button" disabled={busy}
                onclick={() => googleWork("/calendar/google/resolve-calendar", { calendar_id: conflict.calendar_id, revision: conflict.local.revision, choice, confirmed: true })}>{title}</button>
            {/each}
          </div>
        </article>
      {/each}
      {#if googleConflicts.length}
        <h3>Changed in both places</h3>
        {#each googleConflicts as c (c.id)}{@const fill = paint(c.local)}<GoogleConflict conflict={c} {fill} ink={blockText(theme, fill)} disabled={busy}
          onresolve={(choice) => void googleWork("/calendar/google/resolve", { id: c.id, revision: c.local.revision, choice, confirmed: true })} />{/each}
      {/if}
      {#if connected}
        <details>
          <summary>Advanced requests</summary>
          <div class="fields">
            <label>Resource<Select kind="list" label="Resource" bind:value={resource} onchange={template}
              options={Object.keys(resourceActions).map((r) => ({ value: r, label: r }))} /></label>
            <label>Action<Select kind="list" label="Action" bind:value={action} onchange={template}
              options={(resourceActions[resource] ?? []).map((a) => ({ value: a, label: actionLabels[a] || a }))} /></label>
            <label>Calendar or task list ID<input bind:value={remoteCalendarId} /></label>
            <label>Item ID<input bind:value={remoteId} /></label>
            <label>ETag<input bind:value={remoteEtag} /></label>
          </div>
          {#if resource === "events" && ["create", "update", "replace", "import"].includes(action)}<label><input type="checkbox" bind:checked={meet} />Add a Google Meet link</label>{/if}
          {#if resource === "acl" && !["list", "get"].includes(action)}<label><input type="checkbox" bind:checked={notifySharing} />Email who it is shared with</label>{/if}
          {#if action === "watch"}<label><input type="checkbox" bind:checked={webhookConfirmed} />I run the HTTPS receiver in data.address</label>{/if}
          {#if resource === "events" && action === "quickAdd"}<p>Google has no dry run for this. It is sent without guests or emails.</p>{/if}
          <label class="stack">Data (JSON)<textarea rows="8" bind:value={remoteData} spellcheck="false"></textarea></label>
          <label class="stack">Query parameters (JSON)<textarea rows="3" bind:value={remoteParams} spellcheck="false"></textarea></label>
          <div class="controls">
            <button type="button" class="button" disabled={busy} onclick={reviewOperation}>{["list", "get", "instances", "freebusy"].includes(action) ? "Read" : "Review the change"}</button>
            <button type="button" class="button" onclick={template}>Fill in an example</button>
            {#if googleResult && typeof googleResult === "object" && !Array.isArray(googleResult) && "etag" in googleResult && pendingGoogle.resource === resource}
              <button type="button" class="button" onclick={useGoogleResult}>Use the returned ID and ETag</button>{/if}
          </div>
          {#if operationReview && operationRequest}<div
            class="review"
            role="group"
            aria-labelledby={`${pane.id}-operation-review-title`}
          >
            <h3 id={`${pane.id}-operation-review-title`}>Exactly what would be sent</h3>
            <dl>
              <dt>Request</dt>
              <dd>
                <code>{operationReview.method} {operationReview.url}</code>
              </dd>
              <dt>Query parameters</dt>
              <dd><code>{JSON.stringify(operationReview.params)}</code></dd>
              <dt>If-Match ETag</dt>
              <dd>
                {operationReview.if_match ||
                  "none (not an ETag-checked change)"}
              </dd>
              <dt>Target</dt>
              <dd>
                {operationReview.current
                  ? JSON.stringify(operationReview.current)
                  : "new resource"}
              </dd>
              <dt>
                Recipients Google may notify ({operationReview.recipients
                  .length})
              </dt>
              <dd>
                {#if operationReview.recipients.length}<ul>
                    {#each operationReview.recipients as email}<li>
                        {email}
                      </li>{/each}
                  </ul>{:else}none listed{/if}
              </dd>
            </dl>
            <p>Body</p>
            <pre>{operationReview.body === null
                ? "(empty body)"
                : JSON.stringify(operationReview.body, null, 2)}</pre>
            {#each operationReview.notes as note}<p>
                {note}
              </p>{/each}
            {#if operationReview.action === "clear"}<p>
                {operationReview.items.length}
                {operationReview.resource === "calendars"
                  ? "events"
                  : "completed tasks"} affected:
              </p>
              {#if operationReview.items.length}<ol class="results">
                  {#each operationReview.items as item}<li>
                      {String(item.summary ?? item.title ?? "(untitled)")} ·
                      <code>{String(item.id)}</code>
                    </li>{/each}
                </ol>
                <label><input type="checkbox" bind:checked={clearConfirmed} />Clear all {operationReview.items.length} items listed above</label
                >{/if}{/if}
            <label
              ><input type="checkbox" bind:checked={operationApproved} />I approve this exact request, its recipients, sharing and any Google emails</label
            ><button type="button" class="button primary"
              disabled={!operationApproved ||
                googleTask?.status === "running" ||
                (operationReview.items.length > 0 && !clearConfirmed)}
              onclick={() => void sendReviewedOperation()}
              >Send reviewed request</button
            >
          </div>{/if}
        </details>
      {/if}
      {#if googleTask}<p role="status">{googleTask.status === "running" ? "Waiting for Google…" : googleTask.status === "failed" ? "Google refused the last request." : "Done."}</p>{/if}
      {#if googleResult}<details><summary>Last result</summary><pre>{JSON.stringify(googleResult, null, 2)}</pre></details>{/if}
    </section>
  </div>
{/if}

<style>
  .page {
    max-width: 760px;
    padding: 20px var(--page-x) 40px;
  }
  section {
    display: grid;
    gap: 14px;
    min-width: 0;
  }
  section + section {
    margin-top: 28px;
    padding-top: 24px;
    border-top: 1px solid var(--hairline);
  }
  h2,
  h3,
  p,
  pre {
    margin: 0;
  }
  p,
  small,
  ol {
    color: var(--muted);
  }
  small {
    margin-left: 8px;
    font-size: var(--fs-label);
  }
  label {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }
  .controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .grow {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .lines {
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--hairline);
    list-style: none;
  }
  .lines li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 42px;
    border-bottom: 1px solid var(--hairline);
  }
  .lines label {
    flex: 1;
    min-height: 42px;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
    gap: 14px;
  }
  .fields label,
  .stack {
    display: grid;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .fields :global(.select-trigger),
  .fields input,
  textarea {
    width: 100%;
  }
  details[open] {
    display: grid;
    gap: 12px;
  }
  details > :not(summary) {
    margin-top: 12px;
  }
  ol {
    padding-left: 1.3em;
  }
  li + li {
    margin-top: 4px;
  }
  .lines li,
  .setting-diff li {
    margin: 0;
  }
  textarea,
  pre {
    font-family: var(--font-code);
    font-size: var(--fs-label);
  }
  pre {
    max-height: 420px;
    padding: 12px;
    overflow: auto;
    border-radius: var(--r-field);
    background: var(--sunk);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .conflict,
  .review {
    display: grid;
    gap: 12px;
    padding: 14px 0;
    border-block: 1px solid var(--hairline);
  }
  .setting-diff {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .setting-diff li {
    display: grid;
    grid-template-columns: 90px 1fr 1fr;
    gap: 12px;
    overflow-wrap: anywhere;
  }
  dl {
    margin: 0;
    overflow-wrap: anywhere;
  }
  dt {
    margin-top: 8px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  dd {
    margin: 2px 0 0;
  }
  @media (max-width: 760px) {
    .page {
      padding-inline: 14px;
    }
  }
</style>
