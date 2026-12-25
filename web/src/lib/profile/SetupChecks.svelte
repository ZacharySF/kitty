<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import Loader from "../Loader.svelte";
  /** Whether the job search has what it needs on this computer; what is wrong first. */
  type Check = { name: string; ok: boolean; warning: boolean; detail: string; fix: string | null };
  let checks = $state<Check[] | null>(null);
  let error = $state("");
  const rank = (check: Check) => (!check.ok ? 0 : check.warning ? 1 : 2);
  const load = () => api<{ checks: Check[] }>("/profile/doctor").then((found) => (checks = [...found.checks].sort((a, b) => rank(a) - rank(b))), (cause: Error) => (error = cause.message));
  onMount(() => void load());
</script>

{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
{#if !checks}{#if !error}<Loader label="Checking…" />{/if}
{:else}<ul class="slab">
    {#each checks as check (check.name)}<li>
        <b>{check.name}<span class:bad={!check.ok} class:warn={check.ok && check.warning}>{!check.ok ? "Wrong" : check.warning ? "Look at this" : "Fine"}</span></b>
        <small>{check.detail}{#if check.fix && rank(check) < 2}<br />{check.fix}{/if}</small>
      </li>{/each}
  </ul>{/if}

<style>
  ul {
    margin: 0;
    padding: 8px 20px;
    list-style: none;
  }
  li {
    padding: 12px 0;
    overflow-wrap: anywhere;
  }
  li + li {
    border-top: 1px solid var(--hairline);
  }
  b {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-weight: 600;
  }
  span {
    color: var(--subtle);
    font-weight: 400;
  }
  .bad {
    color: var(--error);
  }
  .warn {
    color: var(--warning);
  }
  small {
    color: var(--muted);
    font-size: 13.5px;
  }
</style>
