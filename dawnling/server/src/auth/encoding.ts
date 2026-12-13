// Byte, base64 and HMAC helpers on Web-standard APIs only (TextEncoder, atob / btoa, crypto.subtle), so
// everything that imports them stays runtime-agnostic. Nothing here logs or throws with its input in the
// message: the inputs are keys, install ids and signatures.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

export function utf8Decode(bytes: Uint8Array): string | null {
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

/** Standard base64 with padding. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** base64url without padding (RFC 4648 section 5). */
export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const BASE64_ANY_PATTERN = /^[A-Za-z0-9+/_-]*={0,2}$/;

/**
 * Decodes standard base64 or base64url, with or without padding. Returns null for anything else
 * (characters outside both alphabets, an impossible length), never a partial result.
 */
export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64_ANY_PATTERN.test(text)) return null;
  const unpadded = text.replace(/=+$/, '');
  if (unpadded.length % 4 === 1) return null;
  const standard = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** A random identifier: base64url of `byteLength` random bytes (16 bytes = 22 characters). */
export function randomId(byteLength = 16): string {
  return bytesToBase64Url(randomBytes(byteLength));
}

/** The key type is whatever this runtime's WebCrypto returns; no DOM or Node type is named. */
function importHmacKey(key: Uint8Array<ArrayBuffer>, usage: 'sign' | 'verify') {
  return crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  // `crypto.subtle` wants a view over a plain ArrayBuffer; copying also detaches us from the caller's buffer.
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy;
}

export async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array<ArrayBuffer>> {
  const cryptoKey = await importHmacKey(toArrayBufferView(key), 'sign');
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, utf8(message)));
}

/** base64url (no padding) of HMAC-SHA256(key, UTF-8 bytes of `message`). */
export async function hmacSha256Base64Url(key: Uint8Array, message: string): Promise<string> {
  return bytesToBase64Url(await hmacSha256(key, message));
}

/**
 * Checks a base64url MAC in constant time (`crypto.subtle.verify`). False for a malformed MAC as well as
 * for a wrong one.
 */
export async function verifyHmacSha256Base64Url(key: Uint8Array, message: string, macBase64Url: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]+$/.test(macBase64Url)) return false;
  const mac = base64ToBytes(macBase64Url);
  if (mac === null || mac.length !== 32) return false;
  const cryptoKey = await importHmacKey(toArrayBufferView(key), 'verify');
  return crypto.subtle.verify('HMAC', cryptoKey, mac, utf8(message));
}

export async function sha256Hex(text: string): Promise<string> {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text))));
}
