// How progress is merged between devices. A "mark" is [1 or 0, time in ms]: whether a collectible is
// collected, and when that last changed; marks are kept in an object by collectible id. Marks from
// before accounts existed have time 0, so any later change beats them. The same rule runs in the
// database (sync_progress in supabase/schema.sql): for each collectible, the later change wins.
// Pure: no DOM dependencies, so the Node tests and tests/fake_supabase.mjs import it.

/** The ids the database accepts (the same pattern as in supabase/schema.sql). */
export const MARK_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

export const validMark = (mark) => Array.isArray(mark) && mark.length === 2 && (mark[0] === 0 || mark[0] === 1) && Number.isFinite(mark[1]) && mark[1] >= 0;

/** A clean copy of marks read from storage or from the network: anything malformed is dropped. */
export function readMarks(data) {
  const out = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const [id, mark] of Object.entries(data)) {
    if (MARK_ID.test(id) && validMark(mark)) out[id] = [mark[0], mark[1]];
  }
  return out;
}

/**
 * Both sets of marks as one: for each collectible the later change wins, and a tie keeps `mine`.
 * Neither argument is modified. When no two times are equal the result does not depend on the order
 * things are merged in, which is what lets devices sync in any order and still agree.
 */
export function mergeMarks(mine, theirs) {
  const out = { ...mine };
  for (const [id, mark] of Object.entries(theirs || {})) {
    if (!validMark(mark)) continue;
    const have = out[id];
    if (!have || mark[1] > have[1]) out[id] = [mark[0], mark[1]];
  }
  return out;
}
