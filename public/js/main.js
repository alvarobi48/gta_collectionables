// Page logic: map, markers, panel, persistence. The route itself is computed in worker.js.
// All text that comes from the data files is inserted with textContent, never as HTML.
import { accountId, bindCommunityDialogs, communityOn, communityPhoto, initCommunity, popupExtras, pushProgress, refreshCommunity } from './community.js';
import { CATEGORY_NAMES, CONFIG } from './config.js';
import { $, el } from './dom.js';
import { decodeIds, encodeIds } from './share.js';
import { MARK_ID, mergeMarks, readMarks } from './sync.js';
import { LANGUAGES, language, locale, pickLanguage, setLanguage, t, translatePage } from './i18n.js';

const L = window.L;
let number = new Intl.NumberFormat(locale()); // replaced when the language changes
// Hints about the project folder only make sense to the owner running the page on their own machine.
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// Phones (same breakpoint as the "phone layout" in app.css): the panel is a bottom sheet over the map.
const PHONE = window.matchMedia('(max-width: 760px)');
// A finger has no right button: the same actions are a long press, and the hints say so.
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const norm = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function km(units) {
  const value = units * CONFIG.kmPerMapUnit;
  return number.format(value >= 100 ? Math.round(value) : Math.round(value * 10) / 10);
}

