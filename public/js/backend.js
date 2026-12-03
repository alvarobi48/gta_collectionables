// Optional community backend (Supabase): accounts, photo submissions, admin approval.
// Everything here is off until CONFIG.supabase has a url and an anonKey; the map never depends on it.
// The rules about who may do what live in the database (supabase/schema.sql), not here: this file
// only makes the calls, and a call the rules forbid simply fails.
import { CONFIG } from './config.js';
import { t } from './i18n.js';
import { prepareImage } from './images.js';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const PAGE = 1000; // Supabase returns at most 1000 rows per request

let client = null;
let user = null; // { id, email }
let admin = false;
let notify = () => {};

function settings() {
  // On the owner's machine a test backend can be set without editing config.js:
  //   localStorage['gta6-backend'] = '{"url":"http://localhost:8020","anonKey":"test"}'
  if (LOCAL) {
    try {
      const override = JSON.parse(localStorage.getItem('gta6-backend') || 'null');
      if (override && override.url && override.anonKey) return override;
    } catch {
      // ignore a malformed override
    }
  }
  const s = CONFIG.supabase;
  return s && s.url && s.anonKey ? s : null;
}

export const backendConfigured = () => Boolean(settings());
export const currentUser = () => user;
export const isAdmin = () => admin;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(t('err.script', { src })));
    document.head.append(script);
  });
}

/** Turns a Supabase error into a sentence for the user. */
function friendly(error) {
  const message = String((error && error.message) || error || '');
  const code = String((error && error.code) || '');
  if (/provider is not enabled|unsupported provider/i.test(message)) return t('err.provider');
  if (/rate limit|too many/i.test(message)) return t('err.rateLimit');
  if (code === '23505' || /duplicate key/i.test(message)) return t('err.duplicate');
  // raised in Spanish by the pending-limit trigger of supabase/schema.sql
  if (/demasiadas fotos pendientes/i.test(message)) return t('err.tooManyPending');
  if (/row-level security|permission denied|not authorized|unauthorized/i.test(message)) return t('err.forbidden');
  if (/failed to fetch|networkerror|load failed/i.test(message)) return t('err.network');
  return message || t('err.generic');
}

/** Awaits a Supabase call and returns its data, or throws an Error with a message for the user. */
async function run(call) {
  let result;
  try {
    result = await call;
  } catch (error) {
    throw new Error(friendly(error), { cause: error });
  }
  if (result.error) throw new Error(friendly(result.error));
  return result.data;
}

async function refresh(session) {
  user = session && session.user ? { id: session.user.id, email: session.user.email || '' } : null;
  admin = false;
  if (user) {
    try {
      admin = (await run(client.rpc('am_i_admin'))) === true;
    } catch {
      admin = false;
    }
  }
  // the library empties what Google's return left after the # but leaves the # itself
  if (location.href.endsWith('#')) history.replaceState(null, '', location.pathname + location.search);
  notify();
}

/**
 * Loads the Supabase library and starts following the sign-in state. onChange() is called whenever
 * the user or their admin status changes. Returns false when no backend is configured or it cannot load.
 */
export async function initBackend(onChange) {
  const s = settings();
  if (!s) return false;
  notify = onChange || notify;
  try {
    await loadScript('vendor/supabase/supabase.js');
    client = window.supabase.createClient(s.url, s.anonKey);
  } catch {
    client = null;
    return false;
  }
  // The library must not be called back from inside this callback, hence the timeout.
  client.auth.onAuthStateChange((_event, session) => setTimeout(() => refresh(session), 0));
  return true;
}

/**
 * Sends the browser to Google to sign in; it comes back to this same page already signed in.
 * Google is the only way in: the free plan's built-in mail only reaches the project's own team, so
 * confirming an address or recovering a password by email would not work for anyone else.
 */
export async function signInWithGoogle() {
  await run(client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }));
}

/**
 * If the address says a sign-in did not complete (the user cancelled at Google, or Google refused),
 * removes that from the address and returns true. Call it before initBackend, which would otherwise
 * read the same fields. They come after the #, like the page's own #p= and #item=.
 */
export function takeSignInError() {
  const fields = location.hash.slice(1).split('&');
  if (!fields.some((f) => f.startsWith('error=') || f.startsWith('error_description='))) return false;
  const rest = fields.filter((f) => !/^(error|error_code|error_description|sb)=/.test(f) && f);
  history.replaceState(null, '', location.pathname + location.search + (rest.length ? `#${rest.join('&')}` : ''));
  return true;
}

/**
 * Sends changed marks to the account and returns all of its marks after the database has merged them
 * (sync_progress in supabase/schema.sql: for each collectible the later change wins).
 */
export async function syncProgress(changes) {
  if (!user) throw new Error(t('err.signInFirst'));
  return run(client.rpc('sync_progress', { changes }));
}

