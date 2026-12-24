/** Just enough audio parsing to answer WAV without ffmpeg, and to know how long a recording is. */

const tag = (b: Buffer, at: number): string => b.toString('latin1', at, at + 4);
export const isWav = (b: Buffer): boolean => b.length >= 12 && tag(b, 0) === 'RIFF' && tag(b, 8) === 'WAVE';

/** Headerless 16-bit mono samples, little-endian, as a WAV file. */
export function wrapPcm(pcm: Buffer, rate: number): Buffer {
  const data = pcm.subarray(0, pcm.length - (pcm.length % 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

interface Layout { bytesPerSecond: number; dataAt: number; dataSize: number }

function layout(b: Buffer): Layout | null {
  if (!isWav(b)) return null;
  let bytesPerSecond = 0;
  for (let at = 12; at + 8 <= b.length; ) {
    const size = b.readUInt32LE(at + 4);
    if (tag(b, at) === 'fmt ' && at + 24 <= b.length) bytesPerSecond = b.readUInt32LE(at + 16);
    if (tag(b, at) === 'data') return { bytesPerSecond, dataAt: at + 8, dataSize: size };
    at += 8 + size + (size & 1);
  }
  return null;
}

/** Servers that stream a WAV cannot know its length and write 0 or 0xFFFFFFFF: put the real sizes in. Null if there is no sound in it. */
export function repairWav(b: Buffer): Buffer | null {
  const found = layout(b);
  if (!found || b.length <= found.dataAt) return null;
  const there = b.length - found.dataAt;
  const open = found.dataSize === 0 || found.dataSize > there;
  if (!open && b.readUInt32LE(4) === b.length - 8) return b;
  const out = Buffer.from(b);
  if (open) out.writeUInt32LE(there, found.dataAt - 4);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

/** Whatever a provider sent, as a WAV file. `pcmRate` is set when raw samples were asked for. Null when it is something else. */
export function toWav(b: Buffer, contentType = '', pcmRate?: number): Buffer | null {
  if (isWav(b)) return repairWav(b);
  if (pcmRate === undefined || b.length < 2 || /mpeg|mp3|ogg|flac|json|text/i.test(contentType) || /^(ID3|OggS|fLaC|RIFF|\{")/.test(b.toString('latin1', 0, 4))) return null;
  return wrapPcm(b, pcmRate);
}

// ---------------------------------------------------------------------------------------------- length of a recording

/** An EBML number; `size` numbers drop their length marker. Null at the end of the data. */
function vint(b: Buffer, at: number, size: boolean): { value: number; length: number; unknown: boolean } | null {
  const first = b[at];
  if (!first) return null;
  const length = Math.clz32(first) - 23;
  if (at + length > b.length) return null;
  let value = size ? first & (0xff >> length) : first;
  let ones = (first & (0xff >> length)) === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + b[at + i];
    ones &&= b[at + i] === 0xff;
  }
  return { value, length, unknown: size && ones };
}

/** The time of the last block. What a browser records has no duration in its header. */
function webmSeconds(b: Buffer): number {
  const [SEGMENT, CLUSTER, TIMECODE, SIMPLE_BLOCK, BLOCK_GROUP, BLOCK] = [0x18538067, 0x1f43b675, 0xe7, 0xa3, 0xa0, 0xa1];
  let last = 0;
  let cluster = 0;
  for (let at = 0; at < b.length; ) {
    const id = vint(b, at, false);
    const size = id && vint(b, at + id.length, true);
    if (!id || !size) break;
    const body = at + id.length + size.length;
    if (id.value === SEGMENT || id.value === CLUSTER || id.value === BLOCK_GROUP) {
      at = body; // look inside; these may be of unknown size
      continue;
    }
    if (size.unknown) break;
    if (id.value === TIMECODE && size.value <= 6 && body + size.value <= b.length) cluster = size.value ? b.readUIntBE(body, size.value) : 0;
    if ((id.value === SIMPLE_BLOCK || id.value === BLOCK) && body + 4 <= b.length) {
      const track = vint(b, body, true);
      if (track && body + track.length + 2 <= b.length) last = Math.max(last, cluster + b.readInt16BE(body + track.length));
    }
    at = body + size.value;
  }
  return last / 1000;
}

/** Position of the last page; Opus always counts at 48 kHz. */
function oggSeconds(b: Buffer): number {
  const at = b.lastIndexOf('OggS');
  if (at < 0 || at + 14 > b.length) return 0;
  const samples = Number(b.readBigInt64LE(at + 6));
  return samples > 0 ? samples / 48_000 : 0;
}

/** Seconds of sound in a recording, 0 when its format is not understood (MP4, as older Safari records). */
export function audioSeconds(b: Buffer): number {
  const wav = layout(b);
  if (wav) return wav.bytesPerSecond ? Math.min(wav.dataSize || Infinity, b.length - wav.dataAt) / wav.bytesPerSecond : 0;
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return webmSeconds(b);
  return b.length > 4 && tag(b, 0) === 'OggS' ? oggSeconds(b) : 0;
}
