<script lang="ts">
  import { onMount } from "svelte";
  import { api, type Bootstrap, type Resume, type TaskRecord } from "./api";
  import Icon from "./Icon.svelte";
  import TaskStatus from "./TaskStatus.svelte";
  import DatePicker from "./ui/DatePicker.svelte";
  import Select from "./ui/Select.svelte";
  let {
    workspace,
    onclose,
    onsaved,
  }: {
    workspace: Bootstrap | null;
    onclose: () => void;
    onsaved: (id: number) => void;
  } = $props();
  const uid = $props.id();
  let dialog: HTMLDialogElement;
  let urlField = $state<HTMLInputElement>();
  let url = $state("");
  let company = $state("");
  let title = $state("");
  let location = $state("");
  let track = $state("");
  let tier = $state("");
  let deadline = $state("");
  let description = $state("");
  let submitted = $state(false);
  let resume = $state("");
  let resumes = $state<Resume[]>([]);
  let more = $state(false);
  let busy = $state(false);
  let error = $state("");
  let task = $state<TaskRecord | null>(null);
  const reading = $derived(task?.status === "running");
  onMount(() => {
    dialog.showModal();
    urlField?.focus();
    void api<{ resumes: Resume[] }>("/resumes")
      .then((result) => (resumes = result.resumes))
      .catch((cause) => (error = cause.message));
  });
  /** Reads the posting's public page; what it guesses fills only the fields still empty. */
  async function readPosting() {
    error = "";
    try {
      task = (await api<{ task: TaskRecord }>("/jobs/metadata", { url, confirmed: true })).task;
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  function read(result: TaskRecord) {
    task = result;
    if (result.status !== "completed") return;
    const guess = result.result as { company_guess?: string; title_guess?: string };
    company ||= guess.company_guess || "";
    title ||= guess.title_guess || "";
    task = null;
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = "";
    try {
      const result = await api<{ id: number }>("/jobs/add", {
        url, company, title, location, track, tier: tier || null, deadline, description, submitted,
        resume_id: resume ? Number(resume) : null,
      });
      onsaved(result.id);
      onclose();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} class="workspace-dialog add" aria-labelledby={`${uid}-title`} oncancel={onclose}>
  <header>
    <h2 id={`${uid}-title`}>Add job</h2>
    <button type="button" class="icon-button" aria-label="Close" onclick={onclose}><Icon name="close" size={16} /></button>
  </header>
  <form onsubmit={save}>
    <label for={`${uid}-url`}>Link
      <span class="link">
        <input id={`${uid}-url`} bind:this={urlField} type="url" required bind:value={url} placeholder="https://" />
        <button class="button" type="button" title="Reads the company and title from the page" disabled={!url || workspace?.demo || reading} onclick={readPosting}>{reading ? "Reading…" : "Read page"}</button>
      </span>
    </label>
    {#if task && !reading}<TaskStatus {task} compact />{:else if task}<TaskStatus {task} compact oncomplete={read} />{/if}
    <div class="form-grid">
      <label>Company<input required bind:value={company} maxlength="250" /></label>
      <label>Job title<input required bind:value={title} maxlength="500" /></label>
      <label>Place<input bind:value={location} maxlength="500" /></label>
      <div class="field">
        <label for={`${uid}-deadline`}>Deadline</label>
        <DatePicker id={`${uid}-deadline`} label="Deadline" bind:value={deadline} />
      </div>
    </div>
    {#if more}
      <div class="form-grid">
        <div class="field"><span>Type</span>
          <Select label="Type" kind="list" bind:value={track} options={[{ value: "", label: "None" }, ...(workspace?.tracks ?? []).map((item) => ({ value: item.name, label: item.label }))]} /></div>
        <div class="field"><span>Resume</span>
          <Select label="Resume" kind="list" bind:value={resume} options={[{ value: "", label: "The type's own" },
            ...resumes.map((item) => ({ value: String(item.id), label: item.label, hint: item.available ? undefined : "No PDF", disabled: !item.available }))]} /></div>
        <div class="field"><span>Rank</span>
          <Select label="Rank" bind:value={tier} options={[{ value: "", label: "None" }, ...["A", "B", "C"].map((value) => ({ value, label: value }))]} /></div>
      </div>
      <label>Description<textarea rows="4" maxlength="20000" bind:value={description}></textarea></label>
    {:else}
      <button type="button" class="text-button more" onclick={() => (more = true)}>More details</button>
    {/if}
    <label class="check"><input type="checkbox" bind:checked={submitted} />I already applied</label>
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    <footer>
      <button class="button" type="button" onclick={onclose}>Cancel</button>
      <button class="button primary" disabled={busy}>{busy ? "Adding…" : "Add job"}</button>
    </footer>
  </form>
</dialog>

<style>
  .add {
    width: min(640px, calc(100vw - 32px));
  }
  .link {
    display: flex;
    gap: 8px;
  }
  .link input {
    flex: 1;
  }
  .field {
    display: grid;
    gap: 6px;
    min-width: 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .field :global(.select-trigger) {
    width: 100%;
  }
  .more {
    justify-self: start;
  }
  .error-banner {
    margin: 0;
  }
  .workspace-dialog footer {
    margin-top: 4px;
  }
</style>