function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes >= 60) return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`;
  if (seconds >= 60) return `${minutes} min`;
  return `${Math.max(1, Math.round(seconds))} s`;
}

// ---------- state ----------
let stops = [];
let S = 0;
let categories = []; // { key, label (in the current language), english, colour, total }
const catByKey = new Map();
let found; // Uint8Array(S)
const kindOff = new Set(); // category keys left out of the route
let start = null; // null (points only, no route) | { stop: id } | { x, y }
let picking = false; // waiting for a click on the map to set the start
let follow = true;
let hideFound = false;
let baseMap = 'day';
let show = 'pending';
let query = '';
let listLimit = CONFIG.listPage;

let order = []; // stop indices in visiting order
let rank; // Int32Array(S): position in `order`, or -1
let legLength = [];
let legSeconds = [];
let lengths = []; // map units per edge kind
let totalSeconds = 0;
let solving = false;
let req = 0;
let haystack = [];
let popupItem = null; // id of the collectible whose popup is open
const ownPhotos = new Map(); // stop id -> file name in public/photos/ (the owner's own captures)

let map;
let worker;
let markers = [];
let onMap; // Uint8Array(S)
let stopRenderer;
let routeLayers = [];
let nextLayer;
let badgeLayer;
let startMarker = null;
let tileLayers = [];
let solveTimer = 0;
let solveFresh = false;
let downloaded = 0; // percent of the route data downloaded so far
let workerReady = false; // the worker cannot solve until it has loaded the matrix and graph
let toastTimer = 0;

// ---------- foldable panel sections ----------
// Which sections are folded is a viewing preference, not progress: it has its own storage entry, so it
// is applied before the data loads and survives "Borrar progreso".
const SECTIONS_KEY = `${CONFIG.storageKey}-sections`;
const sectionOpen = new Map(); // data-sec name -> unfolded?, only for the sections the user has toggled

function setSection(name, open, remember = true) {
  const section = document.querySelector(`.sec[data-sec="${name}"]`);
  if (!section) return;
  section.classList.toggle('collapsed', !open);
  section.querySelector('.sec-head button').setAttribute('aria-expanded', String(open));
  if (!remember) return;
  sectionOpen.set(name, open);
  try {
    localStorage.setItem(SECTIONS_KEY, JSON.stringify(Object.fromEntries(sectionOpen)));
  } catch {
    // storage unavailable: the sections go back to their defaults on reload
  }
}

function bindSections() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(SECTIONS_KEY) || 'null');
  } catch {
    saved = null;
  }
  for (const section of document.querySelectorAll('.sec[data-sec]')) {
    const name = section.dataset.sec;
    if (saved && typeof saved[name] === 'boolean') {
      sectionOpen.set(name, saved[name]);
      setSection(name, saved[name], false);
    }
    section.querySelector('.sec-head button').addEventListener('click', () => setSection(name, section.classList.contains('collapsed')));
  }
}

/** The short text shown on a section's header while it is folded. */
const sectionHint = (name, text) => {
  $(`hint-${name}`).textContent = text;
};

// ---------- phone layout: the panel as a bottom sheet ----------
// The sheet is the whole panel pushed down until only its bar shows ("peek"); raised ("open") it shows
// everything. It follows the finger while its grip is dragged and slides to the nearer end on release.
// On a wide screen none of this is visible and the panel is the usual side column.
const SHEET_SLIDE_MS = 320; // a little longer than the transition in app.css
let sheetOpen = false;
let sheetTimer = 0;

function setSheet(open) {
  const panel = $('panel');
  sheetOpen = open;
  clearTimeout(sheetTimer);
  if (open) {
    panel.dataset.sheet = 'open';
  } else if (panel.dataset.sheet === 'open' || panel.dataset.sheet === 'closing') {
    // the content stays visible while the sheet slides down, then goes out of reach
    panel.dataset.sheet = 'closing';
    sheetTimer = setTimeout(() => {
      panel.dataset.sheet = 'peek';
      panel.scrollTop = 0;
    }, SHEET_SLIDE_MS);
  } else {
    panel.dataset.sheet = 'peek';
  }
  const handle = $('sheet-handle');
  handle.setAttribute('aria-expanded', String(open));
  $('sheet-label').textContent = t(open ? 'sheet.close' : 'sheet.open'); // added to the visible text, not instead of it
  measureSheet();
}

/** Tells the styles how tall the sheet's bar is (the map ends there) and how much of the sheet shows (the toast sits above it). */
function measureSheet() {
  if (!PHONE.matches) return;
  const bar = $('sheet-handle').parentElement;
  $('app').style.setProperty('--peek-h', `${bar.offsetHeight}px`);
  $('app').style.setProperty('--sheet-h', `${sheetOpen ? $('panel').offsetHeight : bar.offsetHeight}px`);
}

function bindSheet() {
  const panel = $('panel');
  const handle = $('sheet-handle');
  let drag = null; // { y, from, max, wasOpen, lastY, lastT, speed } while a finger is on the grip

  handle.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    const max = panel.offsetHeight - handle.parentElement.offsetHeight; // how far down the lowered sheet sits
    drag = { y: event.clientY, from: sheetOpen ? 0 : max, max, wasOpen: sheetOpen, lastY: event.clientY, lastT: event.timeStamp, speed: 0 };
    handle.setPointerCapture?.(event.pointerId);
  });
  handle.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dy = event.clientY - drag.y;
    if (!panel.classList.contains('dragging')) {
      if (Math.abs(dy) < 6) return; // still a tap
      clearTimeout(sheetTimer);
      panel.classList.add('dragging');
      panel.dataset.sheet = 'closing'; // everything visible, nothing scrolling, while it moves
    }
    const elapsed = event.timeStamp - drag.lastT;
    if (elapsed > 0) drag.speed = (event.clientY - drag.lastY) / elapsed; // px per ms, down is positive
    drag.lastY = event.clientY;
    drag.lastT = event.timeStamp;
    panel.style.transform = `translateY(${Math.min(drag.max, Math.max(0, drag.from + dy))}px)`;
  });
  const release = (event) => {
    if (!drag) return;
    const { y, from, max, wasOpen, speed } = drag;
    drag = null;
    if (!panel.classList.contains('dragging')) {
      if (event.type === 'pointerup') setSheet(!wasOpen); // a tap toggles
      return;
    }
    const at = Math.min(max, Math.max(0, from + event.clientY - y));
    // a flick decides by its direction, a slow drag by which end is nearer
    const open = Math.abs(speed) > 0.35 ? speed < 0 : at < max / 2;
    panel.classList.remove('dragging'); // the transition is back on: it slides from where the finger left it
    panel.style.transform = '';
    setSheet(open);
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  // taps are handled above; this is the keyboard (Enter or Space on the grip)
  handle.addEventListener('click', (event) => {
    if (event.detail === 0) setSheet(!sheetOpen);
  });
  $('sheet-search').addEventListener('click', () => {
    setSheet(true);
    setSection('list', true);
    $('search').focus();
  });
  const observer = new ResizeObserver(measureSheet);
  observer.observe(panel);
  observer.observe(handle.parentElement);
  setSheet(false);
}

/** What the lowered sheet shows: the next stop, or the button to set the start, or what is going on. */
function renderSheet() {
  $('sheet-found').textContent = $('stat-found').textContent;
  $('sheet-time').textContent = order.length ? `≈ ${duration(totalSeconds)}` : '';
  const box = $('sheet-peek');
  if (order.length) {
    const i = order[0];
    const s = stops[i];
    const cat = catByKey.get(s.kind);
    const away = legSeconds[0] > 0 ? t('next.away', { time: duration(legSeconds[0]), km: km(legLength[0]) }) : '';
    box.replaceChildren(
      el('span', { class: 'dot', style: { background: cat.colour } }),
      el(
        'button',
        { type: 'button', class: 'sheet-stop', onclick: () => focusStop(i) },
        el('strong', { text: s.name }),
        el('span', { class: 'dim', text: cat.label + away }),
      ),
      el('button', { type: 'button', class: 'primary', text: t('next.done'), onclick: () => setFound(i, true) }),
    );
  } else if (!start) {
    box.replaceChildren(el('button', { type: 'button', class: 'primary wide', text: t('start.set'), onclick: () => setPicking(!picking) }));
  } else {
    box.replaceChildren(el('span', { class: 'dim', text: $('stat-distance').textContent }));
  }
}

// ---------- persistence ----------
/** Everything worth keeping, as it is stored in the browser and written to an exported file. */
const snapshot = () => ({
  found: stops.filter((_, i) => found[i]).map((s) => s.id),
  off: [...kindOff],
  start,
  follow,
  hideFound,
  baseMap,
});

function save() {
  try {
    localStorage.setItem(CONFIG.storageKey, JSON.stringify(snapshot()));
  } catch {
    // storage unavailable (private window): progress lasts until the tab closes
  }
  if (journal(Date.now())) queueSync();
}

// ---------- the journal of marks, and syncing it with the account ----------
// What travels between devices is not the list of collected ids but when each one last changed:
// marks = { id: [1 or 0, time in ms] } (see sync.js). The journal is kept whether or not anybody is
// signed in, so that the times are right when an account is first used. Ids the map no longer has
// stay in it: the map data changes and they may come back.
const MARKS_KEY = `${CONFIG.storageKey}-marks`;
let marks = {};
const dirty = new Set(); // ids whose mark the account has not received yet
let syncedUser = null; // the account this browser last synced with
let syncing = false;
let syncAgain = false;
let syncTimer = 0;
let syncFailed = false;
let syncedAt = 0; // when the last sync succeeded, in ms

function storeMarks() {
  try {
    localStorage.setItem(MARKS_KEY, JSON.stringify({ marks, dirty: [...dirty], user: syncedUser }));
  } catch {
    // storage unavailable: the journal lasts until the tab closes
  }
}

function loadMarks() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(MARKS_KEY) || 'null');
  } catch {
    data = null;
  }
  if (!data || typeof data !== 'object') return;
  marks = readMarks(data.marks);
  for (const id of Array.isArray(data.dirty) ? data.dirty : []) if (marks[id]) dirty.add(id);
  if (typeof data.user === 'string') syncedUser = data.user;
}

/**
 * Brings the journal in line with `found`: every difference is recorded as a change made at `when`.
 * Returns true if anything changed. Called with 0 on load, for marks older than the journal.
 */
function journal(when) {
  let changed = false;
  for (let i = 0; i < S; i++) {
    const id = stops[i].id;
    const state = found[i] ? 1 : 0;
    if ((marks[id] ? marks[id][0] : 0) === state) continue;
    marks[id] = [state, when];
    dirty.add(id);
    changed = true;
  }
  if (changed) storeMarks();
  return changed;
}

/** Syncs soon: a few marks in a row go out together. Does nothing when nobody is signed in. */
function queueSync(delay = 2500) {
  if (!accountId()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, delay);
}

/**
 * Sends the marks the account has not seen and takes back the account's merged marks. The first time
 * an account is used in this browser, everything already marked here joins it.
 */
async function syncNow() {
  const user = accountId();
  if (!user) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  clearTimeout(syncTimer);
  try {
    const first = syncedUser !== user;
    if (first) for (const id of Object.keys(marks)) dirty.add(id);
    const sent = {};
    for (const id of dirty) if (MARK_ID.test(id)) sent[id] = marks[id];
    const joined = first && Object.values(sent).some((mark) => mark[0] === 1);
    const theirs = readMarks(await pushProgress(sent));
    for (const id of Object.keys(sent)) {
      if (marks[id] !== sent[id]) continue; // it changed again meanwhile: still to be sent
      dirty.delete(id);
      // take the account's version of what was just sent: the database caps times in the future, so a
      // device whose clock runs fast cannot keep out-voting the others
      if (theirs[id]) marks[id] = theirs[id];
    }
    marks = mergeMarks(marks, theirs);
    syncedUser = user;
    storeMarks();
    syncFailed = false;
    syncedAt = Date.now();
    // what other devices changed
    let gained = 0;
    let lost = 0;
    for (let i = 0; i < S; i++) {
      const mark = marks[stops[i].id];
      if (!mark || mark[0] === (found[i] ? 1 : 0)) continue;
      found[i] = mark[0];
      if (mark[0]) gained++;
      else lost++;
    }
    if (gained || lost) {
      order = order.filter((i) => !found[i]);
      updateRanks();
      save();
      refreshAllMarkers();
      renderAll();
      scheduleSolve(lost > 0); // something came back: plan again; otherwise mend the route
      const changed = t('sync.changed', { n: number.format(gained + lost) });
      toast(joined ? `${t('sync.joined')} ${changed}` : changed);
    } else if (joined) {
      toast(t('sync.joined'));
    }
  } catch {
    syncFailed = true; // offline, or the backend is paused: the journal keeps the changes for next time
    syncTimer = setTimeout(syncNow, 60000);
  } finally {
    syncing = false;
    refreshCommunity();
    if (syncAgain) {
      syncAgain = false;
      queueSync(500);
    }
  }
}

/** One line for the account screen. */
function syncNote() {
  if (syncFailed) return t('sync.failed');
  return syncedAt ? t('sync.ok', { time: new Date(syncedAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) }) : t('sync.starting');
}

/**
 * Checks a stored or imported snapshot against today's data: ids and categories that no longer exist
 * are dropped (the map data changes), anything of the wrong type is ignored. Returns null when it is
 * not a snapshot at all, otherwise { found: stop indices, unknown: ids dropped, off, start, follow,
 * hideFound, baseMap } with only the fields that were valid.
 */
function readSnapshot(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const out = { found: [], unknown: 0, off: [] };
  for (const id of Array.isArray(data.found) ? data.found : []) {
    if (indexById.has(id)) out.found.push(indexById.get(id));
    else out.unknown++;
  }
  for (const key of Array.isArray(data.off) ? data.off : []) {
    if (catByKey.has(key)) out.off.push(key);
  }
  const s = data.start;
  if (s && typeof s === 'object') {
    if (typeof s.stop === 'string' && indexById.has(s.stop)) out.start = { stop: s.stop };
    else if (Number.isFinite(s.x) && Number.isFinite(s.y)) out.start = { x: s.x, y: s.y };
  }
  if (typeof data.follow === 'boolean') out.follow = data.follow;
  if (typeof data.hideFound === 'boolean') out.hideFound = data.hideFound;
  if (typeof data.baseMap === 'string' && Object.hasOwn(CONFIG.baseMaps, data.baseMap)) out.baseMap = data.baseMap;
  return out;
}

/** Makes a checked snapshot the page's state; with foundOnly, just its collected marks, added to the current ones. */
function adopt(snap, foundOnly = false) {
  for (const i of snap.found) found[i] = 1;
  if (foundOnly) return;
  kindOff.clear();
  for (const key of snap.off) kindOff.add(key);
  start = snap.start || null;
  if (snap.follow !== undefined) follow = snap.follow;
  if (snap.hideFound !== undefined) hideFound = snap.hideFound;
  if (snap.baseMap !== undefined) baseMap = snap.baseMap;
}

function restore() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(CONFIG.storageKey) || 'null');
  } catch {
    data = null;
  }
  const snap = readSnapshot(data);
  if (snap) adopt(snap);
  // where the journal knows better (an id that went away and came back), it decides
  loadMarks();
  for (let i = 0; i < S; i++) {
    const mark = marks[stops[i].id];
    if (mark) found[i] = mark[0];
  }
  journal(0);
}

// ---------- progress out and in: a file, or a link ----------
// Progress lives only in this browser. A file is the backup; a link carries the collected marks to
// another device (after the #, so it never reaches the server).
const EXPORT_APP = 'gta6-ruta';

function exportProgress() {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((v) => String(v).padStart(2, '0')).join('-'); // local date
  const name = `ruta-gta6-progreso-${day}.json`;
  const text = JSON.stringify({ app: EXPORT_APP, version: 1, exported: now.toISOString(), ...snapshot() }, null, 1);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = el('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t('progress.exported', { name }));
}

async function importFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    data = null;
  }
  const snap = data && data.app === EXPORT_APP ? readSnapshot(data) : null;
  if (!snap) toast(t('progress.badFile'));
  else offerProgress(snap, 'file');
}

/** Asks what to do with a progress that came from a file or a link, then does it. */
function offerProgress(snap, source) {
  if (!snap.found.length && source === 'link') {
    toast(t('progress.empty'));
    return;
  }
  const dialog = $('progress-dialog');
  let mine = 0;
  for (let i = 0; i < S; i++) mine += found[i];
  const done = (merge) => {
    dialog.close();
    if (!merge) found.fill(0);
    adopt(snap, merge || source === 'link'); // a link carries the collected marks only
    $('opt-follow').checked = follow;
    $('opt-hide').checked = hideFound;
    setBaseMap(baseMap);
    save();
    refreshAllMarkers();
    setPicking(false);
    map.closePopup();
    clearRoute();
    renderAll();
    scheduleSolve(true);
    let total = 0;
    for (let i = 0; i < S; i++) total += found[i];
    toast(t('progress.done', { n: number.format(total) }));
  };
  const n = number.format(snap.found.length);
  const lines = [`${source === 'file' ? t('progress.fromFile', { n }) : t('progress.fromLink', { n })} ${t('progress.current', { n: number.format(mine) })}`];
  if (snap.unknown) lines.push(t('progress.unknown', { n: number.format(snap.unknown) }));
  if (source === 'file') lines.push(t('progress.replaceNote'));
  if (accountId()) lines.push(t('progress.syncedNote'));
  const buttons = el('div', { class: 'buttons' });
  if (mine) buttons.append(el('button', { type: 'button', class: 'primary', text: t('progress.merge'), onclick: () => done(true) }));
  buttons.append(
    el('button', { type: 'button', class: mine ? '' : 'primary', text: t(mine ? 'progress.replace' : 'progress.load'), onclick: () => done(false) }),
    el('button', { type: 'button', text: t('cancel'), onclick: () => dialog.close() }),
  );
  dialog.replaceChildren(el('h2', { text: t('progress.title') }), ...lines.map((text) => el('p', { text })), buttons);
  if (!dialog.open) dialog.showModal();
}

const pageAddress = () => location.origin + location.pathname;

/** Hands a link to the user: the phone's share sheet, else the clipboard (then says `copied`), else a box to copy it from. */
async function giveLink(url, copied) {
  if (TOUCH && navigator.share) {
    try {
      await navigator.share({ title: t('app.name'), url });
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return; // the user closed the share sheet
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast(copied);
  } catch {
    const dialog = $('progress-dialog');
    const box = el('textarea', { readonly: '', rows: '4', 'aria-label': t('share.manual') });
    box.value = url;
    dialog.replaceChildren(
      el('h2', { text: t('share.manual') }),
      box,
      el('div', { class: 'buttons' }, el('button', { type: 'button', text: t('close'), onclick: () => dialog.close() })),
    );
    if (!dialog.open) dialog.showModal();
    box.select();
  }
}

function shareProgress() {
  const ids = snapshot().found;
  if (!ids.length) toast(t('share.nothing'));
  else giveLink(`${pageAddress()}#p=${encodeIds(ids)}`, t('share.copied'));
}

