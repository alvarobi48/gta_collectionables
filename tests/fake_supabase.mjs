// A tiny stand-in for the Supabase HTTP API, to try the page's account and photo features on localhost
// without a real project. It answers only the calls public/js/backend.js makes and applies a simplified
// version of the access rules (the real rules are supabase/schema.sql, tested by tests/schema.test.mjs).
// Everything is kept in memory and lost when it stops.
//
//   node tests/fake_supabase.mjs [port]            (default 8020)
// then, in the page's browser console on localhost, point the page at it and reload:
//   localStorage['gta6-backend'] = '{"url":"http://localhost:8020","anonKey":"test"}'
//
// Conventions: an email starting with "admin" is an admin; one starting with "confirmar" behaves as if
// email confirmation were on (sign-up returns no session and sign-in is refused).
import { randomUUID } from 'node:crypto';
import http from 'node:http';

const port = Number(process.argv[2] || 8020);
const users = new Map(); // email -> { id, email, password }
const sessions = new Map(); // access token -> user
const refreshTokens = new Map(); // refresh token -> user
let photos = []; // rows of public.photos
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
  if (path === '/auth/v1/signup' && req.method === 'POST') {
    const { email, password } = json();
    if (!email || !password || password.length < 6)
      return send(res, 422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 6 characters.' });
    if (users.has(email)) return send(res, 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
    const created = { id: randomUUID(), email, password, created: new Date().toISOString() };
    users.set(email, created);
    return send(res, 200, email.startsWith('confirmar') ? publicUser(created) : session(created));
  }
  if (path === '/auth/v1/token' && req.method === 'POST') {
    const body = json();
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      const known = refreshTokens.get(body.refresh_token);
      return known ? send(res, 200, session(known)) : send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    }
    const known = users.get(body.email);
    if (!known || known.password !== body.password) return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    if (known.email.startsWith('confirmar')) return send(res, 400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
    return send(res, 200, session(known));
  }
  if (path === '/auth/v1/logout') return send(res, 204);
  if (path === '/auth/v1/user') return user ? send(res, 200, publicUser(user)) : send(res, 401, { code: 401, msg: 'Invalid JWT' });

  // ---------- database ----------
  if (path === '/rest/v1/rpc/am_i_admin') return send(res, 200, isAdmin(user));
  if (path === '/rest/v1/photos') {
    const idFilter = (url.searchParams.get('id') || '').replace(/^eq\./, '');
    if (req.method === 'GET') {
      const status = (url.searchParams.get('status') || '').replace(/^eq\./, '');
      let rows = photos.filter((p) => p.status === 'approved' || isAdmin(user) || (user && p.uploader === user.id));
      if (status) rows = rows.filter((p) => p.status === status);
      const key = /created_at/.test(url.searchParams.get('order') || '') ? 'created_at' : 'approved_at';
      rows = [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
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
