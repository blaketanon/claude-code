import { bytesEqual, concatBytes, fromBase64, fromHex, toBase64, toBase64Url, toHex, utf8Decode, utf8Encode } from './bytes';

describe('bytes', () => {
  it('encodes base64 like the RFC 4648 vectors', () => {
    const vectors: [string, string][] = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];
    for (const [text, encoded] of vectors) {
      expect(toBase64(utf8Encode(text))).toBe(encoded);
      expect(utf8Decode(fromBase64(encoded))).toBe(text);
    }
  });

  it('round-trips every byte value through base64, base64url and hex', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(bytesEqual(fromBase64(toBase64(all)), all)).toBe(true);
    expect(bytesEqual(fromBase64(toBase64Url(all)), all)).toBe(true);
    expect(bytesEqual(fromHex(toHex(all)), all)).toBe(true);
    expect(toBase64Url(all)).not.toMatch(/[+/=]/);
  });

  it('a 32-byte install id is 43 base64url characters', () => {
    expect(toBase64Url(new Uint8Array(32).fill(255))).toHaveLength(43);
  });

  it('round-trips UTF-8 including astral characters, and matches Node', () => {
    const text = 'café — 日本語 🌅 {{name}}';
    expect(utf8Decode(utf8Encode(text))).toBe(text);
    expect(toHex(utf8Encode(text))).toBe(Buffer.from(text, 'utf8').toString('hex'));
  });

  it('rejects malformed input instead of guessing', () => {
    expect(() => fromBase64('not base64!')).toThrow(TypeError);
    expect(() => fromHex('abc')).toThrow(TypeError);
    expect(() => utf8Decode(Uint8Array.of(0xff, 0xfe))).toThrow(TypeError);
    expect(() => utf8Decode(Uint8Array.of(0xe2, 0x82))).toThrow(TypeError);
  });

  it('concatenates and compares', () => {
    expect(toHex(concatBytes(Uint8Array.of(1, 2), new Uint8Array(0), Uint8Array.of(3)))).toBe('010203');
    expect(bytesEqual(Uint8Array.of(1, 2), Uint8Array.of(1, 3))).toBe(false);
    expect(bytesEqual(Uint8Array.of(1, 2), Uint8Array.of(1, 2, 3))).toBe(false);
  });
});
