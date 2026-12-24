<script lang="ts">
  /**
   * Settings → Accounts, employers' part: the job sites rika! may keep accounts on for you, and the accounts it has.
   * Only states, login emails and where each password is stored are shown; a password never reaches this page.
   */
  import { onMount } from "svelte";
  import { day, hostOf, loadAccounts, needsOwner, setGrant, stateLabel, storedLabel, type AccountsState, type ApplyAccount, type FamilyGrant } from "./applyAccounts";
  import SettingSwitch from "./SettingSwitch.svelte";

  let accounts = $state<AccountsState | null>(null);
  let error = $state("");
  let busy = $state(false);

  async function refresh() {
    try { accounts = await loadAccounts(); error = ""; }
    catch (cause) { error = (cause as Error).message; }
  }
  onMount(() => { void refresh(); });

  async function toggle(grant: FamilyGrant) {
    if (busy) return;
    const granting = !grant.granted;
    if (granting && !window.confirm(
      `Let rika! create, verify, sign in to and reset your accounts on ${grant.label} sites (${grant.patterns.join(", ")})? ` +
      "Each employer gets its own generated password in Keys. Submit always stays yours.")) return;
    busy = true; error = "";
    try { accounts = await setGrant(grant.family, granting); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  const labelOf = (family: string) => accounts?.grants.find((grant) => grant.family === family)?.label ?? family;
  const about = (account: ApplyAccount) => [labelOf(account.family), `Password: ${account.password_profile}, ${storedLabel(account.password_stored)}`,
    account.last_sign_in_at && `Last sign-in ${day(account.last_sign_in_at)}`].filter(Boolean).join("\n");
</script>

<section class="set-group" aria-label="Job sites">
  <div class="set-head"><h2>Job sites rika! may sign in to</h2></div>
  {#if accounts?.keyring_locked}<p class="set-note warn" role="alert">Your system keyring is locked. Until you unlock it, applications come back to you.</p>{/if}
  {#each accounts?.warnings ?? [] as warning (warning)}<p class="set-note warn" role="note">{warning}</p>{/each}
  {#each accounts?.grants ?? [] as grant (grant.family)}
    <SettingSwitch label={grant.label} name={`${grant.label} grant`} checked={grant.granted} disabled={busy} onchange={() => void toggle(grant)} />
  {/each}
  {#if !accounts && !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error} <button class="text-button" type="button" onclick={refresh}>Retry</button></p>{/if}
</section>
{#if accounts?.accounts.length}
  <section class="set-group" aria-label="Employer accounts">
    <div class="set-head"><h2>Employer accounts</h2></div>
    <ul class="rows" aria-label="Employer accounts">
      {#each accounts.accounts as account (account.origin)}
        <li class="set-row" data-origin={account.origin} data-state={account.state} title={about(account)}>
          <span class="set-label">{hostOf(account.origin)}</span>
          <span class="set-desc">{account.login_email}</span>
          <span class="set-end"><span class={{ warn: needsOwner(account.state) }}>{stateLabel(account.state)}</span></span>
        </li>
      {/each}
    </ul>
  </section>
{/if}
