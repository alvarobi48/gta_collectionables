// A tiny stand-in for the Supabase HTTP API, to try the page's account and photo features on localhost
// without a real project. It answers only the calls public/js/backend.js makes and applies a simplified
// version of the access rules (the real rules are supabase/schema.sql, tested by tests/schema.test.mjs).
// Everything is kept in memory and lost when it stops.
//
//   node tests/fake_supabase.mjs [port]            (default 8020)
// then, in the page's browser console on localhost, point the page at it and reload:
//   localStorage['gta6-backend'] = '{"url":"http://localhost:8020","anonKey":"test"}'
//
// Signing in: the page only offers Google. Here the "Google" screen is a page of this server that lists
// three made-up people to sign in as (and a link that cancels), then sends the browser back the way
// Supabase does, with the session after the # of the address. An email starting with "admin" is an admin.
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { mergeMarks, readMarks } from '../public/js/sync.js';

const port = Number(process.argv[2] || 8020);
const users = new Map(); // email -> { id, email, created }
const TEST_PEOPLE = ['admin@prueba.test', 'amigo@prueba.test', 'otra@prueba.test'];
const sessions = new Map(); // access token -> user
const refreshTokens = new Map(); // refresh token -> user
let photos = []; // rows of public.photos
const progress = new Map(); // user id -> marks (public.progress)
const objects = new Map(); // "bucket/path" -> { type, body, owner }

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const isAdmin = (user) => Boolean(user && user.email.startsWith('admin'));
const publicUser = (u) => ({
  id: u.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: u.email,
  app_metadata: {},
  user_metadata: {},
  created_at: u.created,
});

