import { decodeBase64, encodeBase64 } from './base64';

const text = new TextEncoder();
const bytesOf = (value: string) => text.encode(value);

// RFC 4648 §10.
const VECTORS: [string, string][] = [
  ['', ''],
  ['f', 'Zg=='],
  ['fo', 'Zm8='],
  ['foo', 'Zm9v'],
  ['foob', 'Zm9vYg=='],
  ['fooba', 'Zm9vYmE='],
  ['foobar', 'Zm9vYmFy'],
];

describe('base64', () => {
  it.each(VECTORS)('encodes and decodes the RFC 4648 vector %j', (plain, encoded) => {
    expect(encodeBase64(bytesOf(plain))).toBe(encoded);
    expect(Array.from(decodeBase64(encoded))).toEqual(Array.from(bytesOf(plain)));
  });

  it('round-trips every byte value across chunk boundaries', () => {
    const bytes = Uint8Array.from({ length: 3 * 10_922 * 2 + 1 }, (_, index) => (index * 7) % 256);
    const encoded = encodeBase64(bytes);
    expect(encoded).toBe(btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')));
    expect(decodeBase64(encoded)).toEqual(bytes);
  });

  it.each(['Zg', 'Zm9vY', 'Zm 9v', 'Zm9v\n', 'Zm9-', 'Zm9_', 'Zé==', '====', 'Z===', 'Zg=a', 'Zg==Zm9v'])(
    'refuses %j',
    (encoded) => {
      expect(() => decodeBase64(encoded)).toThrow();
    },
  );
});
