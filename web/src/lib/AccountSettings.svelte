<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import ConnectionSettings from "./ConnectionSettings.svelte";
  import type { AccountState } from "./onboarding";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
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
  {#if account}
    <Row label="Google">
      <span class="is">{account.identity?.email ?? "not connected"}</span>,
      {#if account.identity}<Act label="disconnect" name="Disconnect Google" disabled={busy} onact={disconnect} />
      {:else}{#if !account.configured}<Act label="setup guide" href={GUIDE} />,{" "}{/if}<Act label="connect" name="Connect Google" onact={() => open("account")} />{/if}
    </Row>
  {/if}
  {#if error}<Row><span class="bad" role="alert">{error}</span>, <Act label="try again" onact={refresh} /></Row>{/if}
  <ConnectionSettings />
  <Row label="Guided tour"><Act label="take it" name="Take the tour" onact={() => open("tutorial")} /></Row>
</section>