/** Acts on what follows the # of the address: p=<progress> offers to load it, item=<id> opens that collectible. */
function readAddress() {
  const fields = location.hash.slice(1).split('&').filter(Boolean);
  const value = (name) => {
    const field = fields.find((f) => f.startsWith(`${name}=`));
    return field === undefined ? null : field.slice(name.length + 1);
  };
  const packed = value('p');
  if (packed !== null) {
    // once read, the progress leaves the address: a reload must not ask again
    const rest = fields.filter((f) => !f.startsWith('p='));
    history.replaceState(null, '', location.pathname + location.search + (rest.length ? `#${rest.join('&')}` : ''));
    try {
      const snap = { found: [], unknown: 0, off: [] };
      for (const id of decodeIds(packed)) {
        if (indexById.has(id)) snap.found.push(indexById.get(id));
        else snap.unknown++;
      }
      offerProgress(snap, 'link');
    } catch {
      toast(t('progress.badLink'));
    }
    return;
  }
  const item = value('item');
  if (item === null) return;
  let id;
  try {
    id = decodeURIComponent(item);
  } catch {
    id = '';
  }
  if (indexById.has(id)) focusStop(indexById.get(id));
}

// ---------- route requests ----------
let indexById = new Map();

function workerStart() {
  if (!start) return null;
  if (start.stop !== undefined) return { stop: indexById.get(start.stop) };
  return { x: start.x, y: start.y };
}

