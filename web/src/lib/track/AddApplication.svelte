<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  /** An application you sent elsewhere. The link is what tells two jobs apart, so the server needs one. */
  let { onclose, onsaved }: { onclose: () => void; onsaved: (job: number) => void } = $props();
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  let title = $state("");
  let company = $state("");
  let url = $state("");
  let day = $state(today);
  let busy = $state(false);
  let error = $state("");
  let dialog: HTMLDialogElement;
  onMount(() => dialog.showModal());
  async function save(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = "";
    try {
      const { id } = await api<{ id: number }>("/jobs/add", { url, company, title });
      await api(`/jobs/${id}`, { action: "applied", value: true, when: day === today ? "" : new Date(`${day}T12:00`).toISOString(), note: "" });
      onsaved(id);
      dialog.close();
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-label="Add an application" {onclose}>
  <form onsubmit={save}>
    <h2>Add an application</h2>
    <!-- svelte-ignore a11y_autofocus -->
    <label>Role<input required maxlength="500" bind:value={title} autofocus /></label>
    <label>Company<input required maxlength="250" bind:value={company} /></label>
    <label>Link to the posting<input type="url" required bind:value={url} placeholder="https://" /></label>
    <label>Sent on<input type="date" required max={today} bind:value={day} /></label>
    {#if error}<p class="error-banner" role="alert">{error}</p>{/if}
    <footer>
      <button type="button" class="button" onclick={() => dialog.close()}>Cancel</button>
      <button class="button primary" disabled={busy}>Add</button>
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(420px, calc(100vw - 24px));
  }
  form {
    display: grid;
    gap: 14px;
  }
  h2,
  p {
    margin: 0;
  }
  label {
    display: grid;
    gap: 6px;
    color: var(--muted);
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
</style>
