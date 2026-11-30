<script lang="ts">
  import OverflowMenu from "./ui/OverflowMenu.svelte";
  import StatusDot from "./ui/StatusDot.svelte";
  import { onMount } from "svelte";
  import { Button, Panel } from "@nunera/bracket";
  import {
    NAME_MAX, cancelPairing, codeComplete, countdown, deviceName, discoveryLabel, enterPairingCode, formatCode,
    listenLabel, loadDevices, pairable, pendingLabel, renameDevice, secondsLeft, setPaused,
    setPeerAddress, showPairingCode, statusLabel, statusTone, syncNow, unpair,
    type DevicesState, type Peer,
  } from "./devices";

  let devices = $state<DevicesState | null>(null);
  let error = $state("");
  let notice = $state("");
  let busy = $state(false);
  let now = $state(Date.now());
  /** Bumped by every change so an older poll response never overwrites a newer state. */
  let generation = 0;

  let editingName = $state(false);
  let nameDraft = $state("");

  let pairAddress = $state("");
  let pairCode = $state("");
  let pairing = $state(false);
  let pairError = $state("");
  let pairNotice = $state("");
  let codeInput = $state<HTMLInputElement | null>(null);

  /** The paired device whose address field is open. */
  let editingAddress = $state<string | null>(null);
  let addressDraft = $state("");

  const nearby = $derived(devices ? pairable(devices.discovered) : []);
  const canPair = $derived(!pairing && codeComplete(pairCode) && !!pairAddress.trim());

  async function refresh() {
    const started = generation;
    try {
      const next = await loadDevices();
      if (started === generation) { devices = next; now = Date.now(); error = ""; }
    } catch (cause) { if (started === generation) error = (cause as Error).message; }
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

  async function run(action: () => Promise<DevicesState>, done = ""): Promise<boolean> {
    if (busy) return false;
    busy = true; error = ""; notice = "";
    generation += 1;
    try { devices = await action(); now = Date.now(); notice = done; return true; }
    catch (cause) { error = (cause as Error).message; await refresh(); return false; }
    finally { busy = false; }
  }

  function openName() { if (devices) { nameDraft = devices.device.name; editingName = true; notice = ""; } }
  async function saveName() {
    const name = deviceName(nameDraft);
    if (!name) { error = `A device name has 1 to ${NAME_MAX} characters`; return; }
    if (await run(() => renameDevice(name), "Device name saved.")) editingName = false;
  }

  function choose(address: string) {
    pairAddress = address;
    pairError = "";
    codeInput?.focus();
  }
  async function pair() {
    if (!canPair) return;
    const before = new Set(devices?.peers.map((peer) => peer.device_id) ?? []);
    pairing = true; pairError = ""; pairNotice = "";
    generation += 1;
    try {
      const next = await enterPairingCode(pairCode, pairAddress);
      devices = next; now = Date.now();
      const added = next.peers.find((peer) => !before.has(peer.device_id));
      pairNotice = added ? `Paired with ${added.name}.` : "Paired.";
      pairCode = ""; pairAddress = "";
    } catch (cause) { pairError = (cause as Error).message; }
    finally { pairing = false; }
  }

  function openAddress(peer: Peer) { editingAddress = peer.device_id; addressDraft = peer.address ?? ""; notice = ""; }
  async function saveAddress(peer: Peer, address: string | null) {
    const done = address?.trim() ? `${peer.name} is reached at ${address.trim()}.` : `${peer.name} is found automatically again.`;
    if (await run(() => setPeerAddress(peer.device_id, address), done)) editingAddress = null;
  }
  function remove(peer: Peer) {
    if (!window.confirm(`Unpair ${peer.name}? The two devices stop syncing and have to pair again with a new code. Notes already on either device stay there.`)) return;
    void run(() => unpair(peer.device_id), `${peer.name} unpaired.`);
  }
  const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "never");
  function about(peer: Peer) {
    const where = peer.address ? `Address ${peer.address} (set by you)` : peer.last_address ? `Found at ${peer.last_address}` : "No address yet; found on this network when online";
    const pending = pendingLabel(peer.pending);
    return `Last sync ${when(peer.last_sync_at)}, paired ${when(peer.paired_at)}. ${where}.${pending ? ` ${pending}.` : ""}`;
  }
  const uid = $props.id();