/**
 * Recomputes the route soon. fresh = solve from scratch instead of repairing the current order.
 * Does nothing until a start is set (the map then shows points only) and the worker is ready;
 * setting the start and the worker's 'ready' message both call this again.
 */
function scheduleSolve(fresh = false) {
  solveFresh = solveFresh || fresh;
  if (!start) return;
  startWorker(); // the route data (about 8 MB) is only downloaded once a start is set
  if (!workerReady) {
    renderStats();
    return;
  }
  clearTimeout(solveTimer);
  solveTimer = setTimeout(() => {
    const active = [];
    for (let i = 0; i < S; i++) if (!found[i] && !kindOff.has(stops[i].kind)) active.push(i);
    const useSeed = !solveFresh && order.length > 0;
    req++;
    solving = true;
    worker.postMessage({
      type: 'solve',
      req,
      active,
      start: workerStart(),
      seed: useSeed ? order : null,
      budgetMs: useSeed ? CONFIG.solveBudgetMs.repair : CONFIG.solveBudgetMs.fresh,
    });
    solveFresh = false;
    renderStats();
  }, 30);
}

let buildId = '';

function startWorker() {
  if (worker) return;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onWorkerMessage;
  worker.onerror = (event) => fatal(`${t('fatal.worker')}\n${event.message || ''}`);
  worker.postMessage({
    type: 'init',
    base: new URL(CONFIG.generated, document.baseURI).href,
    buildId,
    stops: stops.map(({ x, y }) => ({ x, y })),
    bytes: build && build.bytes,
  });
}

function onWorkerMessage(event) {
  const msg = event.data;
  if (msg.type === 'progress') {
    downloaded = msg.total > 0 ? Math.min(100, Math.floor((100 * msg.loaded) / msg.total)) : 0;
    if (!workerReady) renderStats();
  } else if (msg.type === 'ready') {
    workerReady = true;
    scheduleSolve(true);
  } else if (msg.type === 'error') {
    fatal(msg.message === 'STALE_DATA' ? t('fatal.stale') : `${t('fatal.route')}\n${msg.message}`);
  } else if (msg.req === req) {
    if (msg.type === 'route') {
      order = msg.order;
      legLength = msg.legLength;
      legSeconds = msg.legSeconds;
      lengths = msg.lengths;
      totalSeconds = msg.seconds;
      solving = !msg.final;
      updateRanks();
      drawRoute(msg.lines, msg.nextLeg);
      renderAll();
    } else if (msg.type === 'settled') {
      solving = false;
      renderStats();
    }
  }
}

function updateRanks() {
  rank.fill(-1);
  for (let k = 0; k < order.length; k++) rank[order[k]] = k;
}

// ---------- actions ----------
function setFound(i, value) {
  if (!!found[i] === value) return;
  const before = { start };
  found[i] = value ? 1 : 0;
  if (value) {
    order = order.filter((x) => x !== i);
    if (follow && start) start = { stop: stops[i].id }; // only once a route exists
    updateRanks();
  }
  save();
  refreshMarker(i);
  renderAll();
  scheduleSolve();
  map.closePopup();
  toast(t(value ? 'item.found' : 'item.pendingAgain', { name: stops[i].name }), () => {
    start = before.start;
    setFoundSilently(i, !value);
  });
}

function setFoundSilently(i, value) {
  found[i] = value ? 1 : 0;
  if (value) order = order.filter((x) => x !== i);
  updateRanks();
  save();
  refreshMarker(i);
  renderAll();
  scheduleSolve();
}

function setStart(value) {
  start = value;
  setPicking(false);
  save();
  map.closePopup();
  if (!start) clearRoute();
  renderAll();
  scheduleSolve(true);
}

/** Back to points only. Nothing from the worker will clear the drawn route, so do it here. */
function clearRoute() {
  req++; // ignore any answer still on its way
  solving = false;
  order = [];
  legLength = [];
  legSeconds = [];
  lengths = [];
  totalSeconds = 0;
  updateRanks();
  drawRoute([], null);
}

function setPicking(on) {
  picking = on;
  $('map').classList.toggle('picking', on);
  $('pick-banner').hidden = !on;
  if (on) map.closePopup();
  if (on && PHONE.matches) setSheet(false); // uncover the map to pick on
}

/** Map units of a Leaflet mouse event, or null outside the map square. */
function pointFromEvent(event) {
  const x = Math.round(event.latlng.lng * 10) / 10;
  const y = Math.round(-event.latlng.lat * 10) / 10;
  return x < 0 || y < 0 || x > CONFIG.mapSize || y > CONFIG.mapSize ? null : { x, y };
}

function toggleCategory(key) {
  if (kindOff.has(key)) kindOff.delete(key);
  else kindOff.add(key);
  order = order.filter((i) => !kindOff.has(stops[i].kind));
  updateRanks();
  save();
  refreshAllMarkers();
  renderAll();
  scheduleSolve(true);
}

function focusStop(i) {
  const s = stops[i];
  // Centre a little above the point so its popup (photo included) fits on screen.
  if (PHONE.matches) setSheet(false); // uncover the map
  const zoom = Math.max(map.getZoom(), 4);
  const centre = map.unproject(map.project([-s.y, s.x], zoom).subtract([0, 150]), zoom);
  map.flyTo(centre, zoom, { duration: 0.6 });
  openPopup(i);
}

