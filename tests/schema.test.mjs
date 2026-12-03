// Runs supabase/schema.sql and supabase/selftest.sql against an in-process Postgres (PGlite) with a
// small stand-in for Supabase's auth and storage schemas (tests/supabase_stub.sql).
// Needs `npm install`; without it these tests are skipped.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const { PGlite } = await import('@electric-sql/pglite').catch(() => ({}));
const skip = PGlite ? false : 'run `npm install` to enable the database tests';

async function database() {
  const db = new PGlite();
  await db.exec(read('./supabase_stub.sql'));
  await db.exec(read('../supabase/schema.sql'));
  return db;
}

async function selftest(db) {
  const results = await db.exec(read('../supabase/selftest.sql'));
  return results[results.length - 1].rows[0].result;
}

test('schema: the access rules pass their self-test', { skip }, async () => {
  const db = await database();
  const result = await selftest(db);
  assert.match(result, /^OK: \d+ checks passed/, result);
  // the self-test must leave nothing behind
  const left = await db.query(`
    select (select count(*) from public.photos) + (select count(*) from storage.objects)
         + (select count(*) from auth.users) + (select count(*) from private.admins)
         + (select count(*) from public.progress) as n`);
  assert.equal(Number(left.rows[0].n), 0);
  const role = await db.query('select current_user');
  assert.equal(role.rows[0].current_user, 'postgres');
});

test('schema: running schema.sql twice is harmless', { skip }, async () => {
  const db = await database();
  await db.exec(read('../supabase/schema.sql'));
  assert.match(await selftest(db), /^OK:/);
});

// The self-test is only worth something if it notices broken rules.
const holes = {
  'anyone signed in may insert any row': `create policy hole on public.photos for insert to authenticated with check (true)`,
  'anyone signed in may update rows': `create policy hole on public.photos for update to authenticated using (true) with check (true)`,
  'pending rows are public': `create policy hole on public.photos for select to anon, authenticated using (true)`,
  'anyone signed in may write any file': `create policy hole on storage.objects for insert to authenticated with check (true)`,
  'submitted files are readable by all': `create policy hole on storage.objects for select to anon, authenticated using (true)`,
  'no pending limit': `drop trigger photos_pending_limit on public.photos`,
  'progress is readable by everyone signed in': `create policy hole on public.progress for select to authenticated using (true)`,
  'progress can be written directly': `grant insert, update on public.progress to authenticated;
     create policy hole on public.progress for all to authenticated using (true) with check (true)`,
};
for (const [name, sql] of Object.entries(holes)) {
  test(`schema: the self-test catches a hole (${name})`, { skip }, async () => {
    const db = await database();
    await db.exec(sql);
    assert.match(await selftest(db), /^FAILED/);
  });
}
