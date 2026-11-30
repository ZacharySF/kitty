<script lang="ts">
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import { api } from "./api";
  import Select from "./ui/Select.svelte";

  /**
   * Settings → Connected apps → Phone. The phone surface is a second listener that serves
   * only /phone/v1 (kitty.core.phone): off until a network is chosen here. Adding a phone
   * shows a short address to open on the phone once, for five minutes; the phone's token
   * is shown there, never in this window.
   */
  type Scope = "capture" | "rika" | "read";
  type Phone = { id: string; name: string; scopes: Scope[]; created_at: string; last_used_at: string | null };
  type State = {
    network: "off" | "wifi" | "tailscale"; port: number; listening: boolean; address: string | null; error: string | null;
    addresses: { wifi: string | null; tailscale: string | null }; phones: Phone[];
    setup?: { url: string; code: string; expires_in: number };
  };
  const ALLOWS: { value: string; label: string; scopes: Scope[] }[] = [
    { value: "inbox", label: "Add to the Inbox", scopes: ["capture"] },
    { value: "rika", label: "Also ask Rika", scopes: ["capture", "rika"] },
    { value: "today", label: "Also show today", scopes: ["capture", "rika", "read"] },
  ];
  let phone = $state<State | null>(null);
  let error = $state("");
  let busy = $state(false);
  let adding = $state(false);
  let name = $state("iPhone");
  let allow = $state("inbox");
  let setup = $state<State["setup"] | null>(null);
  const uid = $props.id();

  async function run(path: string, body?: object) {
    if (busy) return;
    busy = true; error = "";
    try {
      const next = await api<State>(path, body);
      phone = next;
      if (next.setup) { setup = next.setup; adding = false; }
    } catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  onMount(() => void run("/phone"));
  function remove(item: Phone) {
    if (!window.confirm(`Remove ${item.name}? Its shortcut stops working at once.`)) return;
    void run("/phone/devices/remove", { id: item.id });
  }
  const can = (scopes: Scope[]) => [...ALLOWS].reverse().find((item) => item.scopes.every((scope) => scopes.includes(scope)))?.label ?? "";
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
</script>

<Panel title="Phone" aria-label="Phone">
  {#if phone}
    <ul class="rows">
      <li class="set-row">
        <span class="set-label" title="An iPhone adds to rika! with a Siri shortcut on the same network. Nothing is installed on the phone.">Reach from</span>
        <span class="set-end">
          <Select label="Where phones reach rika!" kind="segments" value={phone.network} disabled={busy}
            options={[{ value: "off", label: "Off" }, { value: "wifi", label: "This Wi-Fi" }, { value: "tailscale", label: "Tailscale" }]}
            onchange={(network) => run("/phone/network", { network })} />
        </span>
      </li>
      {#if phone.listening}
        <li class="set-row">
          <span class="set-label" title={`If phones cannot reach it, allow port ${phone.port} in this computer's firewall.`}>Address</span>
          <code class="set-desc">{phone.address}</code>
        </li>
      {/if}
      {#each phone.phones as item (item.id)}
        <li class="set-row" title={`Last used ${when(item.last_used_at)}`}>
          <span class="set-label">{item.name}</span>
          <span class="set-desc">{can(item.scopes)}</span>
          <span class="set-end"><Button size="sm" disabled={busy} onclick={() => remove(item)}>Remove</Button></span>
        </li>
      {/each}
      {#if setup}
        <li class="set-row setup" role="status">
          <span class="set-label" title="It shows the phone's token once, to paste into the shortcut. The guide under Phone has the steps.">Open in Safari</span>
          <span class="set-desc address">{setup.url}</span>
          <span class="set-end"><Button size="sm" variant="ghost" onclick={() => (setup = null)}>Done</Button></span>
        </li>
      {:else if adding}
        <li class="add">
          <form onsubmit={(event) => { event.preventDefault(); void run("/phone/devices", { name, scopes: ALLOWS.find((item) => item.value === allow)!.scopes }); }}>
            <div class="set-row">
              <label class="set-label" for={`${uid}-name`}>Name</label>
              <span class="set-end"><input id={`${uid}-name`} type="text" bind:value={name} maxlength="80" required /></span>
            </div>
            <div class="set-row">
              <span class="set-label">Allow</span>
              <span class="set-end"><Select label="What this phone may do" kind="segments" value={allow} options={ALLOWS.map(({ value, label }) => ({ value, label }))} onchange={(value) => (allow = value)} /></span>
            </div>
            <div class="set-row">
              <span class="set-end">
                <Button size="sm" variant="ghost" onclick={() => (adding = false)}>Cancel</Button>
                <Button size="sm" intent="primary" type="submit" disabled={busy}>Add phone</Button>
              </span>
            </div>
          </form>
        </li>
      {:else if phone.listening}
        <li class="set-row"><span class="set-end"><Button size="sm" onclick={() => (adding = true)}>Add a phone</Button></span></li>
      {/if}
    </ul>
    {#if phone.listening && phone.network === "wifi"}<p class="set-note">Wi-Fi sends the phone's token unencrypted; Tailscale is safer.</p>{/if}
    {#if phone.error}<p class="set-note" role="alert">{phone.error}</p>{/if}
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if error}<p class="set-note" role="alert">{error}</p>{/if}
</Panel>

<style>
  ul.rows { list-style: none; }
  .set-row { flex-wrap: wrap; }
  code.set-desc { font-size: 12px; overflow-wrap: anywhere; }
  .address { color: var(--ink); font-size: 16px; overflow-wrap: anywhere; user-select: all; }
  .add input { width: 14rem; max-width: 100%; height: var(--control-h); font: inherit; padding: 0 8px; }
</style>
