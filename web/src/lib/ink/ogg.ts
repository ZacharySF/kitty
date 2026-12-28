/**
 * Opus packets as an Ogg file that grows by whole pages: whatever is there of it plays, and is found by its time, also when
 * the computer goes out in the middle of a word. The engine of the desktop window has no recorder that writes files.
 */
const RATE = 48_000;
const table = Uint32Array.from({ length: 256 }, (_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });
function checksum(page: Uint8Array): number {
  let crc = 0;
  for (const byte of page) crc = ((crc << 8) ^ table[((crc >>> 24) ^ byte) & 255]) >>> 0;
  return crc;
}
/** How long a packet sounds, in samples of 48 kHz: its first byte says it. */
export function lengthOf(packet: Uint8Array): number {
  if (!packet.length) return 0;
  const kind = packet[0] >> 3, frame = kind < 12 ? [480, 960, 1920, 2880][kind & 3] : kind < 16 ? [480, 960][kind & 1] : [120, 240, 480, 960][kind & 3];
  return frame * [1, 2, 2, (packet[1] ?? 0) & 63][packet[0] & 3];
}

export class Ogg {
  #serial: number;
  #pages = 0;
  /** Where the last page ended, in samples. */
  #at = 0;
  /** `skip`: how many samples the encoder needs to settle; they are not heard. */
  constructor(serial: number) { this.#serial = serial >>> 0; }
  /** The two pages a file begins with. `skip`: the samples at the start that only settle the decoder. */
  head(skip: number): Uint8Array {
    const id = new Uint8Array(19), view = new DataView(id.buffer), name = new TextEncoder().encode("rika!"), tags = new Uint8Array(16 + name.length);
    id.set(new TextEncoder().encode("OpusHead"));
    id[8] = 1;
    id[9] = 1;
    view.setUint16(10, skip, true);
    view.setUint32(12, 16_000, true);
    tags.set(new TextEncoder().encode("OpusTags"));
    new DataView(tags.buffer).setUint32(8, name.length, true);
    tags.set(name, 12);
    return joined([this.#page([id], 0, 2), this.#page([tags], 0, 0)]);
  }
  /** What was heard since, in whole pages. */
  body(packets: readonly Uint8Array[]): Uint8Array {
    const pages: Uint8Array[] = [];
    for (let i = 0; i < packets.length; i += 50) {
      const some = packets.slice(i, i + 50);
      for (const packet of some) this.#at += lengthOf(packet);
      pages.push(this.#page(some, this.#at, 0));
    }
    return joined(pages);
  }
  #page(packets: readonly Uint8Array[], at: number, flags: number): Uint8Array {
    const laces: number[] = [];
    for (const { length } of packets) { for (let left = length; ; left -= 255) { laces.push(Math.min(255, left)); if (left < 255) break; } }
    const page = new Uint8Array(27 + laces.length + packets.reduce((all, { length }) => all + length, 0)), view = new DataView(page.buffer);
    page.set(new TextEncoder().encode("OggS"));
    page[5] = flags;
    view.setBigUint64(6, BigInt(at), true);
    view.setUint32(14, this.#serial, true);
    view.setUint32(18, this.#pages++, true);
    page[26] = laces.length;
    page.set(laces, 27);
    let place = 27 + laces.length;
    for (const packet of packets) { page.set(packet, place); place += packet.length; }
    view.setUint32(22, checksum(page), true);
    return page;
  }
  /** How long it is so far, in ms. */
  get long() { return (this.#at / RATE) * 1000; }
}
export function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}
