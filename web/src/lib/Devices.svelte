<script lang="ts">
  import { onMount } from "svelte";
  import {
    NAME_MAX, cancelPairing, codeComplete, countdown, deviceName, discoveryLabel, enterPairingCode, formatCode,
    listenLabel, loadDevices, pairable, pendingLabel, renameDevice, secondsLeft, setPaused,
    setPeerAddress, showPairingCode, statusLabel, statusTone, syncNow, unpair,
    type DevicesState, type Peer,
  } from "./devices";
  import Act from "./settings/Act.svelte";
  import More from "./settings/More.svelte";
  import Row from "./settings/Row.svelte";
  import { Turns } from "./settings/turns.svelte";
  import Word from "./settings/Word.svelte";
  import { ON_OFF, onOff, words } from "./settings/words";

  /** Settings → Devices and apps, the devices: this one, those it syncs notes with, and pairing another with a short code. */
  const AT = "192.168.1.20 or laptop.tailnet.ts.net";
  const NAME = words({ read: (typed) => deviceName(typed) || null, can: "a name" });
  const ADDRESS = words({ example: AT, empties: true, can: "an address, or nothing" });
  const PEER = { ...ADDRESS, say: (address: string) => address || "found by itself" };
  const CODE = words({ example: "ABC-DEF", read: (typed) => (codeComplete(formatCode(typed)) ? formatCode(typed) : null), can: "the code it shows" });
  let devices = $state.raw<DevicesState | null>(null);
  let now = $state(Date.now());
  /** Bumped by every change so an older poll response never overwrites a newer state. */
  let generation = 0;
  /** Where the device to pair with is. */
  let pairAddress = $state("");
  const turns = new Turns();
  let lost = $state("");
  const nearby = $derived(devices ? pairable(devices.discovered) : []);

  function show(next: DevicesState) { devices = next; now = Date.now(); }
  async function refresh() {
    const started = generation;
    try {
      const next = await loadDevices();
      if (started === generation) { show(next); lost = ""; }
    } catch (cause) { if (started === generation) lost = (cause as Error).message; }
  }
  onMount(() => {
    void refresh();
    // Sync status, nearby devices and an incoming pairing change while Settings is open.
    const poll = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 2000);
    const clock = setInterval(() => { now = Date.now(); }, 1000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
      window.removeEventListener("focus", refresh);
    };
  });

  const run = (action: () => Promise<DevicesState>, done = "") => turns.run("device", async () => {
    generation += 1;
    try { show(await action()); }
    catch (cause) { await refresh(); throw cause; }
  }, done);
  const pair = (code: string, address: string) => turns.run("pair", async () => {
    const before = new Set(devices?.peers.map((peer) => peer.device_id) ?? []);
    generation += 1;
    const next = await enterPairingCode(code, address);
    show(next);
    pairAddress = "";
    const added = next.peers.find((peer) => !before.has(peer.device_id));
    turns.notice = added ? `Paired with ${added.name}.` : "Paired.";
  });
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
  function about(peer: Peer) {
    const where = peer.address ? `Address ${peer.address} (set by you)` : peer.last_address ? `Found at ${peer.last_address}` : "No address yet; found on this network when online";
    const pending = pendingLabel(peer.pending);
    return `Last sync ${when(peer.last_sync_at)}, paired ${when(peer.paired_at)}. ${where}.${pending ? ` ${pending}.` : ""}`;
  }
</script>

