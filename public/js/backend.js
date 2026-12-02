// Optional community backend (Supabase): accounts, photo submissions, admin approval.
// Everything here is off until CONFIG.supabase has a url and an anonKey; the map never depends on it.
// The rules about who may do what live in the database (supabase/schema.sql), not here: this file
// only makes the calls, and a call the rules forbid simply fails.
import { CONFIG } from './config.js';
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
    script.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    document.head.append(script);
  });
}

/** Turns a Supabase error into a sentence for the user. */
function friendly(error) {
  const message = String((error && error.message) || error || '');
  const code = String((error && error.code) || '');
  if (/invalid login credentials/i.test(message)) return 'Email o contraseña incorrectos.';
  if (/already registered|already been registered/i.test(message)) return 'Ya existe una cuenta con ese email.';
  if (/email not confirmed/i.test(message)) return 'Confirma tu email con el enlace que te enviamos y vuelve a entrar.';
  if (/at least (\d+) characters/i.test(message)) return `La contraseña debe tener al menos ${message.match(/at least (\d+)/i)[1]} caracteres.`;
  if (/rate limit|too many/i.test(message)) return 'Demasiados intentos. Espera unos minutos y prueba otra vez.';
  if (/valid email|invalid email|invalid format/i.test(message)) return 'Ese email no parece válido.';
  if (code === '23505' || /duplicate key/i.test(message)) return 'Ya tienes una foto pendiente de revisión para este sitio.';
  if (/demasiadas fotos pendientes/i.test(message)) return message;
  if (/row-level security|permission denied|not authorized|unauthorized/i.test(message)) return 'No tienes permiso para hacer eso.';
  if (/failed to fetch|networkerror|load failed/i.test(message)) return 'El servicio de cuentas no responde ahora mismo. Inténtalo más tarde.';
  return message || 'Algo ha fallado.';
}

/** Awaits a Supabase call and returns its data, or throws an Error with a message for the user. */
async function run(call) {
  let result;
  try {
    result = await call;
  } catch (error) {
    throw new Error(friendly(error));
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

export async function signIn(email, password) {
  await run(client.auth.signInWithPassword({ email, password }));
}

/** Returns { confirm: true } when the account exists but the email must be confirmed before signing in. */
export async function signUp(email, password) {
  const emailRedirectTo = location.origin + location.pathname;
  const data = await run(client.auth.signUp({ email, password, options: { emailRedirectTo } }));
  return { confirm: !data.session };
}

export async function signOut() {
  await run(client.auth.signOut());
}

const publicUrl = (path) => client.storage.from('photos').getPublicUrl(path).data.publicUrl;

/** Map of item id -> { id, path, url } for the approved photos (the newest one per item). Empty on failure. */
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
          .order('approved_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1),
      );
      for (const row of rows) photos.set(row.item_id, { id: row.id, path: row.public_path, url: publicUrl(row.public_path) });
      if (rows.length < PAGE) break;
    }
  } catch {
    // backend paused or unreachable: the map simply shows no community photos
  }
  return photos;
}

/**
 * Sends a photo for an item. A normal user's photo waits for review; an admin's is published at once.
 * Returns { status: 'pending' } or { status: 'approved', photo: { id, path, url } }.
 */
export async function submitPhoto(itemId, file) {
  if (!user) throw new Error('Entra en tu cuenta para enviar fotos.');
  const blob = await prepareImage(file);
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
    await client.storage.from(bucket).remove([path]).catch(() => {}); // do not leave an orphan file behind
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
  await client.storage.from('submissions').remove([row.submission_path]).catch(() => {});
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
