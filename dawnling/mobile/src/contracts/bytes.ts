// Byte helpers with no platform dependency (no Buffer, atob or TextDecoder): the same result under Hermes,
// in a browser and in Node. Pure: no react, react-native or expo import.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encode(bytes: Uint8Array, alphabet: string, pad: boolean): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : pad ? '=' : '';
    out += i + 2 < bytes.length ? alphabet[c & 63] : pad ? '=' : '';
  }
  return out;
}

/** Standard base64 with padding (registry payloads and signatures, backup envelopes). */
export function toBase64(bytes: Uint8Array): string {
  return encode(bytes, B64, true);
}
/** base64url without padding (install id, turn signatures). */
export function toBase64Url(bytes: Uint8Array): string {
  return encode(bytes, B64_URL, false);
}

/** Decodes standard base64 or base64url, with or without padding. Throws on any other character. */
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of clean) {
    let value = B64.indexOf(char);
    if (value === -1) value = B64_URL.indexOf(char);
    if (value === -1) throw new TypeError('not base64');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index] = (buffer >> bits) & 0xff;
      index += 1;
    }
  }
  return out.subarray(0, index);
}

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}
export function fromHex(text: string): Uint8Array {
  if (text.length % 2 !== 0 || /[^0-9a-f]/i.test(text)) throw new TypeError('not hex');
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return Uint8Array.from(out);
}
/** Throws on malformed UTF-8 (a decrypted backup with the wrong key must not decode to rubbish silently). */
export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  const continuation = (): number => {
    const byte = bytes[i];
    if (i >= bytes.length || (byte & 0xc0) !== 0x80) throw new TypeError('malformed UTF-8');
    i += 1;
    return byte & 63;
  };
  while (i < bytes.length) {
    const byte = bytes[i];
    i += 1;
    let code: number;
    if (byte < 0x80) code = byte;
    else if ((byte & 0xe0) === 0xc0) code = ((byte & 31) << 6) | continuation();
    else if ((byte & 0xf0) === 0xe0) code = ((byte & 15) << 12) | (continuation() << 6) | continuation();
    else if ((byte & 0xf8) === 0xf0) code = ((byte & 7) << 18) | (continuation() << 12) | (continuation() << 6) | continuation();
    else throw new TypeError('malformed UTF-8');
    out += String.fromCodePoint(code);
  }
  return out;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