</script>

<Panel title="Devices" aria-label="Devices">
  {#if devices}
    {@const device = devices.device}
    <ul class="rows">
      <li class="set-row">
        {#if editingName}
          <form class="inline" onsubmit={(event) => { event.preventDefault(); void saveName(); }}>
            <label class="set-label" for={`${uid}-name`}>This device</label>
            <input id={`${uid}-name`} aria-label="Device name" autocomplete="off" maxlength={NAME_MAX} bind:value={nameDraft} />
            <span class="set-end">
              <Button size="sm" variant="ghost" onclick={() => { editingName = false; }}>Cancel</Button>
              <Button size="sm" intent="primary" type="submit" disabled={busy || !deviceName(nameDraft) || deviceName(nameDraft) === device.name}>Save</Button>
            </span>
          </form>
        {:else}
          <span class="set-label">This device</span>
          <span class="set-desc name">{device.name}{#if device.paused}<StatusDot state="unsaved" detail="Sync is paused on this device" />{/if}</span>
          <span class="set-end">
            <Button size="sm" disabled={busy} aria-label="Rename this device" onclick={openName}>Rename</Button>
            <Button size="sm" disabled={busy} aria-pressed={device.paused} onclick={() => run(() => setPaused(!device.paused), device.paused ? "Sync resumed." : "Sync paused.")}>{device.paused ? "Resume sync" : "Pause sync"}</Button>
          </span>
        {/if}
      </li>
      <li class="set-row">
        <span class="set-label" title="Compare it with the other device's when pairing">Fingerprint</span>
        <span class="set-desc mono">{device.fingerprint}</span>
      </li>
      <li class="set-row">
        <span class="set-label">Network</span>
        <span class={["set-desc", { bad: !device.listening }]} title={discoveryLabel(device)}>{listenLabel(device)}</span>
        {#if device.discovery === "error"}<span class="set-desc bad">{discoveryLabel(device)}</span>{/if}
      </li>

      <li class="set-row section"><span class="set-label">Pair a device</span></li>
      <li><div class="set-row" role="group" aria-label="Show a code">
        {#if devices.pairing}
          {@const shown = devices.pairing}
          {#if shown.paired}
            <span class="set-label">Code</span>
            <span class="set-desc" role="status">Paired with {shown.paired.name}.</span>
            <span class="set-end"><Button size="sm" disabled={busy} onclick={() => run(cancelPairing)}>Done</Button></span>
          {:else}
            <span class="set-label">Code</span>
            <span class="big-code" aria-label={`Pairing code ${shown.code}`} title="Enter it on the other device and compare fingerprints">{shown.code}</span>
            <span class="set-desc">{secondsLeft(shown.expires_at, now) > 0 ? `Expires in ${countdown(shown.expires_at, now)}` : "Expired"}, {shown.attempts_left} {shown.attempts_left === 1 ? "try" : "tries"} left</span>
            <span class="set-end">
              {#if secondsLeft(shown.expires_at, now) === 0}<Button size="sm" disabled={busy} onclick={() => run(showPairingCode)}>New code</Button>{/if}
              <Button size="sm" variant="ghost" disabled={busy} aria-label="Cancel pairing code" onclick={() => run(cancelPairing)}>Cancel</Button>
            </span>
          {/if}
        {:else}
          <span class="set-label" title="Shows a code for five minutes that the other device enters">Code</span>
          <span class="set-end"><Button size="sm" disabled={busy} onclick={() => run(showPairingCode)}>Show a code</Button></span>
        {/if}
      </div></li>
      <li>
        <form aria-label="Enter a code" onsubmit={(event) => { event.preventDefault(); void pair(); }}>
          {#if nearby.length}
            <div class="set-row">
              <span class="set-label">Nearby</span>
              <ul class="nearby" aria-label="Devices showing a code">
                {#each nearby as found (found.device_id)}
                  <li><Button size="sm" variant={pairAddress === found.address ? "outline" : "ghost"} aria-pressed={pairAddress === found.address} aria-label={`Pair with ${found.name}`} title={found.address} onclick={() => choose(found.address)}>{found.name}</Button></li>
                {/each}
              </ul>
            </div>
          {/if}
          <div class="set-row">
            <label class="set-label" for={`${uid}-address`} title="Choose Show a code on the other device, then type its address or pick it under Nearby">Other device</label>
            <input id={`${uid}-address`} aria-label="Device address" autocomplete="off" spellcheck="false" placeholder="192.168.1.20 or laptop.tailnet.ts.net" disabled={pairing} bind:value={pairAddress} />
            <input bind:this={codeInput} aria-label="Code shown on the other device" class="mono code" autocomplete="off" spellcheck="false" placeholder="ABC-DEF" disabled={pairing} value={pairCode} oninput={(event) => { pairCode = formatCode(event.currentTarget.value); event.currentTarget.value = pairCode; }} />
            <span class="set-end"><Button size="sm" intent="primary" type="submit" disabled={!canPair}>{pairing ? "Pairing…" : "Pair"}</Button></span>
          </div>
          {#if pairNotice}<p class="set-note" role="status">{pairNotice}</p>{/if}
          {#if pairError}<p class="set-note bad" role="alert">{pairError}</p>{/if}
        </form>
      </li>

      <li class="set-row section">
        <span class="set-label" title="Paired devices connect directly, end-to-end encrypted, never through a server. Both need rika! running to sync. Only notes sync.">Paired devices</span>
        {#if devices.peers.length}<span class="set-end"><Button size="sm" disabled={busy || device.paused} onclick={() => run(() => syncNow())}>Sync all now</Button></span>{/if}
      </li>
      {#each devices.peers as peer (peer.device_id)}
        <li data-device={peer.device_id}>
          <div class="set-row">
            <span class="set-label" title={about(peer)}>{peer.name}{#if peer.holds_history}<StatusDot state="unsaved" detail="Unsynced changes are keeping history from being compacted." />{/if}</span>
            <span class={`set-desc ${statusTone(peer.status)}`} data-status={peer.status}>{statusLabel(peer, now)}</span>
            <span class="set-end">
              <Button size="sm" disabled={busy || peer.status === "syncing" || device.paused} aria-label={`Sync ${peer.name} now`} onclick={() => run(() => syncNow(peer.device_id))}>Sync now</Button>
              <OverflowMenu label={`More actions for ${peer.name}`} items={[
                { label: "Edit address", disabled: busy, onselect: () => openAddress(peer) },
                { label: "Unpair", danger: true, disabled: busy, onselect: () => remove(peer) },
              ]} />
            </span>
          </div>
          {#if editingAddress === peer.device_id}
            <form class="set-row" onsubmit={(event) => { event.preventDefault(); void saveAddress(peer, addressDraft); }}>
              <label class="set-label" for={`${uid}-${peer.device_id}`}>Address</label>
              <input id={`${uid}-${peer.device_id}`} aria-label={`Address for ${peer.name}`} autocomplete="off" spellcheck="false" placeholder="192.168.1.20 or laptop.tailnet.ts.net" bind:value={addressDraft} />
              <span class="set-end">
                {#if peer.address}<Button size="sm" variant="ghost" disabled={busy} onclick={() => saveAddress(peer, null)}>Find automatically</Button>{/if}
                <Button size="sm" variant="ghost" onclick={() => { editingAddress = null; }}>Cancel</Button>
                <Button size="sm" intent="primary" type="submit" disabled={busy || !addressDraft.trim()}>Save</Button>
              </span>
            </form>
          {/if}
        </li>
      {:else}
        <li class="set-row"><span class="set-desc">No paired devices yet.</span></li>
      {/each}
    </ul>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</Panel>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .set-row { flex-wrap: wrap; }
  .inline { display: contents; }
  .section .set-label { color: var(--muted); font: 600 var(--fs-label) var(--font-ui); }
  .name { display: inline-flex; align-items: center; gap: 7px; color: var(--ink); }
  .mono { font-family: var(--font-code); font-variant-numeric: tabular-nums; }
  .big-code { font-family: var(--font-code); font-size: 20px; letter-spacing: .12em; }
  .nearby { display: flex; flex-wrap: wrap; gap: 6px; }
  input { flex: 1; min-width: 10rem; height: var(--control-h); font: inherit; padding: 0 8px; }
  input.code { flex: 0 1 7rem; min-width: 6rem; }
  .ok { color: var(--success); }
  .busy { color: var(--accent); }
  .bad { color: var(--error); }
</style>
