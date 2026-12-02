// The page's texts: every language has the same keys and placeholders, and every key the page asks
// for exists (and the other way round, so the dictionaries do not collect dead texts).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { CONFIG } from '../public/js/config.js';
import { LANGUAGES, MESSAGES, language, pickLanguage, setLanguage, t } from '../public/js/i18n.js';

const root = new URL('../public/', import.meta.url);
const scripts = readdirSync(new URL('js/', root))
  .filter((name) => name.endsWith('.js') && name !== 'i18n.js')
  .map((name) => readFileSync(new URL(`js/${name}`, root), 'utf8'));
const html = readFileSync(new URL('index.html', root), 'utf8');

/** The keys named as string literals in the first argument of each t(...) call, e.g. t(a ? 'x' : 'y', {...}). */
function keysInCalls(source) {
  const keys = [];
  for (const call of source.matchAll(/(?<![\w.$])t\(/g)) {
    let depth = 0;
    let end = call.index + call[0].length;
    for (; end < source.length; end++) {
      const ch = source[end];
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') {
        if (depth === 0) break;
        depth--;
      } else if (ch === ',' && depth === 0) break;
    }
    const argument = source.slice(call.index + call[0].length, end);
    for (const literal of argument.matchAll(/'([^'\n]+)'/g)) keys.push(literal[1]);
  }
  return keys;
}

// Keys built at run time: t(`kind.${k}`), t(`group.${key}`), t(`basemap.${name}`), t(`list.${show}`).
const dynamic = [
  ...[0, 1, 2, 3, 4, 5].map((k) => `kind.${k}`),
  ...CONFIG.routeGroups.map((group) => `group.${group.key}`),
  ...Object.keys(CONFIG.baseMaps).map((name) => `basemap.${name}`),
  ...['pending', 'found', 'all'].map((show) => `list.${show}`),
];

const used = new Set(dynamic);
for (const source of scripts) for (const key of keysInCalls(source)) used.add(key);
for (const match of html.matchAll(/data-i18n="([^"]+)"/g)) used.add(match[1]);
for (const match of html.matchAll(/data-i18n-attrs="([^"]+)"/g)) {
  for (const pair of match[1].split(',')) used.add(pair.split('=')[1].trim());
}

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('every language has the same keys and the same placeholders', () => {
  const reference = Object.keys(MESSAGES.es).sort();
  for (const code of Object.keys(LANGUAGES)) {
    assert.ok(MESSAGES[code], `no texts for ${code}`);
    assert.deepEqual(Object.keys(MESSAGES[code]).sort(), reference, `keys of ${code}`);
    for (const key of reference) {
      assert.deepEqual(placeholders(MESSAGES[code][key]), placeholders(MESSAGES.es[key]), `placeholders of ${key} in ${code}`);
      assert.ok(MESSAGES[code][key].trim(), `${key} is empty in ${code}`);
    }
  }
});

test('every text the page asks for exists, and none is left unused', () => {
  assert.ok(used.size > 100, 'the scan found suspiciously few keys');
  const known = new Set(Object.keys(MESSAGES.es));
  assert.deepEqual(
    [...used].filter((key) => !known.has(key)),
    [],
    'asked for but missing',
  );
  assert.deepEqual(
    [...known].filter((key) => !used.has(key)),
    [],
    'defined but never used',
  );
});

test('t fills placeholders and follows the chosen language', () => {
  const before = language();
  try {
    setLanguage('en');
    assert.equal(t('hint.some', { n: 3, total: 15 }), '3 of 15');
    setLanguage('es');
    assert.equal(t('hint.some', { n: 3, total: 15 }), '3 de 15');
    assert.equal(t('no.such.key'), 'no.such.key');
    assert.equal(setLanguage('toString'), 'es', 'an unknown code leaves the language as it was');
  } finally {
    setLanguage(before);
  }
});

test("the starting language is the saved one, else the browser's, else English", () => {
  assert.equal(pickLanguage('en', ['es-ES']), 'en');
  assert.equal(pickLanguage(null, ['ca-ES', 'es-ES', 'en']), 'es');
  assert.equal(pickLanguage('klingon', ['en-GB']), 'en');
  assert.equal(pickLanguage(null, ['fr-FR']), 'en');
  assert.equal(pickLanguage('constructor', []), 'en');
});
