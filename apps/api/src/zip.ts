import { once } from 'node:events';
import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { crc32, createDeflateRaw } from 'node:zlib';

/** A plain zip file counts its contents with 16 bits. */
export const MOST_ENTRIES = 65_535;

/** A text that is made piece by piece. Only its compressed form stays in memory. */
export class Packed {
  crc = 0;
  size = 0;
  readonly parts: Buffer[] = [];
  private readonly deflate = createDeflateRaw();

  constructor() {
    this.deflate.on('data', (part: Buffer) => this.parts.push(part));
  }
  async add(text: string) {
    const data = Buffer.from(text);
    this.crc = crc32(data, this.crc);
    this.size += data.length;
    if (!this.deflate.write(data)) await once(this.deflate, 'drain');
  }
  async end() {
    this.deflate.end();
    await finished(this.deflate);
    return this;
  }
}

/** Writes a zip file while it is being sent, one entry after the other. */
export class Zip {
  private at = 0;
  private readonly entries: Buffer[] = [];

  constructor(private readonly out: Writable, private readonly when: Date) {}

  private async send(data: Uint8Array) {
    if (this.out.destroyed) throw new Error('The person stopped the download.');
    this.at += data.length;
    // Waits for a slow connection instead of filling the memory. Stops waiting if it breaks.
    if (!this.out.write(data)) await new Promise<void>((resolve, reject) => {
      const done = () => { this.out.off('drain', done).off('close', done); if (this.out.destroyed) reject(new Error('The person stopped the download.')); else resolve(); };
      this.out.on('drain', done).on('close', done);
    });
  }

  /** Images and PDFs are compressed already, so they are stored as they are. */
  async add(name: string, content: Packed | Uint8Array) {
    const packed = content instanceof Packed;
    const parts = packed ? content.parts : [content];
    const path = Buffer.from(name);
    const when = this.when;
    // The same 26 bytes stand before the entry and in the list at the end.
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(0x0800, 2); // names are UTF-8
    facts.writeUInt16LE(packed ? 8 : 0, 4);
    facts.writeUInt16LE((when.getUTCHours() << 11) | (when.getUTCMinutes() << 5) | (when.getUTCSeconds() >> 1), 6);
    facts.writeUInt16LE(((when.getUTCFullYear() - 1980) << 9) | ((when.getUTCMonth() + 1) << 5) | when.getUTCDate(), 8);
    facts.writeUInt32LE(packed ? content.crc : crc32(content), 10);
    facts.writeUInt32LE(parts.reduce((sum, part) => sum + part.length, 0), 14);
    facts.writeUInt32LE(packed ? content.size : content.length, 18);
    facts.writeUInt16LE(path.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(this.at, 10);
    this.entries.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, tail, path]));
    await this.send(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), facts, path]));
    for (const part of parts) await this.send(part);
  }

  async end() {
    const [start, list] = [this.at, Buffer.concat(this.entries)];
    const last = Buffer.alloc(22);
    last.write('PK\x05\x06', 'latin1');
    last.writeUInt16LE(this.entries.length, 8);
    last.writeUInt16LE(this.entries.length, 10);
    last.writeUInt32LE(list.length, 12);
    last.writeUInt32LE(start, 16);
    await this.send(Buffer.concat([list, last]));
    this.out.end();
  }
}
