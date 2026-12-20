// Standard base64 with padding (RFC 4648 §4). Uint8Array.toBase64 is not in Node 24, which runs the unit tests.

// A multiple of 3, so every chunk but the last encodes without padding and the pieces join into one value.
const CHUNK_BYTES = 3 * 10_922;

// One character per byte value. Building each chunk's binary string from this table is about five times
// faster than spreading the chunk into String.fromCharCode, which held the main thread for half a second
// on a five-year backup with the CPU slowed four times.
const BYTE_CHARACTERS = Array.from({ length: 256 }, (_, byte) => String.fromCharCode(byte));

export function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let start = 0; start < bytes.length; start += CHUNK_BYTES) {
    const end = Math.min(bytes.length, start + CHUNK_BYTES);
    let binary = '';
    for (let index = start; index < end; index++) binary += BYTE_CHARACTERS[bytes[index]];
    parts.push(btoa(binary));
  }
  return parts.join('');
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// The 6-bit value of each ASCII character, -1 outside the alphabet.
const CHARACTER_VALUES = Int8Array.from({ length: 128 }, (_, code) => ALPHABET.indexOf(String.fromCharCode(code)));

/**
 * Throws on a length that is not a multiple of 4, on characters outside the base64 alphabet and on
 * padding anywhere but the end. Reads the text directly: going through atob's binary string held the
 * main thread about three times as long in Chromium.
 */
export function decodeBase64(text: string): Uint8Array<ArrayBuffer> {
  if (text.length % 4 !== 0) throw new SyntaxError('Base64 length is not a multiple of 4.');
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  const digits = text.length - padding;
  let written = 0;
  for (let index = 0; index < text.length; index += 4) {
    const group =
      (sextet(text, index) << 18) |
      (sextet(text, index + 1) << 12) |
      (index + 2 < digits ? sextet(text, index + 2) << 6 : 0) |
      (index + 3 < digits ? sextet(text, index + 3) : 0);
    bytes[written++] = group >> 16;
    if (written < bytes.length) bytes[written++] = (group >> 8) & 0xff;
    if (written < bytes.length) bytes[written++] = group & 0xff;
  }
  return bytes;
}

function sextet(text: string, index: number): number {
  const code = text.charCodeAt(index);
  const value = code < 128 ? CHARACTER_VALUES[code] : -1;
  if (value < 0) throw new SyntaxError('Not a base64 character.');
  return value;
}