// ---------- map ----------
function markerRadius() {
  return Math.max(2.2, Math.min(9, 3 + map.getZoom() * 1.1));
}

function markerStyle(i) {
  const r = markerRadius();
  const colour = catByKey.get(stops[i].kind).colour;
  if (found[i]) return { radius: r * 0.7, color: '#0b0d14', weight: 0.5, opacity: 0.5, fillColor: '#c3c8d4', fillOpacity: 0.4 };
  return { radius: r, color: '#0b0d14', weight: 1.2, opacity: 0.9, fillColor: colour, fillOpacity: 1 };
}

function refreshMarker(i) {
  const visible = !(hideFound && found[i]) && !kindOff.has(stops[i].kind);
  if (visible !== !!onMap[i]) {
    if (visible) markers[i].addTo(map);
    else markers[i].remove();
    onMap[i] = visible ? 1 : 0;
  }
  if (visible) markers[i].setStyle(markerStyle(i));
}

function refreshAllMarkers() {
  for (let i = 0; i < S; i++) refreshMarker(i);
}

function setBaseMap(name) {
  baseMap = name;
  for (const layer of tileLayers) layer.remove();
  const spec = CONFIG.baseMaps[name];
  const bounds = [
    [-CONFIG.mapSize, 0],
    [0, CONFIG.mapSize],
  ];
  tileLayers = spec.layers.map(({ url, ...options }) => L.tileLayer(url, { tileSize: 256, noWrap: true, bounds, keepBuffer: 3, ...options }).addTo(map));
  $('map').style.background = spec.water;
  renderBaseMapButton();
}

function renderBaseMapButton() {
  const other = Object.keys(CONFIG.baseMaps).find((key) => key !== baseMap) || baseMap;
  $('opt-style').textContent = t('opt.map', { current: t(`basemap.${baseMap}`), other: t(`basemap.${other}`) });
}

function createMap() {
  const size = CONFIG.mapSize;
  map = L.map('map', {
    crs: L.CRS.Simple,
    minZoom: CONFIG.minZoom,
    maxZoom: CONFIG.maxZoom,
    wheelPxPerZoomLevel: 90,
    maxBounds: [
      [-size * 1.2, -size * 0.2],
      [size * 0.2, size * 1.2],
    ],
    maxBoundsViscosity: 0.7,
  });
  map.attributionControl.setPrefix(false);
  for (const [name, z] of [
    ['route', 420],
    ['stops', 430],
    ['badges', 440],
  ]) {
    const pane = map.createPane(name);
    pane.style.zIndex = z;
    if (name !== 'stops') pane.style.pointerEvents = 'none';
  }
  const routeRenderer = L.canvas({ pane: 'route', padding: 0.4 });
  stopRenderer = L.canvas({ pane: 'stops', padding: 0.4, tolerance: 4 });

  const casing = L.polyline([], { renderer: routeRenderer, interactive: false, color: '#0b0d14', weight: 6.5, opacity: 0.55 }).addTo(map);
  nextLayer = L.polyline([], { renderer: routeRenderer, interactive: false, color: '#ffffff', weight: 9, opacity: 0.95 }).addTo(map);
  routeLayers = CONFIG.routeGroups.map(({ style }) =>
    L.polyline([], { renderer: routeRenderer, interactive: false, lineCap: 'round', opacity: 0.95, ...style }).addTo(map),
  );
  routeLayers.casing = casing;
  badgeLayer = L.layerGroup().addTo(map);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of stops) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y);
    maxY = Math.max(maxY, s.y);
  }
  const everything = [
    [-maxY, minX],
    [-minY, maxX],
  ];
  map.fitBounds(everything);
  // Opened in a hidden or not yet laid out tab the map has no size: fit again once it gets one.
  if (map.getSize().x < 50 || map.getSize().y < 50) map.once('resize', () => map.fitBounds(everything));
  // Leaflet only re-measures on window resize; the map can also change size when its tab or pane is shown.
  new ResizeObserver(() => map.invalidateSize()).observe($('map'));

  onMap = new Uint8Array(S);
  markers = stops.map((s, i) =>
    L.circleMarker([-s.y, s.x], { renderer: stopRenderer, pane: 'stops', bubblingMouseEvents: false })
      .on('click', () => (picking ? setStart({ stop: s.id }) : openPopup(i)))
      .on('contextmenu', () => setFound(i, !found[i])),
  );
  refreshAllMarkers();
  map.on('zoomend', refreshAllMarkers);
  map.on('zoomend', drawBadges);
  map.on('click', (event) => {
    const point = picking && pointFromEvent(event);
    if (point) setStart(point);
  });
  map.on('contextmenu', (event) => {
    const point = pointFromEvent(event);
    if (!point) return;
    const content = el(
      'div',
      { class: 'popup' },
      el('p', { text: t('start.mapPoint') }),
      el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'primary', text: t('start.here'), onclick: () => setStart(point) })),
    );
    L.popup().setLatLng(event.latlng).setContent(content).openOn(map);
  });
  setBaseMap(baseMap);
}

/** Redraws the open card, if any: its photo or what it offers may have changed under it. */
function refreshPopup() {
  if (popupItem && indexById.has(popupItem)) openPopup(indexById.get(popupItem));
}

function openPopup(i) {
  const s = stops[i];
  const cat = catByKey.get(s.kind);
  const where = [cat.label, s.type, s.area].filter((part, k, all) => part && all.indexOf(part) === k).join(' · ');
  let status;
  if (found[i]) status = t('popup.found');
  else if (!start) status = t('popup.noStart');
  else if (rank[i] >= 0) status = t('popup.rank', { n: number.format(rank[i] + 1), total: number.format(order.length) });
  else status = t(kindOff.has(s.kind) ? 'popup.off' : 'popup.wait');
  const content = el(
    'div',
    { class: 'popup' },
    el('h2', { text: s.name }),
    el('p', { class: 'kind' }, el('span', { class: 'dot', style: { background: cat.colour } }), el('span', { text: where })),
  );
  // photo, in order of preference: approved community photo, the owner's file in public/photos, upstream's
  const community = communityPhoto(s.id);
  const own = ownPhotos.get(s.id);
  const src = community ? community.url : own ? CONFIG.ownPhotos + encodeURIComponent(own) : s.screenshot ? CONFIG.screenshots + s.screenshot : '';
  if (src) {
    const image = el('img', { src, alt: t('popup.shotAlt', { name: s.name }) });
    content.append(el('a', { class: 'shot', href: src, target: '_blank', rel: 'noopener', title: t('popup.shotOpen') }, image));
  }
  if (s.description) content.append(el('p', { text: s.description }));
  if (!src) {
    const terms = `GTA 6 ${s.name} ${cat.english} location`;
    const href = CONFIG.imageSearch.replace('%s', encodeURIComponent(terms));
    content.append(el('p', {}, el('a', { class: 'find', href, target: '_blank', rel: 'noopener noreferrer', text: t('popup.noShot') })));
  }
  if (!own && LOCAL) {
    const file = `${s.id}.png`;
    content.append(
      el(
        'p',
        { class: 'own dim' },
        t('popup.ownHint'),
        el('code', { text: file }),
        ' ',
        el('button', { type: 'button', class: 'link', text: t('popup.copyName'), onclick: () => copyText(file) }),
      ),
    );
  }
  content.append(...popupExtras(s.id));
  content.append(
    el(
      'p',
      { class: 'own dim' },
      el('button', {
        type: 'button',
        class: 'link',
        text: t('popup.copyLink'),
        onclick: () => giveLink(`${pageAddress()}#item=${encodeURIComponent(s.id)}`, t('link.copied')),
      }),
    ),
  );
  content.append(
    el('p', { class: 'dim', text: status }),
    el(
      'div',
      { class: 'buttons' },
      el('button', {
        type: 'button',
        class: found[i] ? '' : 'primary',
        text: t(found[i] ? 'popup.unmark' : 'next.done'),
        onclick: () => setFound(i, !found[i]),
      }),
      el('button', { type: 'button', text: t('start.here'), onclick: () => setStart({ stop: s.id }) }),
    ),
  );
  L.popup({ offset: [0, -4], maxWidth: 340, minWidth: 300 })
    .setLatLng([-s.y, s.x])
    .setContent(content)
    .openOn(map);
  popupItem = s.id;
}