function session(user) {
  const now = Math.floor(Date.now() / 1000);
  const access = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 })}.fake`;
  const refresh = randomUUID();
  sessions.set(access, user);
  refreshTokens.set(refresh, user);
  return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: refresh, user: publicUser(user) };
}

function send(res, status, body, headers = {}) {
  const payload = body === undefined ? '' : Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': '*',
    ...(body === undefined || Buffer.isBuffer(body) ? {} : { 'Content-Type': 'application/json' }),
    ...headers,
  });
  res.end(payload);
}

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });

/** The uploaded file of a multipart/form-data body (or the raw body), as { type, body }. */
function uploadedFile(req, body) {
  const contentType = req.headers['content-type'] || '';
  const boundary = /boundary=(.+)$/.exec(contentType);
  if (!boundary) return { type: contentType, body };
  const marker = Buffer.from(`--${boundary[1]}`);
  for (let at = body.indexOf(marker); at >= 0;) {
    const next = body.indexOf(marker, at + marker.length);
    if (next < 0) break;
    const part = body.subarray(at + marker.length + 2, next - 2);
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString();
    if (/filename=/.test(head)) {
      const type = /content-type:\s*(\S+)/i.exec(head);
      return { type: type ? type[1] : 'application/octet-stream', body: part.subarray(split + 4) };
    }
    at = next;
  }
  return { type: 'application/octet-stream', body: Buffer.alloc(0) };
}

const denied = (res) => send(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = decodeURIComponent(url.pathname);
  const user = sessions.get((req.headers.authorization || '').replace(/^Bearer /, '')) || null;
  console.log(req.method, url.pathname + url.search, user ? user.email : '(anon)');
  if (req.method === 'OPTIONS') return send(res, 204);
  const raw = await readBody(req);
  const json = () => {
    try {
      return JSON.parse(raw.toString() || '{}');
    } catch {
      return {};
    }
  };

  // ---------- auth ----------
  // The stand-in for Google's sign-in screen. Only ever sends the browser back to this machine.
  if (path === '/auth/v1/authorize' && req.method === 'GET') {
    const back = url.searchParams.get('redirect_to') || '';
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(back)) return send(res, 400, { msg: 'fake_supabase: redirect_to must be a page on this machine' });
    const email = url.searchParams.get('as');
    if (email === 'nobody') {
      const cancelled = new URLSearchParams({ error: 'access_denied', error_code: 'access_denied', error_description: 'The user cancelled' });
      return send(res, 302, undefined, { Location: `${back}#${cancelled}` });
    }
    if (TEST_PEOPLE.includes(email)) {
      if (!users.has(email)) users.set(email, { id: randomUUID(), email, created: new Date().toISOString() });
      const s = session(users.get(email));
      const fragment = new URLSearchParams({
        access_token: s.access_token,
        expires_in: String(s.expires_in),
        expires_at: String(s.expires_at),
        refresh_token: s.refresh_token,
        token_type: 'bearer',
        provider_token: 'fake-google-token',
      });
      return send(res, 302, undefined, { Location: `${back}#${fragment}` });
    }
    const link = (as, text) => {
      const to = new URLSearchParams({ provider: 'google', redirect_to: back, as });
      return `<p><a href="/auth/v1/authorize?${to.toString().replace(/&/g, '&amp;')}">${text}</a></p>`;
    };
    const page = `<!doctype html><meta charset="utf-8"><title>Google de mentira</title>
<body style="font: 16px system-ui; max-width: 28rem; margin: 3rem auto; line-height: 1.5">
<h1 style="font-size: 1.3rem">Google de mentira</h1>
<p>Imitación local para probar la web. Elige con quién entrar:</p>
${TEST_PEOPLE.map((person) => link(person, person)).join('')}
${link('nobody', 'Cancelar (volver sin entrar)')}`;
    return send(res, 200, Buffer.from(page), { 'Content-Type': 'text/html; charset=utf-8' });
  }
  if (path === '/auth/v1/token' && req.method === 'POST') {
    const body = json();
    const known = url.searchParams.get('grant_type') === 'refresh_token' ? refreshTokens.get(body.refresh_token) : null;
    return known ? send(res, 200, session(known)) : send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
  }
  if (path === '/auth/v1/logout') return send(res, 204);
  if (path === '/auth/v1/user') return user ? send(res, 200, publicUser(user)) : send(res, 401, { code: 401, msg: 'Invalid JWT' });

  // ---------- database ----------
  if (path === '/rest/v1/rpc/am_i_admin') return send(res, 200, isAdmin(user));
  if (path === '/rest/v1/rpc/delete_my_account' && req.method === 'POST') {
    if (!user) return send(res, 401, { code: '42501', message: 'permission denied for function delete_my_account' });
    // as in the database: approved photos stay without an author, everything else goes with the account
    photos = photos.filter((p) => p.uploader !== user.id || p.status === 'approved').map((p) => (p.uploader === user.id ? { ...p, uploader: null } : p));
    progress.delete(user.id);
    users.delete(user.email);
    for (const [token, who] of sessions) if (who === user) sessions.delete(token);
    for (const [token, who] of refreshTokens) if (who === user) refreshTokens.delete(token);
    return send(res, 204);
  }
  if (path === '/rest/v1/rpc/sync_progress' && req.method === 'POST') {
    if (!user) return send(res, 401, { code: '42501', message: 'permission denied for function sync_progress' });
    const { changes } = json();
    const clean = readMarks(changes);
    if (!changes || typeof changes !== 'object' || Object.keys(clean).length !== Object.keys(changes).length) {
      return send(res, 400, { code: 'P0001', message: 'malformed mark' });
    }
    // as in the database: the later change wins, and a tie keeps what is stored
    progress.set(user.id, mergeMarks(progress.get(user.id) || {}, clean));
    return send(res, 200, progress.get(user.id));
  }
  if (path === '/rest/v1/photos') {
    const idFilter = (url.searchParams.get('id') || '').replace(/^eq\./, '');
    if (req.method === 'GET') {
      const status = (url.searchParams.get('status') || '').replace(/^eq\./, '');
      let rows = photos.filter((p) => p.status === 'approved' || isAdmin(user) || (user && p.uploader === user.id));
      if (status) rows = rows.filter((p) => p.status === status);
      const order = url.searchParams.get('order') || '';
      const key = /created_at/.test(order) ? 'created_at' : 'approved_at';
      const way = order.startsWith(`${key}.desc`) ? -1 : 1; // order=approved_at.desc,id.desc
      rows = [...rows].sort((a, b) => way * String(a[key]).localeCompare(String(b[key])));
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Number(url.searchParams.get('limit') || rows.length);
      return send(res, 200, rows.slice(offset, offset + limit));
    }
    if (req.method === 'POST') {
      const body = json();
      if (!user) return send(res, 401, { code: '42501', message: 'new row violates row-level security policy for table "photos"' });
      const row = {
        status: 'pending',
        submission_path: null,
        public_path: null,
        approved_at: null,
        created_at: new Date().toISOString(),
        uploader: user.id,
        ...body,
      };
      const fine = isAdmin(user) || (row.status === 'pending' && !row.public_path && row.submission_path === `${user.id}/${row.id}`);
      if (!fine || row.uploader !== user.id) return send(res, 403, { code: '42501', message: 'new row violates row-level security policy for table "photos"' });
      if (photos.some((p) => p.status === 'pending' && row.status === 'pending' && p.uploader === user.id && p.item_id === row.item_id)) {
        return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "photos_one_pending_idx"' });
      }
      photos.push(row);
      return send(res, 201);
    }
    if (req.method === 'PATCH') {
      if (isAdmin(user)) photos = photos.map((p) => (p.id === idFilter ? { ...p, ...json() } : p));
      return send(res, 204);
    }
    if (req.method === 'DELETE') {
      photos = photos.filter((p) => !(p.id === idFilter && (isAdmin(user) || (user && p.uploader === user.id && p.status === 'pending'))));
      return send(res, 204);
    }
  }

  // ---------- storage ----------
  // the names of the files in a folder of a bucket (only your own folder, or anything for an admin)
  const listing = /^\/storage\/v1\/object\/list\/(submissions|photos)$/.exec(path);
  if (listing && req.method === 'POST') {
    const prefix = `${String(json().prefix || '').replace(/\/+$/, '')}/`;
    if (!user || !(isAdmin(user) || (listing[1] === 'submissions' && prefix === `${user.id}/`))) return send(res, 200, []);
    const names = [...objects.keys()]
      .filter((key) => key.startsWith(`${listing[1]}/${prefix}`))
      .map((key) => ({ name: key.slice(listing[1].length + 1 + prefix.length) }));
    return send(res, 200, names);
  }
  const publicFile = /^\/storage\/v1\/object\/public\/photos\/(.+)$/.exec(path);
  if (publicFile && req.method === 'GET') {
    const object = objects.get(`photos/${publicFile[1]}`);
    return object
      ? send(res, 200, object.body, { 'Content-Type': object.type })
      : send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
  }
  const file = /^\/storage\/v1\/object\/(submissions|photos)(?:\/(.+))?$/.exec(path);
  if (file) {
    const [, bucket, name] = file;
    const mine = (objectName) => bucket === 'submissions' && user && objectName.startsWith(`${user.id}/`);
    if (req.method === 'POST' && name) {
      if (!user || !(isAdmin(user) ? bucket === 'photos' || mine(name) : mine(name))) return denied(res);
      if (objects.has(`${bucket}/${name}`)) return send(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      const uploaded = uploadedFile(req, raw);
      if (!['image/webp', 'image/jpeg'].includes(uploaded.type))
        return send(res, 400, { statusCode: '415', error: 'invalid_mime_type', message: `mime type ${uploaded.type} is not supported` });
      objects.set(`${bucket}/${name}`, { ...uploaded, owner: user.id });
      return send(res, 200, { Key: `${bucket}/${name}`, Id: randomUUID() });
    }
    if (req.method === 'GET' && name) {
      const object = objects.get(`${bucket}/${name}`);
      if (!object || !(isAdmin(user) || mine(name))) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      return send(res, 200, object.body, { 'Content-Type': object.type });
    }
    if (req.method === 'DELETE') {
      const removed = [];
      for (const prefix of json().prefixes || []) {
        if (objects.has(`${bucket}/${prefix}`) && (isAdmin(user) || mine(prefix))) {
          objects.delete(`${bucket}/${prefix}`);
          removed.push({ name: prefix, bucket_id: bucket });
        }
      }
      return send(res, 200, removed);
    }
  }

  console.log('  -> not handled');
  send(res, 404, { message: `fake_supabase: ${req.method} ${path} is not implemented` });
});

server.listen(port, '127.0.0.1', () => console.log(`Fake Supabase on http://localhost:${port}`));
