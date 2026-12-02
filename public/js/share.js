// Packs a set of collectible ids into a short text that fits in a link, and back.
// Ids look like "hidden-package-012": a name, a dash, a zero-padded number. Ids that share a name and
// a number of digits become one bit set (bit n = number n), so a full progress of two thousand ids is
// about a thousand characters instead of forty thousand. The ids themselves are kept, not their
// position in today's list, because the list changes whenever the map data is updated.
//
//   1~<name>.<digits>.<bits in base64url>~…~!<id that does not fit the pattern>
//
// Names and loose ids are percent-encoded, with ".", "~" and "!" escaped too, so those three only
// ever appear as separators. Pure: no DOM dependencies, so the Node tests import it.

const VERSION = '1';
const MAX_NUMBER = 9999; // a larger number goes in as a loose id rather than a huge bit set
const MAX_IDS = 20000; // refuse to unpack more than this from a link

const escapeText = (text) => encodeURIComponent(text).replace(/[.~!]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('bad characters');
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

/** The ids as one compact string made only of characters that are safe after the # of a link. */
export function encodeIds(ids) {
  const groups = new Map(); // "name\ndigits" -> numbers
  const loose = [];
  for (const id of new Set(ids)) {
    const match = /^(.+)-(\d{1,6})$/.exec(id);
    if (!match || Number(match[2]) > MAX_NUMBER) {
      loose.push(id);
      continue;
    }
    const key = `${match[1]}\n${match[2].length}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(Number(match[2]));
  }
  const parts = [...groups.keys()].sort().map((key) => {
    const [name, digits] = key.split('\n');
    const numbers = groups.get(key);
    const bits = new Uint8Array((Math.max(...numbers) >> 3) + 1);
    for (const n of numbers) bits[n >> 3] |= 1 << (n & 7);
    return `${escapeText(name)}.${digits}.${toBase64Url(bits)}`;
  });
  for (const id of loose.sort()) parts.push(`!${escapeText(id)}`);
  return [VERSION, ...parts].join('~');
}

/** The ids packed by encodeIds. Throws an Error when the text is not one of ours. */
export function decodeIds(text) {
  const [version, ...parts] = String(text).split('~');
  if (version !== VERSION) throw new Error('unknown version');
  const ids = [];
  for (const part of parts) {
    if (part.startsWith('!')) {
      ids.push(decodeURIComponent(part.slice(1)));
    } else {
      const fields = part.split('.');
      const digits = Number(fields[1]);
      if (fields.length !== 3 || !Number.isInteger(digits) || digits < 1 || digits > 6) throw new Error('bad group');
      const name = decodeURIComponent(fields[0]);
      const bits = fromBase64Url(fields[2]);
      if (bits.length * 8 > MAX_NUMBER + 8) throw new Error('group too large');
      for (let n = 0; n < bits.length * 8; n++) {
        if (bits[n >> 3] & (1 << (n & 7))) ids.push(`${name}-${String(n).padStart(digits, '0')}`);
      }
    }
    if (ids.length > MAX_IDS) throw new Error('too many ids');
  }
  return ids;
}
