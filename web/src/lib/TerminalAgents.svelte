<script lang="ts">
  import { api } from "./api";
  import type { Mediation } from "./agents/agents";
  import GuaranteeBadge from "./agents/GuaranteeBadge.svelte";
  import { agentSkills } from "./agentSkills.svelte";
  import { buildStore, setPreferences } from "./build.svelte";
  import Icon from "./Icon.svelte";
  import PageActions from "./PageActions.svelte";
  import Popover from "./ui/Popover.svelte";
  import Select from "./ui/Select.svelte";
  import { usePageMenu } from "./workspaceContext.svelte";

  /**
   * The terminal's agents, from the page's header: New agent opens a coding agent in its own herdr tab, and the
   * ⋯ menu says how an agent started elsewhere joins this session. What a launch has to say is one line under the
   * terminal; the running agents are the terminal's own tabs.
   */
  type AgentInfo = { binary: string | null; session: string; cwd: string; default: string; kinds: string[] };
  type Launch = { name: string; notice?: string; mediation?: Mediation };
  let info = $state<AgentInfo | null>(null);
  let choosing = $state(false);
  let attaching = $state(false);
  let busy = $state(false);
  /** The build's `ui.terminal.coding_agent`, saved when an agent is started. */
  let kind = $state<string>(buildStore.build.ui.terminal.coding_agent);
  let error = $state("");
  let started = $state<Launch | null>(null);
  let copied = $state("");
  /** Skills switched off for the next launch, per kind. */
  let off = $state<Record<string, string[]>>({});

  const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
  const command = $derived(info?.binary ? `${quote(info.binary)} --session ${quote(info.session)}` : "");
  const steps = $derived(info && command ? [
    { label: "Find the workspace", code: `${command} workspace list` },
    { label: "Open a tab for the agent", code: `${command} tab create --workspace <workspace-id> --cwd ${quote(info.cwd)} --label 'My agent' --no-focus` },
    { label: "Teach the agent herdr", code: `${command} --skill` },
    { label: "See this session in another terminal", code: `env -u HERDR_ENV ${command}` },
  ] : []);
  const entry = $derived(agentSkills.kind(kind));
  const names = $derived(entry?.enabled ? entry.skills.map((skill) => skill.name) : []);
  const dropped = $derived(names.filter((name) => off[kind]?.includes(name)));

  usePageMenu(() => [{ label: "Attach another agent…", onselect: attach }]);

  async function load() {
    try {
      info = await api<AgentInfo>("/terminal/agents");
      if (!info.kinds.includes(kind)) kind = info.default;
      error = info.binary ? "" : "The bundled herdr runtime is missing; reinstall rika!";
    } catch (cause) { error = (cause as Error).message; }
  }
  function choose() {
    started = null;
    kind = buildStore.build.ui.terminal.coding_agent;
    void load();
    void agentSkills.load(true);
  }
  function attach() {
    attaching = true;
    copied = "";
    void load();
  }
  function check(name: string, on: boolean) {
    const rest = (off[kind] ?? []).filter((item) => item !== name);
    off = { ...off, [kind]: on ? rest : [...rest, name] };
  }
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      copied = code;
    } catch { error = "Could not copy; select the command instead."; }
  }
  async function start() {
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (kind === "omp" || kind === "claude" || kind === "codex") void setPreferences({ ui: { terminal: { coding_agent: kind } } });
      const { notice, mediation } = await api<Launch>("/terminal/agents", dropped.length ? { kind, skills_off: dropped } : { kind });
      // Codex's hook trust: said once, then the session log covers it quietly.
      let told = false;
      if (notice) try { told = localStorage.getItem("kitty.codex-hooks-told") === "1"; localStorage.setItem("kitty.codex-hooks-told", "1"); } catch { /* Storage is optional. */ }
      started = { name: entry?.label ?? kind, notice: told ? undefined : notice, mediation };
      choosing = false;
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
</script>

<PageActions>
  <Popover bind:open={choosing} label="New agent" placement="bottom-end" class="new-agent" onopen={choose}>
    {#snippet trigger(props)}<button type="button" class="button primary" {...props}><Icon name="plus" size={15} />New agent</button>{/snippet}
    <form onsubmit={(event) => { event.preventDefault(); void start(); }}>
      {#if info}<Select label="Coding agent" kind="segments" bind:value={kind} disabled={busy} options={info.kinds.map((option) => ({ value: option, label: agentSkills.kind(option)?.label ?? option }))} />{/if}
      {#if names.length}
        <details>
          <summary>Skills <span class="count">{names.length - dropped.length} of {names.length}</span></summary>
          <fieldset aria-label={`Skills for this ${entry?.label} agent`}>
            {#each entry?.skills ?? [] as skill (skill.name)}
              <label title={skill.description}><input type="checkbox" checked={!dropped.includes(skill.name)} disabled={busy}
                onchange={(event) => check(skill.name, event.currentTarget.checked)} />{skill.name}</label>
            {/each}
          </fieldset>
        </details>
      {/if}
      {#if error}<p class="problem" role="alert">{error}</p>{/if}
      <button class="button primary" disabled={busy || !info?.binary}>{busy ? "Starting…" : "Start"}</button>
    </form>
  </Popover>
</PageActions>

{#if started}
  <p class="started" role="status">
    <span>{started.name} started.</span>
    {#if started.mediation}<GuaranteeBadge guarantee={started.mediation.guarantee} detail={started.mediation.message} />{/if}
    {#if started.mediation && started.mediation.guarantee !== "full"}<span>{started.mediation.message}</span>{/if}
    {#if started.notice}<span>{started.notice}</span>{/if}
    <button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (started = null)}><Icon name="close" size={14} /></button>
  </p>
{/if}

{#if attaching}
  <dialog class="workspace-dialog attach" aria-labelledby="attach-title" {@attach (node: HTMLDialogElement) => node.showModal()}
    onclose={() => (attaching = false)} onclick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <header>
      <h2 id="attach-title">Attach another agent</h2>
      <button type="button" class="icon-button" aria-label="Close" onclick={(event) => event.currentTarget.closest("dialog")?.close()}><Icon name="close" size={15} /></button>
    </header>
    <p class="muted">Run these where the agent runs. It gets full shell access as you.</p>
    {#each steps as step (step.label)}
      <section>
        <h3>{step.label}<button type="button" class="text-button" aria-label={`Copy: ${step.label}`} onclick={() => copy(step.code)}>{copied === step.code ? "Copied" : "Copy"}</button></h3>
        <pre>{step.code}</pre>
      </section>
    {/each}
    {#if error}<p class="problem" role="alert">{error}</p>{/if}
  </dialog>
{/if}

<style>
  form {
    display: grid;
    gap: 12px;
    width: 300px;
    max-width: 100%;
    padding: 8px;
  }
  form > .button {
    width: 100%;
  }
  summary {
    padding-block: 4px;
  }
  .count {
    float: right;
    color: var(--subtle);
    font-weight: 500;
  }
  fieldset {
    display: grid;
    max-height: 220px;
    margin: 0;
    padding: 0;
    overflow: auto;
    border: 0;
  }
  label {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 30px;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .problem {
    margin: 0;
    color: var(--error);
  }
  .started {
    display: flex;
    align-items: center;
    flex: none;
    flex-wrap: wrap;
    gap: 2px 12px;
    max-width: none;
    margin: 0;
    padding: 4px 8px 4px 14px;
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .started .icon-button {
    margin-left: auto;
  }
  .attach {
    width: min(640px, calc(100vw - 32px));
  }
  .attach section {
    padding: 12px 0;
    border-top: 1px solid var(--hairline);
  }
  .attach h3 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0;
  }
  .attach pre {
    margin: 4px 0 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }
</style>
