<script lang="ts">
  import { api, type TaskRecord } from "./api";
  let {
    task,
    label,
    oncomplete,
    compact = false,
  }: {
    task: TaskRecord | null;
    /** What it does, in the page's words ("Checking email"); its kind when left out. */
    label?: string;
    oncomplete?: (task: TaskRecord) => void;
    compact?: boolean;
  } = $props();
  let current = $state<TaskRecord | null>(null);
  let error = $state("");
  let retry = $state(0);
  const name = $derived(label ?? (current ? current.kind.charAt(0).toUpperCase() + current.kind.slice(1).replaceAll("-", " ") : ""));
  $effect(() => {
    const initial = task;
    void retry;
    current = initial;
    error = "";
    if (!initial || initial.status !== "running") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function inspect() {
      try {
        const result = await api<TaskRecord>(`/tasks/${initial!.id}`);
        if (stopped) return;
        current = result;
        if (result.status === "running") timer = setTimeout(inspect, 1500);
        else oncomplete?.(result);
      } catch (cause) {
        if (!stopped) error = (cause as Error).message;
      }
    }
    void inspect();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });
</script>

{#if current}
  <section class="task-status" class:compact aria-label="Background operation" aria-live="polite">
    {#if current.status === "running"}<p>{compact ? "Checking public postings…" : `${name}…`}</p>
    {:else if !compact && !current.error}
      {#if current.result === null}<p>{name}: done</p>
      {:else}<details>
          <summary>{name}: done</summary>
          <pre>{typeof current.result === "string" ? current.result : JSON.stringify(current.result, null, 2)}</pre>
        </details>{/if}
    {/if}
    {#if current.error}<p class="error-banner" role="alert">{current.error}</p>{/if}
    {#if error}<p class="error-banner" role="alert">{error}<button class="text-button" onclick={() => (retry += 1)}>Try again</button></p>{/if}
  </section>
{/if}

<style>
  .task-status {
    display: grid;
    gap: 8px;
    margin: 12px 0;
    color: var(--muted);
    font-size: var(--fs-control);
  }
  .task-status.compact {
    margin: 0;
  }
  p {
    margin: 0;
  }
  pre {
    max-height: 350px;
    margin: 4px 0 0;
    overflow: auto;
    font: var(--fs-label) / 1.6 var(--font-code);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
