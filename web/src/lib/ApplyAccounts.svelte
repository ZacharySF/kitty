<script lang="ts">
  /**
   * Settings → Accounts, employers' part: the job sites rika! may keep accounts on for you, and the accounts it has.
   * Only states, login emails and where each password is stored are shown; a password never reaches this page.
   */
  import { onMount } from "svelte";
  import { day, hostOf, loadAccounts, needsOwner, setGrant, stateLabel, storedLabel, type AccountsState, type ApplyAccount } from "./applyAccounts";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { ON_OFF, onOff } from "./settings/words";

  let accounts = $state.raw<AccountsState | null>(null);
  const turns = new Turns();
  const refresh = () => turns.run("load", async () => { accounts = await loadAccounts(); });
  onMount(() => void refresh());
  const grant = (family: string, granted: boolean) => turns.run(family, async () => { accounts = await setGrant(family, granted); });
  const labelOf = (family: string) => accounts?.grants.find((grant) => grant.family === family)?.label ?? family;
  const about = (account: ApplyAccount) => [labelOf(account.family), `Password: ${account.password_profile}, ${storedLabel(account.password_stored)}`,
    account.last_sign_in_at && `Last sign-in ${day(account.last_sign_in_at)}`].filter(Boolean).join("\n");
</script>

<section class="set-group" aria-label="Job sites">
  {#if accounts}
    <h2>Job sites rika! may sign in to</h2>
    {#if accounts.keyring_locked}<p class="set-note warn" role="alert">Your system keyring is locked. Until you unlock it, applications come back to you.</p>{/if}
    {#each accounts.warnings as warning (warning)}<p class="set-note warn" role="note">{warning}</p>{/each}
    {#each accounts.grants as { family, label, patterns, granted } (family)}
      <Row {label} title={patterns.join(", ")}><Word value={onOff(granted)} kind={ON_OFF} title={patterns.join(", ")}
        note={(next) => (next === "on" ? "rika! makes, uses and resets your accounts there. Submit stays yours." : "")} onchange={(next) => grant(family, next === "on")} /></Row>
    {/each}
  {/if}
  {#if turns.error}<Row><span class="bad" role="alert">{turns.error}</span>, <Act label="try again" onact={refresh} /></Row>{/if}
</section>
{#if accounts?.accounts.length}
  <section class="set-group" aria-label="Employer accounts">
    <h2>Employer accounts</h2>
    <ul aria-label="Employer accounts">
      {#each accounts.accounts as account (account.origin)}
        <li data-origin={account.origin} data-state={account.state}><Row label={hostOf(account.origin)} title={about(account)}><span class="is">{account.login_email}</span>, <span class={needsOwner(account.state) ? "warn" : "is"}>{stateLabel(account.state).toLowerCase()}</span></Row></li>
      {/each}
    </ul>
  </section>
{/if}