/**
 * Deletes the signed-in person's account for good: the account itself, the progress stored in it and
 * the photos they sent that are still waiting. Photos already approved stay on the map with no author
 * (delete_my_account in supabase/schema.sql). The files of waiting photos go first, because storage
 * files can only be removed through the storage API.
 */
export async function deleteAccount() {
  if (!user) throw new Error(t('err.signInFirst'));
  try {
    const files = await run(client.storage.from('submissions').list(user.id, { limit: 100 }));
    if (files.length) await run(client.storage.from('submissions').remove(files.map((file) => `${user.id}/${file.name}`)));
  } catch {
    // best effort: what is left can only be read by the admins, who can clear it
  }
  await run(client.rpc('delete_my_account'));
  await client.auth.signOut({ scope: 'local' }).catch(() => {}); // the session no longer belongs to anyone
}

export async function signOut() {
  await run(client.auth.signOut());
}

const publicUrl = (path) => client.storage.from('photos').getPublicUrl(path).data.publicUrl;

/**
 * Map of item id -> [{ id, path, url }, …] for the approved photos, the newest first: a collectible
 * can have several. Empty on failure.
 */
export async function approvedPhotos() {
  const photos = new Map();
  if (!client) return photos;
  try {
    for (let from = 0; ; from += PAGE) {
      const rows = await run(
        client
          .from('photos')
          .select('id, item_id, public_path')
          .eq('status', 'approved')
          .order('approved_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, from + PAGE - 1),
      );
      for (const row of rows) {
        if (!photos.has(row.item_id)) photos.set(row.item_id, []);
        photos.get(row.item_id).push({ id: row.id, path: row.public_path, url: publicUrl(row.public_path) });
      }
      if (rows.length < PAGE) break;
    }
  } catch {
    // backend paused or unreachable: the map simply shows no community photos
  }
  return photos;
}

/**
 * Sends a photo for an item. `blob` is the image already prepared with prepareImage (the page shows
 * it to the person before sending, so it is prepared once). A normal user's photo waits for review;
 * an admin's is published at once. Returns { status: 'pending' } or
 * { status: 'approved', photo: { id, path, url } }.
 */
export async function submitPhoto(itemId, blob) {
  if (!user) throw new Error(t('err.signInFirst'));
  const id = crypto.randomUUID();
  const bucket = admin ? 'photos' : 'submissions';
  const path = admin ? `${itemId}/${id}` : `${user.id}/${id}`;
  await run(client.storage.from(bucket).upload(path, blob, { contentType: blob.type, upsert: false }));
  const row = admin
    ? { id, item_id: itemId, status: 'approved', public_path: path, approved_at: new Date().toISOString() }
    : { id, item_id: itemId, submission_path: path };
  try {
    await run(client.from('photos').insert(row));
  } catch (error) {
    await client.storage
      .from(bucket)
      .remove([path])
      .catch(() => {}); // do not leave an orphan file behind
    throw error;
  }
  return admin ? { status: 'approved', photo: { id, path, url: publicUrl(path) } } : { status: 'pending' };
}

/** Admin: the photos waiting for review, oldest first. */
export async function pendingPhotos() {
  return run(
    client.from('photos').select('id, item_id, submission_path, created_at').eq('status', 'pending').order('created_at', { ascending: true }).limit(200),
  );
}

/** Admin: the submitted image as a Blob (it lives in a private bucket, so it cannot be linked to). */
export async function submissionBlob(row) {
  return run(client.storage.from('submissions').download(row.submission_path));
}

/**
 * Admin: publishes a submission. The image is re-encoded in this browser and copied to the public
 * bucket; nothing a submitter uploaded is ever served as-is. Returns the published { id, path, url }.
 */
export async function approvePhoto(row) {
  const blob = await prepareImage(await submissionBlob(row));
  const path = `${row.item_id}/${row.id}`;
  try {
    await run(client.storage.from('photos').upload(path, blob, { contentType: blob.type, upsert: false }));
  } catch (error) {
    // a previous attempt may have uploaded the file and then failed to update the row: carry on
    if (!/exist/i.test(error.message)) throw error;
  }
  await run(
    client.from('photos').update({ status: 'approved', public_path: path, submission_path: null, approved_at: new Date().toISOString() }).eq('id', row.id),
  );
  await client.storage
    .from('submissions')
    .remove([row.submission_path])
    .catch(() => {});
  return { id: row.id, path, url: publicUrl(path) };
}

/** Admin: discards a submission. */
export async function rejectPhoto(row) {
  await run(client.storage.from('submissions').remove([row.submission_path]));
  await run(client.from('photos').delete().eq('id', row.id));
}

/** Admin: takes a published photo down. */
export async function removePhoto(photo) {
  await run(client.storage.from('photos').remove([photo.path]));
  await run(client.from('photos').delete().eq('id', photo.id));
}
