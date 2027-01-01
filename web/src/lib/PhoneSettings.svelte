<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import Act from "./settings/Act.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { choices, words } from "./settings/words";

  /**
   * Settings → Devices and apps, the phone. The phone surface is a second listener that serves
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
    { value: "inbox", label: "add to the Inbox", scopes: ["capture"] },
    { value: "rika", label: "also ask Rika", scopes: ["capture", "rika"] },
    { value: "today", label: "also show today", scopes: ["capture", "rika", "read"] },
  ];
  const ALLOW = choices(ALLOWS), NAME = words({ example: "iPhone", can: "a name" });
  const OVER = choices<State["network"]>([{ value: "off", label: "off", also: "no" }, { value: "wifi", label: "over this Wi-Fi", also: "wifi" }, { value: "tailscale", label: "over Tailscale" }]);
  let phone = $state.raw<State | null>(null);
  let allow = $state("inbox");
  let setup = $state.raw<State["setup"] | null>(null);
  const turns = new Turns();
  const run = (path: string, body?: object) => turns.run("phone", async () => {
    phone = await api<State>(path, body);
    if (phone.setup) setup = phone.setup;
  });
  onMount(() => void run("/phone"));
  const can = (scopes: Scope[]) => [...ALLOWS].reverse().find((item) => item.scopes.every((scope) => scopes.includes(scope)))?.label ?? "";
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
</script>

<section class="set-group" aria-label="Phone">
  {#if phone}
    <Row label="Phone"><Word value={phone.network} kind={OVER} note={(next) => (next === "wifi" ? "Wi-Fi sends the phone's token unencrypted; Tailscale is safer." : "")} onchange={(network) => run("/phone/network", { network })} />{#if phone.listening}{" "}at <span class="is" title={`If phones cannot reach it, allow port ${phone.port} in this computer's firewall.`}>{phone.address}</span>{/if}</Row>
    {#if phone.error}<p class={["set-note", { bad: phone.network !== "off" }]} role="alert">{phone.error}</p>{/if}
    <ul>
      {#each phone.phones as item (item.id)}
        <li><Row label={item.name} title={`Last used ${when(item.last_used_at)}`}>may <span class="is">{can(item.scopes)}</span>, <Act label="remove" name={`Remove ${item.name}`} note="Its shortcut stops working at once." onact={() => run("/phone/devices/remove", { id: item.id })} /></Row></li>
      {/each}
    </ul>
    {#if setup}
      <div role="status"><Row label="Open in Safari"><span class="address">{setup.url}</span>, <Act label="done" onact={() => (setup = null)} /></Row></div>
      <p class="set-note">It shows the phone's token once, to paste into the shortcut.</p>
    {:else if phone.listening}
      <Row label="New phone">may <Word name="What this phone may do" value={allow} kind={ALLOW} onchange={(next) => (allow = next, true)} />, called <Word name="Name of the new phone" value="" kind={NAME} max={80} adds onchange={(name) => run("/phone/devices", { name, scopes: ALLOWS.find((item) => item.value === allow)!.scopes })} /></Row>
    {/if}
  {/if}
  {#if turns.error}<p class="set-note bad" role="alert">{turns.error}</p>{/if}
</section>

<style>
  .address {
    color: var(--ink);
    user-select: all;
  }
</style>
