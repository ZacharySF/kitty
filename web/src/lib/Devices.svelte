<script lang="ts">
  import OverflowMenu from "./ui/OverflowMenu.svelte";
  import SettingSwitch from "./SettingSwitch.svelte";
  import { onMount } from "svelte";
  import {
    NAME_MAX, cancelPairing, codeComplete, countdown, deviceName, discoveryLabel, enterPairingCode, formatCode,
    listenLabel, loadDevices, pairable, pendingLabel, renameDevice, secondsLeft, setPaused,
    setPeerAddress, showPairingCode, statusLabel, statusTone, syncNow, unpair,
    type DevicesState, type Peer,
  } from "./devices";

  /** Settings → Devices and apps, the devices: this one, those it syncs notes with, and pairing another with a short code. */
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
  /** The form that enters another device's code; it also opens by itself while a nearby device shows one. */
  let entering = $state(false);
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
    pairing = true; pairError = ""; notice = "";
    generation += 1;
    try {
      const next = await enterPairingCode(pairCode, pairAddress);
      devices = next; now = Date.now();
      const added = next.peers.find((peer) => !before.has(peer.device_id));
      notice = added ? `Paired with ${added.name}.` : "Paired.";
      pairCode = ""; pairAddress = "";
      entering = false;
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

<section class="set-group" aria-label="Devices">
  <div class="set-head"><h2>Devices</h2></div>
  {#if devices}
    {@const device = devices.device}
    {#if editingName}
      <form class="set-row" onsubmit={(event) => { event.preventDefault(); void saveName(); }}>
        <label class="set-label" for={`${uid}-name`}>This device</label>
        <span class="set-end">
          <input id={`${uid}-name`} aria-label="Device name" {@attach (field) => field.focus()} autocomplete="off" maxlength={NAME_MAX} bind:value={nameDraft} />
          <button type="button" class="button" onclick={() => { editingName = false; }}>Cancel</button>
          <button type="submit" class="button primary" disabled={busy || !deviceName(nameDraft) || deviceName(nameDraft) === device.name}>Save</button>
        </span>
      </form>
    {:else}
      <div class="set-row">
        <span class="set-label">This device</span>
        <span class="set-desc">{device.name}</span>
        <span class="set-end"><button type="button" class="button" disabled={busy} aria-label="Rename this device" onclick={openName}>Rename</button></span>
      </div>
    {/if}
    {#if !device.listening}<p class="set-note bad" role="status">{listenLabel(device)}</p>{/if}
    {#if device.discovery === "error"}<p class="set-note bad" role="status">{discoveryLabel(device)}</p>{/if}
    <SettingSwitch label="Sync notes" note="Straight between paired devices" checked={!device.paused} disabled={busy} onchange={() => void run(() => setPaused(!device.paused))} />
    <ul class="rows" aria-label="Paired devices">
      {#each devices.peers as peer (peer.device_id)}
        <li data-device={peer.device_id}>
          <div class="set-row">
            <span class="set-label" title={about(peer)}>{peer.name}</span>
            <span class={["set-desc", { bad: statusTone(peer.status) === "bad" }]} data-status={peer.status}>{statusLabel(peer, now)}</span>
            <span class="set-end">
              <button type="button" class="text-button" disabled={busy || peer.status === "syncing" || device.paused} aria-label={`Sync ${peer.name} now`} onclick={() => run(() => syncNow(peer.device_id))}>Sync now</button>
              <OverflowMenu label={`More actions for ${peer.name}`} items={[
                { label: "Edit address", disabled: busy, onselect: () => openAddress(peer) },
                { label: "Unpair", danger: true, disabled: busy, onselect: () => remove(peer) },
              ]} />
            </span>
          </div>
          {#if peer.pending}<p class="set-note">{pendingLabel(peer.pending)}.</p>{/if}
          {#if editingAddress === peer.device_id}
            <form class="set-row" onsubmit={(event) => { event.preventDefault(); void saveAddress(peer, addressDraft); }}>
              <label class="set-label" for={`${uid}-${peer.device_id}`}>Address</label>
              <span class="set-end">
                {#if peer.address}<button type="button" class="text-button" disabled={busy} onclick={() => saveAddress(peer, null)}>Find automatically</button>{/if}
                <input id={`${uid}-${peer.device_id}`} aria-label={`Address for ${peer.name}`} autocomplete="off" spellcheck="false" placeholder="192.168.1.20 or laptop.tailnet.ts.net" bind:value={addressDraft} />
                <button type="button" class="button" onclick={() => { editingAddress = null; }}>Cancel</button>
                <button type="submit" class="button primary" disabled={busy || !addressDraft.trim()}>Save</button>
              </span>
            </form>
          {/if}
        </li>
      {/each}
    </ul>

    {#if devices.pairing}
      {@const shown = devices.pairing}
      <div class="set-row" role="group" aria-label="Show a code">
        {#if shown.paired}
          <span role="status">Paired with {shown.paired.name}.</span>
          <span class="set-end"><button type="button" class="button" disabled={busy} onclick={() => run(cancelPairing)}>Done</button></span>
        {:else}
          <span class="figure" aria-label={`Pairing code ${shown.code}`}>{shown.code}</span>
          <span class="set-desc">{secondsLeft(shown.expires_at, now) > 0 ? `Expires in ${countdown(shown.expires_at, now)}` : "Expired"}, {shown.attempts_left} {shown.attempts_left === 1 ? "try" : "tries"} left</span>
          <span class="set-end">
            {#if secondsLeft(shown.expires_at, now) === 0}<button type="button" class="button" disabled={busy} onclick={() => run(showPairingCode)}>New code</button>{/if}
            <button type="button" class="button" disabled={busy} aria-label="Cancel pairing code" onclick={() => run(cancelPairing)}>Cancel</button>
          </span>
        {/if}
      </div>
      {#if !shown.paired}<p class="set-note">Enter it on the other device. There, this device's fingerprint must read {device.fingerprint}.</p>{/if}
    {:else if entering || nearby.length}
      <form aria-label="Enter a code" onsubmit={(event) => { event.preventDefault(); void pair(); }}>
        {#if nearby.length}
          <div class="set-row">
            <span class="set-label">Showing a code</span>
            <ul class="set-end" aria-label="Devices showing a code">
              {#each nearby as found (found.device_id)}
                <li><button type="button" class="button" aria-pressed={pairAddress === found.address} aria-label={`Pair with ${found.name}`} title={found.address} onclick={() => choose(found.address)}>{found.name}</button></li>
              {/each}
            </ul>
          </div>
        {/if}
        <div class="set-row">
          <label class="set-label" for={`${uid}-address`}>Its address</label>
          <span class="set-end"><input id={`${uid}-address`} aria-label="Device address" autocomplete="off" spellcheck="false" placeholder="192.168.1.20 or laptop.tailnet.ts.net" disabled={pairing} bind:value={pairAddress} /></span>
        </div>
        <div class="set-row">
          <label class="set-label" for={`${uid}-code`}>Its code</label>
          <span class="set-end">
            <input id={`${uid}-code`} bind:this={codeInput} aria-label="Code shown on the other device" class="set-short" autocomplete="off" spellcheck="false" placeholder="ABC-DEF" disabled={pairing} value={pairCode} oninput={(event) => { pairCode = formatCode(event.currentTarget.value); event.currentTarget.value = pairCode; }} />
            {#if entering}<button type="button" class="button" onclick={() => { entering = false; pairError = ""; }}>Cancel</button>{/if}
            <button type="submit" class="button primary" disabled={!canPair}>{pairing ? "Pairing…" : "Pair"}</button>
          </span>
        </div>
        {#if pairError}<p class="set-note bad" role="alert">{pairError}</p>{/if}
      </form>
    {:else}
      <div class="set-row">
        <span class="set-label">Pair a device</span>
        <span class="set-end">
          <button type="button" class="button" onclick={() => { entering = true; notice = ""; }}>Enter a code</button>
          <button type="button" class="button" disabled={busy} onclick={() => run(showPairingCode)}>Show a code</button>
        </span>
      </div>
    {/if}
    <details class="set-more">
      <summary>More</summary>
      <div class="set-row"><span class="set-label">Fingerprint</span><span class="set-end">{device.fingerprint}</span></div>
      <div class="set-row"><span class="set-label">Addresses</span><span class="set-end words">{device.addresses.join(", ") || "None"}</span></div>
      <div class="set-row"><span class="set-label">Nearby devices</span><span class="set-end words">{discoveryLabel(device)}</span></div>
    </details>
  {:else if !error}<p class="set-note" role="status">Loading…</p>{/if}
  {#if notice}<p class="set-note" role="status">{notice}</p>{/if}
  {#if error}<p class="set-note bad" role="alert">{error}</p>{/if}
</section>

<style>
  .figure {
    min-width: 150px;
    color: var(--ink);
    font-size: 24px;
    user-select: all;
  }
  ul.set-end {
    margin-block: 0;
    padding: 0;
    list-style: none;
  }
</style>
