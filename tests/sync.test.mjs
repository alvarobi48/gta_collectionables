// How marks from two devices are merged (public/js/sync.js). The database applies the same rule
// (sync_progress in supabase/schema.sql, checked by supabase/selftest.sql).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeMarks, readMarks, validMark } from '../public/js/sync.js';

test('for each collectible the later change wins, whichever side it is on', () => {
  const phone = { 'a-001': [1, 100], 'a-002': [1, 300], 'a-003': [0, 50] };
  const laptop = { 'a-001': [0, 200], 'a-002': [0, 250], 'a-004': [1, 10] };
  const expected = { 'a-001': [0, 200], 'a-002': [1, 300], 'a-003': [0, 50], 'a-004': [1, 10] };
  assert.deepEqual(mergeMarks(phone, laptop), expected);
  assert.deepEqual(mergeMarks(laptop, phone), expected, 'the order of merging does not matter');
});

test('marks from before accounts existed (time 0) lose to any dated change and survive otherwise', () => {
  assert.deepEqual(mergeMarks({ 'a-001': [1, 0] }, { 'a-001': [0, 5] }), { 'a-001': [0, 5] });
  assert.deepEqual(mergeMarks({ 'a-001': [1, 0] }, {}), { 'a-001': [1, 0] });
  assert.deepEqual(mergeMarks({}, { 'a-001': [1, 0] }), { 'a-001': [1, 0] });
});

test('a tie keeps what this device has, and the inputs are left alone', () => {
  const mine = { 'a-001': [1, 7] };
  const theirs = { 'a-001': [0, 7] };
  assert.deepEqual(mergeMarks(mine, theirs), { 'a-001': [1, 7] });
  assert.deepEqual(mine, { 'a-001': [1, 7] });
  assert.deepEqual(theirs, { 'a-001': [0, 7] });
});

test('malformed marks are dropped rather than trusted', () => {
  assert.equal(validMark([1, 5]), true);
  for (const bad of [[2, 5], [1], [1, -1], [1, '5'], [1, NaN], 'yes', null, [1, 5, 6]]) assert.equal(validMark(bad), false, JSON.stringify(bad));
  assert.deepEqual(mergeMarks({ 'a-001': [1, 1] }, { 'a-001': [0, 'later'], 'a-002': 'yes' }), { 'a-001': [1, 1] });
  assert.deepEqual(readMarks({ 'a-001': [1, 5], 'Not An Id': [1, 5], 'a-002': [3, 5], 'a-003': [0, 9] }), { 'a-001': [1, 5], 'a-003': [0, 9] });
  assert.deepEqual(readMarks(null), {});
  assert.deepEqual(readMarks([[1, 5]]), {});
});