const toLatLngs = (line) => {
  const out = new Array(line.length / 2);
  for (let k = 0; k < out.length; k++) out[k] = [-line[2 * k + 1], line[2 * k]];
  return out;
};

function drawRoute(lines, nextLeg) {
  const all = [];
  CONFIG.routeGroups.forEach((group, g) => {
    const latlngs = [];
    for (const kind of group.kinds) for (const line of lines[kind] || []) latlngs.push(toLatLngs(line));
    routeLayers[g].setLatLngs(latlngs);
    for (const line of latlngs) all.push(line);
  });
  routeLayers.casing.setLatLngs(all);
  nextLayer.setLatLngs(nextLeg ? nextLeg.map((part) => toLatLngs(part.line)) : []);
  drawBadges();
  renderStart();
}

function drawBadges() {
  badgeLayer.clearLayers();
  const count = Math.min(order.length, CONFIG.upcomingBadges);
  for (let k = count - 1; k >= 0; k--) {
    const s = stops[order[k]];
    const big = k === 0;
    const size = big ? 24 : 20;
    L.marker([-s.y, s.x], {
      pane: 'badges',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: big ? 'badge first' : 'badge', html: String(k + 1), iconSize: [size, size], iconAnchor: [-5, size + 5] }),
    }).addTo(badgeLayer);
  }
}

function renderStart() {
  if (startMarker) {
    startMarker.remove();
    startMarker = null;
  }
  let text = t(TOUCH ? 'start.noneTouch' : 'start.none');
  let at = null;
  if (start && start.stop !== undefined) {
    const s = stops[indexById.get(start.stop)];
    text = t('start.atStop', { name: s.name });
    at = [-s.y, s.x];
  } else if (start) {
    text = t('start.atPoint');
    at = [-start.y, start.x];
  }
  if (at) {
    startMarker = L.marker(at, {
      pane: 'badges',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: 'start-pin', iconSize: [18, 18], iconAnchor: [9, 9] }),
    }).addTo(map);
  }
  $('start-text').textContent = text;
  sectionHint('start', !start ? t('hint.noStart') : start.stop !== undefined ? stops[indexById.get(start.stop)].name : t('hint.mapPoint'));
  $('start-clear').hidden = !start;
  $('start-set').textContent = t(start ? 'start.change' : 'start.set');
  $('start-set').classList.toggle('primary', !start);
  $('legend').hidden = !start;
}

// ---------- panel ----------
function renderStats() {
  let nFound = 0;
  for (let i = 0; i < S; i++) nFound += found[i];
  $('stat-found').textContent = t('stats.found', { found: number.format(nFound), total: number.format(S) });
  let wanted = 0; // pending stops in the selected categories
  for (let i = 0; i < S; i++) if (!found[i] && !kindOff.has(stops[i].kind)) wanted++;
  $('stat-rest').textContent = start ? t('stats.inRoute', { n: number.format(order.length) }) : t('stats.wanted', { n: number.format(wanted) });
  $('progress-bar').style.width = `${S ? (100 * nFound) / S : 0}%`;
  const bar = $('progress-bar').parentElement;
  bar.setAttribute('aria-valuemax', S);
  bar.setAttribute('aria-valuenow', nFound);
  const total = lengths.reduce((a, b) => a + b, 0);
  let text;
  if (!start) text = t('stats.noStart');
  else if (!order.length && !wanted) text = t('stats.nothing');
  else if (!order.length) text = workerReady ? t('stats.solving') : t('stats.downloading', { percent: downloaded });
  else {
    const parts = CONFIG.routeGroups.map((group) => {
      const units = group.kinds.reduce((sum, kind) => sum + (lengths[kind] || 0), 0);
      return units > 0 ? `${t(`group.${group.key}`)} ${km(units)}` : null;
    });
    text = t('stats.route', { time: duration(totalSeconds), km: km(total), parts: parts.filter(Boolean).join(' · ') }) + (solving ? t('stats.optimising') : '');
  }
  $('stat-distance').textContent = text;
  renderSheet();
}

function renderNext() {
  const box = $('next');
  if (!order.length) {
    box.hidden = true; // the whole section, header included; folding only ever hides its body
    return;
  }
  const i = order[0];
  const s = stops[i];
  const cat = catByKey.get(s.kind);
  box.hidden = false;
  sectionHint('next', s.name);
  $('next-dot').style.background = cat.colour;
  $('next-name').textContent = s.name;
  const distance = legSeconds[0] > 0 ? t('next.away', { time: duration(legSeconds[0]), km: km(legLength[0]) }) : '';
  $('next-meta').textContent = [cat.label, s.area].filter(Boolean).join(' · ') + distance;
  $('next-done').onclick = () => setFound(i, true);
  $('next-show').onclick = () => focusStop(i);
}

function renderChips() {
  const box = $('chips');
  box.replaceChildren();
  const included = categories.filter((cat) => !kindOff.has(cat.key)).length;
  sectionHint('cats', included === categories.length ? t('hint.all') : included ? t('hint.some', { n: included, total: categories.length }) : t('hint.none'));
  for (const cat of categories) {
    let done = 0;
    for (let i = 0; i < S; i++) if (stops[i].kind === cat.key && found[i]) done++;
    const on = !kindOff.has(cat.key);
    box.append(
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          'aria-pressed': String(on),
          title: t(on ? 'cat.remove' : 'cat.add'),
          onclick: () => toggleCategory(cat.key),
        },
        el('span', { class: 'dot', style: { background: cat.colour } }),
        el('span', { text: cat.label }),
        el('span', { class: 'count', text: `${done}/${cat.total}` }),
      ),
    );
  }
}

