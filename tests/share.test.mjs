// The text that carries a progress inside a link (public/js/share.js).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeIds, encodeIds } from '../public/js/share.js';

const sorted = (list) => [...list].sort();

test('ids survive the round trip, whatever their shape', () => {
  const ids = [
    'hidden-package-001',
    'hidden-package-289',
    'hidden-package-000',
    'card-vice-city-flamingos-033',
    'meteorite-07', // same name could exist with another number of digits
    'meteorite-007',
    'odd.name~with!marks-012',
    'no-number-at-the-end',
    'plain',
    'huge-number-123456',
    'ñandú-004',
  ];
  const text = encodeIds(ids);
  assert.match(text, /^[A-Za-z0-9_.~!%-]+$/, 'only characters that are safe in the fragment of a link');
  assert.deepEqual(sorted(decodeIds(text)), sorted(ids));
});

test('nothing marked is still a valid text, and duplicates collapse', () => {
  assert.deepEqual(decodeIds(encodeIds([])), []);
  assert.deepEqual(decodeIds(encodeIds(['a-001', 'a-001'])), ['a-001']);
});

test('a text that is not ours is refused instead of guessed at', () => {
  for (const bad of ['', '2~a.3.AA', '1~a.3', '1~a.9.AA', '1~a.3.*not base64*', 'hello', `1~a.3.${'A'.repeat(4000)}`]) {
    assert.throws(() => decodeIds(bad), `accepted ${JSON.stringify(bad.slice(0, 30))}`);
  }
});

const stopsFile = new URL('../public/generated/stops.json', import.meta.url);
test('generated data: every collectible marked still fits in a link', { skip: !existsSync(stopsFile) }, () => {
  const ids = JSON.parse(readFileSync(stopsFile, 'utf8')).stops.map((s) => s.id);
  const text = encodeIds(ids);
  assert.deepEqual(sorted(decodeIds(text)), sorted(ids));
  assert.ok(text.length < 4000, `the link text is ${text.length} characters long`);
});
