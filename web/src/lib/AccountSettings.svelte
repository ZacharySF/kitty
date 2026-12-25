<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import ConnectionSettings from "./ConnectionSettings.svelte";
  import type { AccountState } from "./onboarding";
  const GUIDE = "https://github.com/ZacharySF/kitty/blob/main/docs/GOOGLE_ONBOARDING.md";
  /** Settings → Accounts: who is signed in, then the calendars, mail and chat that are connected. */
  let account = $state<AccountState | null>(null);
  let error = $state("");
  let busy = $state(false);
  async function refresh() {
    try { account = await api<AccountState>("/account"); error = ""; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => {
    void refresh();
    window.addEventListener("kitty-account-changed", refresh);
    return () => window.removeEventListener("kitty-account-changed", refresh);
  });
  function open(mode: "account" | "tutorial") {
    window.dispatchEvent(new CustomEvent("kitty-onboarding", { detail: mode }));
  }
  async function disconnect() {
    busy = true; error = "";
    try { account = await api<AccountState>("/account/google/disconnect", {}); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
</script>

<section class="set-group" aria-label="Signed in">
  <div class="set-row">
    <span class="set-label">Google</span>
    <span class="set-desc">{account?.identity?.email ?? (account ? "Not connected" : "")}</span>
    <span class="set-end">
      {#if account?.identity}
        <button type="button" class="button" disabled={busy} onclick={disconnect}>Disconnect</button>
      {:else}
        {#if account && !account.configured}<a class="text-button" href={GUIDE} target="_blank" rel="noreferrer">Setup guide</a>{/if}
        <button type="button" class="button" aria-label="Connect Google" onclick={() => open("account")}>Connect</button>
      {/if}
    </span>
  </div>
  {#if error}<p class="set-note bad" role="alert">{error} <button type="button" class="text-button" onclick={refresh}>Retry</button></p>{/if}
  <ConnectionSettings />
  <div class="set-row">
    <span class="set-label">Guided tour</span>
    <span class="set-end"><button type="button" class="button" onclick={() => open("tutorial")}>Take the tour</button></span>
  </div>
</section>