function listItems() {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const items = [];
  for (let i = 0; i < S; i++) {
    if (kindOff.has(stops[i].kind)) continue;
    if (show === 'pending' && found[i]) continue;
    if (show === 'found' && !found[i]) continue;
    if (words.length && !words.every((word) => haystack[i].includes(word))) continue;
    items.push(i);
  }
  // route order first, then pending stops outside the route, then collected ones
  const weight = (i) => (found[i] ? 2e9 : rank[i] >= 0 ? rank[i] : 1e9);
  items.sort((a, b) => weight(a) - weight(b) || stops[a].name.localeCompare(stops[b].name, language()));
  return items;
}

function renderList() {
  const items = listItems();
  const list = $('list');
  const scroll = list.scrollTop;
  list.replaceChildren();
  const count = t(`list.${show}`, { n: number.format(items.length) }); // list.pending, list.found or list.all
  sectionHint('list', count);
  $('list-info').textContent = query.trim()
    ? t('list.for', { count, query: query.trim() })
    : show === 'found' || !order.length
      ? count
      : t('list.inRouteOrder', { count });
  for (const i of items.slice(0, listLimit)) {
    const s = stops[i];
    const cat = catByKey.get(s.kind);
    const box = el('input', { type: 'checkbox', 'aria-label': t('item.found', { name: s.name }) });
    box.checked = !!found[i];
    box.addEventListener('click', (event) => event.stopPropagation());
    box.addEventListener('change', () => setFound(i, box.checked));
    const row = el(
      'li',
      { class: `row${found[i] ? ' found' : ''}${kindOff.has(s.kind) ? ' off' : ''}`, tabindex: '0', onclick: () => focusStop(i) },
      box,
      el('span', { class: 'dot', style: { background: cat.colour } }),
      el(
        'span',
        { class: 'text' },
        el('span', { class: 'name', text: s.name }),
        el('span', { class: 'meta', text: [cat.label, s.area].filter(Boolean).join(' · ') }),
      ),
      el('span', { class: 'order', text: !found[i] && rank[i] >= 0 ? `#${rank[i] + 1}` : '' }),
    );
    row.addEventListener('keydown', (event) => {
      if (event.target === row && event.key === 'Enter') focusStop(i);
    });
    list.append(row);
  }
  if (items.length > listLimit) {
    list.append(
      el(
        'li',
        {},
        el('button', {
          type: 'button',
          class: 'more',
          text: t('list.more', { n: number.format(Math.min(CONFIG.listPage, items.length - listLimit)) }),
          onclick: () => {
            listLimit += CONFIG.listPage;
            renderList();
          },
        }),
      ),
    );
  }
  list.scrollTop = scroll;
}

function renderAll() {
  renderStats();
  renderNext();
  renderChips();
  renderList();
  renderStart();
  drawBadges();
}

function toast(text, undo) {
  const box = $('toast');
  box.replaceChildren(el('span', { text }));
  if (undo) {
    box.append(
      el('button', {
        type: 'button',
        class: 'link',
        text: t('undo'),
        onclick: () => {
          box.hidden = true;
          undo();
        },
      }),
    );
  }
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, 6000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('copied', { text }));
  } catch {
    toast(t('copyFallback', { text }));
  }
}

/** Loads the list of the owner's own captures; without tools/serve.py there is no list and none are shown. */
async function loadOwnPhotos() {
  try {
    const response = await fetch(`${CONFIG.ownPhotos}index.json`);
    const names = response.ok ? await response.json() : [];
    for (const name of Array.isArray(names) ? names : []) {
      const id = String(name).replace(/\.[^.]+$/, '');
      if (indexById.has(id) && !ownPhotos.has(id)) ownPhotos.set(id, String(name));
    }
  } catch {
    // no listing: nothing to show
  }
  renderPhotosInfo();
}

function renderPhotosInfo() {
  if (LOCAL) $('photos-info').textContent = t('opt.ownPhotos', { n: number.format(ownPhotos.size) });
}

function fatal(text) {
  const box = $('fatal');
  box.textContent = text;
  box.hidden = false;
}

function bindPanel() {
  $('search').addEventListener('input', (event) => {
    query = event.target.value;
    listLimit = CONFIG.listPage;
    $('list').scrollTop = 0;
    renderList();
  });
  for (const tab of document.querySelectorAll('.tabs button')) {
    tab.addEventListener('click', () => {
      show = tab.dataset.show;
      listLimit = CONFIG.listPage;
      for (const other of document.querySelectorAll('.tabs button')) other.setAttribute('aria-pressed', String(other === tab));
      $('list').scrollTop = 0;
      renderList();
    });
  }
  $('opt-follow').checked = follow;
  $('opt-follow').addEventListener('change', (event) => {
    follow = event.target.checked;
    save();
  });
  $('opt-hide').checked = hideFound;
  $('opt-hide').addEventListener('change', (event) => {
    hideFound = event.target.checked;
    save();
    refreshAllMarkers();
  });
  $('opt-style').addEventListener('click', () => {
    const names = Object.keys(CONFIG.baseMaps);
    setBaseMap(names[(names.indexOf(baseMap) + 1) % names.length]);
    save();
  });
  $('opt-reset').addEventListener('click', () => {
    if (!window.confirm(accountId() ? t('opt.resetConfirmSynced') : t('opt.resetConfirm'))) return;
    found.fill(0);
    refreshAllMarkers();
    setStart(null);
  });
  $('about-open').addEventListener('click', openAbout);
  $('opt-export').addEventListener('click', exportProgress);
  $('opt-import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = ''; // so choosing the same file again fires this again
    if (file) importFile(file);
  });
  $('opt-share').addEventListener('click', shareProgress);
  $('start-set').addEventListener('click', () => setPicking(!picking));
  $('pick-cancel').addEventListener('click', () => setPicking(false));
  $('start-clear').addEventListener('click', () => setStart(null));
  document.addEventListener('keydown', (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (event.key === '/' && !typing) {
      event.preventDefault();
      setSection('list', true); // the search box lives in the list section
      $('search').focus();
    } else if (event.key === 'Escape' && picking) {
      setPicking(false);
    } else if (event.key === 'Escape' && document.activeElement === $('search')) {
      $('search').value = '';
      query = '';
      renderList();
    }
  });
}

let source = {}; // stops.json "source": where the data came from
let build = null; // stops.json "build": speeds and other facts of the build
let attribution = ''; // the credit currently shown in the map's corner