<section class="set-group" aria-label="Devices">
  {#if devices}
    {@const device = devices.device}
    <Row label="This computer"><Word name="Device name" value={device.name} kind={NAME} max={NAME_MAX} onchange={(name) => run(() => renameDevice(name))} /></Row>
    {#if !device.listening}<p class="set-note bad" role="status">{listenLabel(device)}</p>{/if}
    {#if device.discovery === "error"}<p class="set-note bad" role="status">{discoveryLabel(device)}</p>{/if}
    <Row label="Sync notes" title="Straight between paired devices"><Word value={onOff(!device.paused)} kind={ON_OFF} title="Straight between paired devices" onchange={(next) => run(() => setPaused(next === "off"))} /></Row>
    <ul aria-label="Paired devices">
      {#each devices.peers as peer (peer.device_id)}
        <li data-device={peer.device_id}>
          <Row label={peer.name} title={about(peer)}>
            <span class={statusTone(peer.status) === "bad" ? "bad" : "is"} data-status={peer.status}>{statusLabel(peer, now).replace(/^[A-Z](?=[a-z])/, (first) => first.toLowerCase())}</span>, <Act label="sync now" name={`Sync ${peer.name} now`} disabled={peer.status === "syncing" || device.paused} onact={() => run(() => syncNow(peer.device_id))} />, <Word name={`Address for ${peer.name}`} value={peer.address ?? ""} kind={PEER} onchange={(address) => run(() => setPeerAddress(peer.device_id, address || null))} />, <Act label="unpair" name={`Unpair ${peer.name}`} note="Notes stay on both. To sync again they pair anew." onact={() => run(() => unpair(peer.device_id), `${peer.name} unpaired.`)} />
          </Row>
          {#if peer.pending}<p class="set-note">{pendingLabel(peer.pending)}.</p>{/if}
        </li>
      {/each}
    </ul>
    {#if devices.pairing}
      {@const shown = devices.pairing}
      <div role="group" aria-label="Show a code">
        {#if shown.paired}<Row><span role="status">Paired with {shown.paired.name}</span>, <Act label="done" onact={() => run(cancelPairing)} /></Row>
        {:else}
          <Row label="Code"><span class="figure" role="img" aria-label={`Pairing code ${shown.code}`}>{shown.code}</span>, <span class="is">{secondsLeft(shown.expires_at, now) > 0 ? `expires in ${countdown(shown.expires_at, now)}` : "expired"}, {shown.attempts_left} {shown.attempts_left === 1 ? "try" : "tries"} left</span>, {#if secondsLeft(shown.expires_at, now) === 0}<Act label="new code" onact={() => run(showPairingCode)} />,{" "}{/if}<Act label="cancel" name="Cancel pairing code" onact={() => run(cancelPairing)} /></Row>
          <p class="set-note">Enter it on the other device. There, this device's fingerprint must read {device.fingerprint}.</p>
        {/if}
      </div>
    {:else}
      <ul aria-label="Devices showing a code">
        {#each nearby as found (found.device_id)}
          <li><Row label={`${found.name} shows a code`} title={found.address}><Word name={`Code shown on ${found.name}`} value="" kind={CODE} adds onchange={(code) => pair(code, found.address)} /></Row></li>
        {/each}
      </ul>
      <Row label="Pair a device">at <Word name="Device address" value={pairAddress} kind={ADDRESS} adds onchange={(address) => (pairAddress = address)} />{#if pairAddress}, its code <Word name="Code shown on the other device" value="" kind={CODE} start adds onchange={(code) => pair(code, pairAddress)} />{/if}, or <Act label="show a code" name="Show a code" onact={() => run(showPairingCode)} /></Row>
    {/if}
  {/if}
  {#if turns.notice}<p class="set-note" role="status">{turns.notice}</p>{/if}
  {#if turns.error || lost}<p class="set-note bad" role="alert">{turns.error || lost}</p>{/if}
</section>
<More>
  {#if devices}
    <section class="set-group" aria-label="This computer on the network">
      <Row label="Fingerprint"><span class="is">{devices.device.fingerprint}</span></Row>
      <Row label="Addresses"><span class="is">{devices.device.addresses.join(", ") || "none"}</span></Row>
      <Row label="Nearby devices"><span class="is">{discoveryLabel(devices.device)}</span></Row>
    </section>
  {/if}
</More>

<style>
  .figure {
    color: var(--ink);
    user-select: all;
  }
</style>