function renderCredit() {
  const repo = /^https:\/\//.test(source.repository) ? source.repository : 'https://github.com/fbritoferreira/gta6';
  const date = String(source.commit_date || '').slice(0, 10);
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
  $('credit').replaceChildren(
    t('credit.before'),
    link(repo, 'Open GTA 6 Map'),
    ' (fbritoferreira), ',
    link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'),
    t('credit.modified') + (date ? t('credit.date', { date }) : '') + t('credit.fan'),
  );
  if (attribution) map.attributionControl.removeAttribution(attribution);
  attribution = t('credit.map');
  map.attributionControl.addAttribution(attribution);
  $('legend').replaceChildren(
    ...CONFIG.routeGroups.map(({ key, style }) => {
      const line = el('i', { class: style.dashArray ? 'dashed' : '', style: { borderTopColor: style.color, borderTopWidth: `${Math.round(style.weight)}px` } });
      return el('span', {}, line, el('span', { text: t(`group.${key}`) }));
    }),
  );
}

function renderSpeeds() {
  if (!build || !Array.isArray(build.speed_kmh)) return;
  const speeds = build.speed_kmh.map((v, k) => `${t(`kind.${k}`)} ${number.format(v)} km/h`);
  $('speeds').textContent = t('opt.speeds', { speeds: speeds.join(' · ') });
}

// ---------- about ----------
function openAbout() {
  const dialog = $('about-dialog');
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
  const repo = /^https:\/\//.test(source.repository) ? source.repository : 'https://github.com/fbritoferreira/gta6';
  const date = String(source.commit_date || '').slice(0, 10);
  dialog.replaceChildren(
    el('h2', { text: t('about.title') }),
    el('p', { text: t('about.what') }),
    el('p', { text: t('about.limits') + (date ? ` ${t('about.dataDate', { date })}` : '') }),
    el('h3', { text: t('about.creditsTitle') }),
    el(
      'p',
      {},
      t('about.creditsBefore'),
      link(repo, 'Open GTA 6 Map'),
      ' (fbritoferreira), ',
      link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'),
      t('about.creditsAfter'),
      link('https://leafletjs.com', 'Leaflet'),
      '.',
    ),
    el('h3', { text: t('about.privacyTitle') }),
    el('p', { text: communityOn() ? t('about.privacyAccounts') : t('about.privacy') }),
    el('p', { class: 'dim small', text: t('about.fan') }),
    el('p', { class: 'small' }, link('privacidad.html', t('about.policy'))),
    ...(CONFIG.repository ? [el('p', { class: 'small' }, link(CONFIG.repository, t('about.source')))] : []),
    el('div', { class: 'buttons' }, el('button', { type: 'button', text: t('close'), onclick: () => dialog.close() })),
  );
  if (!dialog.open) dialog.showModal();
}

// ---------- language ----------
// Like the folded sections, the language is a viewing preference with its own storage entry.
const LANGUAGE_KEY = `${CONFIG.storageKey}-lang`;
let drawn = false; // the script-drawn parts of the page exist and can be redrawn in another language

function applyLanguage(code, remember = false) {
  setLanguage(code);
  number = new Intl.NumberFormat(locale());
  translatePage();
  $('opt-lang').value = language();
  $('opt-help').textContent = t(TOUCH ? 'opt.helpTouch' : 'opt.help');
  $('pick-text').textContent = t(TOUCH ? 'pick.bannerTouch' : 'pick.banner');
  setSheet(sheetOpen); // its label is a text too
  if (remember) {
    try {
      localStorage.setItem(LANGUAGE_KEY, language());
    } catch {
      // storage unavailable: the language is chosen again from the browser's on reload
    }
  }
  if (!drawn) return;
  renderBaseMapButton();
  renderCredit();
  renderSpeeds();
  renderPhotosInfo();
  renderAll();
  refreshCommunity();
  $('toast').hidden = true;
  if ($('about-dialog').open) openAbout();
  if (popupItem && indexById.has(popupItem)) openPopup(indexById.get(popupItem));
  else map.closePopup();
}

function bindLanguage() {
  const select = $('opt-lang');
  for (const [code, name] of Object.entries(LANGUAGES)) select.append(el('option', { value: code, text: name }));
  select.addEventListener('change', () => applyLanguage(select.value, true));
  let saved;
  try {
    saved = localStorage.getItem(LANGUAGE_KEY);
  } catch {
    saved = null;
  }
  applyLanguage(pickLanguage(saved, navigator.languages || [navigator.language]));
}

async function main() {
  bindSections();
  bindSheet();
  bindLanguage();
  let data;
  try {
    // no-cache = always check with the server, so a visitor never starts from an outdated list of stops
    const response = await fetch(`${CONFIG.generated}stops.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    fatal(t('fatal.noData', { error: error.message }));
    return;
  }
  stops = data.stops;
  buildId = String((data.build && data.build.id) || '');
  S = stops.length;
  found = new Uint8Array(S);
  rank = new Int32Array(S).fill(-1);
  indexById = new Map(stops.map((s, i) => [s.id, i]));
  const totals = new Map();
  for (const s of stops) totals.set(s.kind, (totals.get(s.kind) || 0) + 1);
  categories = data.categories
    .map((c) => ({
      key: c.key,
      english: c.name,
      colour: c.colour,
      total: totals.get(c.key) || 0,
      get label() {
        return (language() === 'es' && CATEGORY_NAMES[c.key]) || c.name;
      },
    }))
    .sort((a, b) => b.total - a.total);
  for (const cat of categories) catByKey.set(cat.key, cat);
  haystack = stops.map((s) => {
    const cat = catByKey.get(s.kind);
    // both names of the category, so a search works whatever language the page is in
    return norm([s.name, s.type, CATEGORY_NAMES[s.kind] || '', cat.english, s.area, s.id].join(' '));
  });
  restore();
  await loadOwnPhotos();

  createMap();
  bindPanel();
  source = data.source || {};
  build = data.build || null;
  renderCredit();
  renderSpeeds();
  renderAll();
  drawn = true;

  scheduleSolve(true); // only does something if a start was saved
  readAddress();
  window.addEventListener('hashchange', readAddress);
  // pick up what other devices changed when coming back to the tab or to the network
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - syncedAt > 30000) syncNow();
  });
  window.addEventListener('online', syncNow);

  // Optional accounts and community photos; the map does not wait for them.
  map.on('popupclose', () => {
    popupItem = null;
  });
  bindCommunityDialogs();
  initCommunity({
    toast,
    itemName: (id) => (indexById.has(id) ? stops[indexById.get(id)].name : id),
    showItem: (id) => indexById.has(id) && focusStop(indexById.get(id)),
    // redraw the open popup if its photo changed, or when the photos first arrive (no id)
    onPhotosChanged: (id) => (!id || id === popupItem) && refreshPopup(),
    onAccount: (user) => {
      refreshPopup(); // what the card offers depends on who is signed in
      if (user) syncNow();
    },
    syncNote,
  });
}

main();
