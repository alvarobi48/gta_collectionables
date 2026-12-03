// Page logic: map, markers, panel, persistence. The route itself is computed in worker.js.
// All text that comes from the data files is inserted with textContent, never as HTML.
import {
  accountId,
  bindCommunityDialogs,
  canRemovePhotos,
  communityOn,
  communityPhotos,
  initCommunity,
  popupExtras,
  pushProgress,
  refreshCommunity,
  removeCommunityPhoto,
} from './community.js';
import { CATEGORY_NAMES, CONFIG } from './config.js';
import { $, el } from './dom.js';
import { icon } from './icons.js';
import { decodeIds, encodeIds } from './share.js';
import { MARK_ID, mergeMarks, readMarks } from './sync.js';
import { LANGUAGES, language, locale, pickLanguage, setLanguage, t, translatePage } from './i18n.js';

const L = window.L;
let number = new Intl.NumberFormat(locale()); // replaced when the language changes
// Hints about the project folder only make sense to the owner running the page on their own machine.
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// Phones (same breakpoint as the "phone layout" in app.css): the menu starts closed, and closes to show the map.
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
let categories = []; // { key, section, label (in the current language), english, colour, total }
let groups = []; // the menu's sections of categories (CONFIG.sections): { key, off, cats: [category, …] }
const catByKey = new Map();
let found; // Uint8Array(S)
const kindOff = new Set(); // category keys left out of the route
let start = null; // null (points only, no route) | { stop: id } | { x, y }
let picking = false; // waiting for a click on the map to set the start
let follow = true;
let hideFound = false;
let baseMap = 'day';
let show = 'pending';
let query = ''; // what is typed in the search box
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
let card = null; // that popup
// Which photo of the open card the person went to with the arrows (none yet: the first one is shown).
// The card is rebuilt whenever something changes under it (a mark, the language, a sync, photos that
// arrive) and must come back on that same photo.
let shown = { item: null, src: '', at: 0 };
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

// ---------- the menu: a panel over the left edge of the map ----------
// Open, it covers a strip of the map; closed, only its tab shows at the edge and a small bar over the
// map keeps the next stop at hand. A wide screen remembers how it was left; a phone always starts
// with it closed, since the map is what it has room for.
const MENU_KEY = `${CONFIG.storageKey}-menu`;
let menuOpen = true;
let spyRail = () => {}; // marks, in the menu's rail of icons, the section in view (bindRail)

function setMenu(open, remember = true) {
  menuOpen = open;
  $('menu').classList.toggle('closed', !open);
  $('app').classList.toggle('menu-closed', !open);
  $('panel').inert = !open; // slid away, it is out of reach of the keyboard too
  $('menu-tab').setAttribute('aria-expanded', String(open));
  if (!open) closeResults();
  if (!remember || PHONE.matches) return;
  try {
    localStorage.setItem(MENU_KEY, open ? '1' : '0');
  } catch {
    // storage unavailable: the menu is open again on reload
  }
}

/** How many pixels of the map's left side the menu covers right now. */
const menuCover = () => (menuOpen ? $('menu').offsetWidth : 0);

function bindMenu() {
  let saved;
  try {
    saved = localStorage.getItem(MENU_KEY);
  } catch {
    saved = null;
  }
  setMenu(PHONE.matches ? false : saved !== '0', false);
  // it is where it belongs: from here on it slides when it moves
  requestAnimationFrame(() => $('menu').classList.remove('boot'));
  $('menu-tab').addEventListener('click', () => setMenu(!menuOpen));
  $('menu-close').addEventListener('click', () => {
    setMenu(false);
    $('menu-tab').focus();
  });
  bindRail();
}

/** The rail of icons beside the sections: each one jumps to its section, and the one in view is lit. */
function bindRail() {
  const scroll = $('scroll');
  const buttons = [...$('rail').querySelectorAll('button')];
  const sectionOf = (button) => document.querySelector(`.sec[data-sec="${button.dataset.go}"]`);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      setSection(button.dataset.go, true);
      scroll.scrollTo({ top: sectionOf(button).offsetTop - 12 }); // smooth or not: see .scroll in app.css
    });
  }
  let queued = false;
  spyRail = () => {
    queued = false;
    const atEnd = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
    let current = null;
    for (const button of buttons) {
      if (button.hidden) continue;
      if (!current || atEnd || sectionOf(button).offsetTop <= scroll.scrollTop + 40) current = button;
    }
    for (const button of buttons) {
      if (button === current) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  };
  scroll.addEventListener(
    'scroll',
    () => {
      if (!queued) requestAnimationFrame(spyRail);
      queued = true;
    },
    { passive: true },
  );
  spyRail();
}

/** A category's icon: a tile of its colour with its pictogram cut out in dark. `node` is a .tile with an <i> inside. */
function paintTile(node, cat) {
  const image = `url("${cat.icon}")`;
  node.style.background = cat.colour;
  node.firstElementChild.style.maskImage = image;
  node.firstElementChild.style.webkitMaskImage = image;
}

function tile(cat) {
  const node = el('span', { class: 'tile' }, el('i'));
  paintTile(node, cat);
  return node;
}

/** The picture of a collectible in a row or a card: the pin of its type, as on the map, or the tile
 * of its category when the upstream map has no pin for it. */
function stopIcon(i) {
  return pins[i] ? el('img', { class: 'pin', src: pinUrl(pins[i]), alt: '' }) : tile(catByKey.get(stops[i].kind));
}

/** What the bar over the map shows while the menu is closed: the next stop, or the button to set the start, or what is going on. */
function renderBar() {
  const box = $('bar');
  box.classList.toggle('bare', !order.length && !start);
  if (order.length) {
    const i = order[0];
    const s = stops[i];
    const cat = catByKey.get(s.kind);
    const away = legSeconds[0] > 0 ? t('next.away', { time: duration(legSeconds[0]), km: km(legLength[0]) }) : '';
    box.replaceChildren(
      stopIcon(i),
      el(
        'button',
        { type: 'button', class: 'bar-stop', onclick: () => focusStop(i) },
        el('strong', { text: s.name }),
        el('span', { class: 'dim', text: cat.label + away }),
      ),
      el('button', { type: 'button', class: 'primary', text: t('next.done'), onclick: () => setFound(i, true) }),
    );
  } else if (!start) {
    box.replaceChildren(el('button', { type: 'button', class: 'cta', text: t('start.set'), onclick: () => setPicking(!picking) }));
  } else {
    box.replaceChildren(el('span', { class: 'dim', text: $('stat-distance').textContent }));
  }
}

// ---------- persistence ----------
/** Everything worth keeping, as it is stored in the browser and written to an exported file. */
const snapshot = () => ({
  found: stops.filter((_, i) => found[i]).map((s) => s.id),
  off: [...kindOff],
  seen: categories.map((cat) => cat.key), // see readSnapshot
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
  // A category this save has never seen (it was made before the map had it) is as a new visitor
  // finds it: switched off if its section starts off. Saves from before `seen` knew the collectibles only.
  const seen = new Set(Array.isArray(data.seen) ? data.seen : []);
  for (const key of startOff()) if (!seen.has(key) && !out.off.includes(key)) out.off.push(key);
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
  beforeOnly = null;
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
  if (on && PHONE.matches) setMenu(false); // uncover the map to pick on
}

/** Map units of a Leaflet mouse event, or null outside the map square. */
function pointFromEvent(event) {
  const x = Math.round(event.latlng.lng * 10) / 10;
  const y = Math.round(-event.latlng.lat * 10) / 10;
  return x < 0 || y < 0 || x > CONFIG.mapSize || y > CONFIG.mapSize ? null : { x, y };
}

let beforeOnly = null; // the categories that were off before one was left alone (onlyCategory), to put back

/** The categories that start switched off: those of the sections marked `off` in CONFIG.sections. */
const startOff = () => groups.filter((group) => group.off).flatMap((group) => group.cats.map((cat) => cat.key));

/**
 * The categories the progress figures count: those of every section with something switched on (so
 * hiding one category does not shrink the total, but a section nobody turned on stays out of it).
 * With everything off, those of the sections that start on.
 */
function countedKinds() {
  let live = groups.filter((group) => group.cats.some((cat) => !kindOff.has(cat.key)));
  if (!live.length) live = groups.filter((group) => !group.off);
  return new Set(live.flatMap((group) => group.cats.map((cat) => cat.key)));
}

/** How many of the counted stops there are, and how many of them are collected. */
function progress() {
  const kinds = countedKinds();
  let total = 0;
  let done = 0;
  for (let i = 0; i < S; i++) {
    if (!kinds.has(stops[i].kind)) continue;
    total++;
    done += found[i];
  }
  return { total, done };
}

/** After the set of categories in the route has changed. */
function categoriesChanged() {
  order = order.filter((i) => !kindOff.has(stops[i].kind));
  updateRanks();
  save();
  refreshAllMarkers();
  renderAll();
  scheduleSolve(true);
}

function toggleCategory(key) {
  beforeOnly = null;
  if (kindOff.has(key)) kindOff.delete(key);
  else kindOff.add(key);
  categoriesChanged();
}

function setAllCategories(on) {
  beforeOnly = null;
  kindOff.clear();
  if (!on) for (const cat of categories) kindOff.add(cat.key);
  categoriesChanged();
}

/** Switches a whole section of the menu: off if any of its categories is on, else on. */
function toggleGroup(group) {
  beforeOnly = null;
  const anyOn = group.cats.some((cat) => !kindOff.has(cat.key));
  for (const cat of group.cats) {
    if (anyOn) kindOff.add(cat.key);
    else kindOff.delete(cat.key);
  }
  categoriesChanged();
}

/** Leaves only this category in the route; if it already is the only one, puts back what was on before. */
function onlyCategory(key) {
  const one = kindOff.size === categories.length - 1; // a single category is on
  if (one && !kindOff.has(key)) {
    // back to what was on before leaving one alone; if that is not known (a reload since), to how a new visitor starts
    const back = beforeOnly || startOff();
    kindOff.clear();
    for (const other of back) kindOff.add(other);
    beforeOnly = null;
  } else {
    if (!one) beforeOnly = [...kindOff];
    kindOff.clear();
    for (const cat of categories) if (cat.key !== key) kindOff.add(cat.key);
  }
  categoriesChanged();
}

function focusStop(i) {
  const s = stops[i];
  if (PHONE.matches) setMenu(false); // uncover the map
  openPopup(i); // first, to know how tall its card is
  // Centre the point in what the menu leaves of the map, and as far below the middle as it takes
  // for its card (photo included) to fit above it.
  const card = $('map').querySelector('.leaflet-popup');
  const below = Math.max(0, Math.min((card ? card.offsetHeight : 300) / 2 + 10, map.getSize().y / 2 - 40));
  const zoom = Math.max(map.getZoom(), 4);
  const centre = map.unproject(map.project([-s.y, s.x], zoom).subtract([menuCover() / 2, below]), zoom);
  map.flyTo(centre, zoom, { duration: 0.6 });
}

// ---------- map ----------
// Seen from afar a collectible is a dot of its category's colour; from close, the pin of its type
// (the pictures Open GTA 6 Map draws them with), with its tip on the spot. Both are drawn on the
// map's canvas. A collected one is the same, faded.
const PIN_FROM = 7.5; // marker radius, in pixels, from which the pins are drawn
const PIN_HEIGHT = 2.6; // height of a pin, in marker radii…
const PIN_SMALLEST = 28; // …and the least it is, in pixels: smaller, its drawing cannot be told
const PIN_SHAPE = 56 / 64; // width / height of the upstream pictures
const sprites = new Map(); // pin name, or "kind:<category key>" -> picture to stamp on the map, once loaded
let pinNames = new Set(); // the pins the upstream map has
let pins = []; // per stop: the name of its pin, or '' (it then gets one drawn here, in its category's colour)

const pinUrl = (name) => `${CONFIG.pins}${name}.webp`;
const spriteKey = (i) => pins[i] || `kind:${stops[i].kind}`;

/** The pin of a stop: the one of its type if the upstream map has it, else the one of its category. */
function pinOf(s) {
  const slug = String(s.type || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return [CONFIG.pinOfType[s.type], slug, CONFIG.pinOfKind[s.kind]].find((name) => name && pinNames.has(name)) || '';
}

/** Reads which pins the upstream map has; without that list every collectible gets a pin drawn here. */
async function loadPins() {
  try {
    const response = await fetch(`${CONFIG.pins}index.json`);
    const names = response.ok ? await response.json() : [];
    pinNames = new Set((Array.isArray(names) ? names : []).filter((name) => /^[a-z0-9-]+$/.test(name)));
  } catch {
    // no list: no upstream pins
  }
  pins = stops.map(pinOf);
}

function markerRadius() {
  return Math.max(2.2, Math.min(13, 3 + map.getZoom() * 1.6));
}

/** Width and height, in pixels, of the pin of a marker of radius r. */
function pinSize(r) {
  const h = Math.max(PIN_SMALLEST, r * PIN_HEIGHT);
  return { w: h * PIN_SHAPE, h };
}

/** A pin for a category the upstream map has none for: the same shape, in the category's colour, with its pictogram. */
function drawPin(cat, pictogram) {
  const W = 112;
  const H = 128;
  const canvas = el('canvas', { width: W, height: H });
  const ctx = canvas.getContext('2d');
  const shape = new Path2D();
  shape.roundRect(6, 6, W - 12, 94, 24);
  shape.moveTo(W / 2 - 15, 98);
  shape.lineTo(W / 2, H - 7);
  shape.lineTo(W / 2 + 15, 98);
  shape.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#131015';
  ctx.stroke(shape);
  ctx.fillStyle = cat.colour;
  ctx.fill(shape);
  // the pictogram, recoloured: the file draws it in black
  const glyph = el('canvas', { width: W, height: H });
  const gtx = glyph.getContext('2d');
  const size = 62;
  gtx.drawImage(pictogram, (W - size) / 2, 53 - size / 2, size, size);
  gtx.globalCompositeOperation = 'source-in';
  gtx.fillStyle = '#15112b';
  gtx.fillRect(0, 0, W, H);
  ctx.drawImage(glyph, 0, 0);
  return canvas;
}

/** Loads each picture once, to be stamped on the map for every marker that uses it. */
function loadSprites() {
  const ready = (key, picture) => {
    sprites.set(key, picture);
    for (let i = 0; i < S; i++) if (onMap[i] && spriteKey(i) === key) markers[i].setStyle(markerStyle(i));
    drawBadges();
  };
  // a picture that is missing leaves its markers as dots
  for (const key of new Set(stops.map((_, i) => spriteKey(i)))) {
    const image = new Image();
    if (key.startsWith('kind:')) {
      const cat = catByKey.get(key.slice(5));
      image.onload = () => ready(key, drawPin(cat, image));
      image.src = cat.icon;
    } else {
      image.onload = () => ready(key, image);
      image.src = pinUrl(key);
    }
  }
}

function markerStyle(i) {
  const r = markerRadius();
  const colour = catByKey.get(stops[i].kind).colour;
  const sprite = (r >= PIN_FROM && sprites.get(spriteKey(i))) || null;
  if (found[i]) return { radius: r * 0.8, sprite, color: '#0b0d14', weight: 0.5, opacity: 0.35, fillColor: colour, fillOpacity: 0.4 };
  return { radius: r, sprite, color: '#0b0d14', weight: 1.2, opacity: 0.9, fillColor: colour, fillOpacity: 1 };
}

/** How far above its spot the top of a collectible's marker is, less a little: where its card and its name hang from. */
function markerLift(i) {
  const style = markerStyle(i);
  return style.sprite ? pinSize(style.radius).h - 3 : 4;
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
  renderActions();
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
    zoomControl: false,
  });
  L.control.zoom({ position: 'topright' }).addTo(map); // the left edge belongs to the menu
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
  const fit = () => map.fitBounds(everything, { paddingTopLeft: [menuCover(), 0] }); // in the part the menu leaves free
  fit();
  // Opened in a hidden or not yet laid out tab the map has no size: fit again once it gets one.
  if (map.getSize().x < 50 || map.getSize().y < 50) map.once('resize', fit);
  // Leaflet only re-measures on window resize; the map can also change size when its tab or pane is shown.
  new ResizeObserver(() => map.invalidateSize()).observe($('map'));

  // A circle marker that, given a picture (options.sprite), stamps it as a pin standing on the spot,
  // in place of the circle. This reaches into how Leaflet's canvas draws, clears and hit-tests a
  // circle; Leaflet is a fixed copy in vendor/, so it changes only when that copy is replaced.
  const Circle = L.CircleMarker.prototype;
  const StopMarker = L.CircleMarker.extend({
    // the box the canvas must repaint for this marker, and in which a click is on it
    _updateBounds() {
      if (!this.options.sprite) return Circle._updateBounds.call(this);
      const { w, h } = pinSize(this._radius);
      const slack = this._clickTolerance();
      this._pxBounds = new L.Bounds(this._point.subtract([w / 2 + slack, h + slack]), this._point.add([w / 2 + slack, slack]));
    },
    _containsPoint(point) {
      return this.options.sprite ? this._pxBounds.contains(point) : Circle._containsPoint.call(this, point);
    },
    _updatePath() {
      const sprite = this.options.sprite;
      const renderer = this._renderer;
      if (!sprite) {
        renderer._updateCircle(this);
      } else if (renderer._drawing && !this._empty()) {
        const { w, h } = pinSize(this._radius);
        renderer._ctx.globalAlpha = this.options.fillOpacity;
        renderer._ctx.drawImage(sprite, this._point.x - w / 2, this._point.y - h, w, h);
        renderer._ctx.globalAlpha = 1;
      }
    },
  });
  // The name of the collectible under the mouse, like the reference's.
  const hoverTip = L.tooltip({ direction: 'top', className: 'hover-tip', opacity: 1 });
  const showTip = (i) => {
    if (TOUCH || picking || popupItem === stops[i].id) return;
    hoverTip.options.offset = L.point(0, -markerLift(i));
    hoverTip.setLatLng([-stops[i].y, stops[i].x]).setContent(el('span', { text: stops[i].name }));
    map.openTooltip(hoverTip);
  };
  const hideTip = () => map.closeTooltip(hoverTip);
  onMap = new Uint8Array(S);
  markers = stops.map((s, i) =>
    new StopMarker([-s.y, s.x], { renderer: stopRenderer, pane: 'stops', bubblingMouseEvents: false })
      .on('click', () => {
        hideTip();
        if (picking) setStart({ stop: s.id });
        else openPopup(i);
      })
      .on('mouseover', () => showTip(i))
      .on('mouseout', hideTip)
      .on('contextmenu', () => setFound(i, !found[i])),
  );
  refreshAllMarkers();
  loadSprites();
  map.on('zoomend', refreshAllMarkers);
  map.on('zoomend', drawBadges);
  map.on('zoomend', () => {
    // the marker under the open card changed size: keep the card hanging from its top
    if (!popupItem || !card || !map.hasLayer(card)) return;
    card.options.offset = L.point(0, -markerLift(indexById.get(popupItem)));
    card._updatePosition();
  });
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
      el(
        'div',
        { class: 'popup-body' },
        el('h2', { text: t('start.mapPoint') }),
        el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'primary', text: t('start.here'), onclick: () => setStart(point) })),
      ),
    );
    L.popup(popupOptions()).setLatLng(event.latlng).setContent(content).openOn(map);
  });
  setBaseMap(baseMap);
}

/** Redraws the open card, if any: its photo or what it offers may have changed under it. */
function refreshPopup() {
  if (popupItem && indexById.has(popupItem)) openPopup(indexById.get(popupItem));
}

// Every card is as wide as the reference's: 18rem, less on a narrow phone (see .leaflet-popup-content).
// When one opens, the map moves if it must so that the card is clear of the menu, its tab and the edges.
const popupOptions = (lift = 4) => ({
  offset: [0, -lift],
  minWidth: 288,
  maxWidth: 288,
  autoPanPaddingTopLeft: [menuCover() + 46, 12],
  autoPanPaddingBottomRight: [12, 12],
});

function openPopup(i) {
  const s = stops[i];
  const cat = catByKey.get(s.kind);
  let status;
  if (!start) status = t('popup.noStart');
  else if (rank[i] >= 0) status = t('popup.rank', { n: number.format(rank[i] + 1), total: number.format(order.length) });
  else status = t(kindOff.has(s.kind) ? 'popup.off' : 'popup.wait');
  const content = el('div', { class: 'popup' });
  // photos, in this order: the community's approved ones (the newest first), the owner's file in public/photos, upstream's
  const slides = communityPhotos(s.id).map((photo) => ({ src: photo.url, photo }));
  const own = ownPhotos.get(s.id);
  if (own) slides.push({ src: CONFIG.ownPhotos + encodeURIComponent(own) });
  if (s.screenshot) slides.push({ src: CONFIG.screenshots + s.screenshot });
  if (slides.length) content.append(gallery(s, slides));
  const body = el('div', { class: 'popup-body' }, el('h2', { text: s.name }), el('p', { class: 'kind' }, stopIcon(i), el('span', { text: cat.label })));
  content.append(body);
  if (s.description) body.append(el('p', { class: 'text', text: s.description }));
  const facts = el('dl');
  const fact = (name, value, chip) =>
    facts.append(el('div', {}, el('dt', { text: name }), el('dd', {}, chip ? el('span', { class: 'chip', text: value }) : value)));
  if (s.type && s.type !== cat.label) fact(t('popup.type'), s.type, true);
  if (s.area) fact(t('popup.zone'), s.area, true);
  if (!found[i]) fact(t('popup.route'), status);
  body.append(facts);
  if (!slides.length) {
    const terms = `GTA 6 ${s.name} ${cat.english} location`;
    const href = CONFIG.imageSearch.replace('%s', encodeURIComponent(terms));
    body.append(el('p', {}, el('a', { class: 'find', href, target: '_blank', rel: 'noopener noreferrer', text: t('popup.noShot') })));
  }
  if (!own && LOCAL) {
    const file = `${s.id}.png`;
    body.append(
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
  body.append(...popupExtras(s.id));
  const tool = (name, label, onclick) => el('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, onclick }, icon(name));
  body.append(
    el(
      'div',
      { class: 'popup-actions' },
      el(
        'button',
        { type: 'button', class: 'mark', 'aria-pressed': String(!!found[i]), onclick: () => setFound(i, !found[i]) },
        el('i', { class: 'check' }),
        el('span', { text: t('popup.found') }),
      ),
      el(
        'div',
        { class: 'popup-tools' },
        tool('route', t('start.here'), () => setStart({ stop: s.id })),
        tool('link', t('popup.copyLink'), () => giveLink(`${pageAddress()}#item=${encodeURIComponent(s.id)}`, t('link.copied'))),
      ),
    ),
  );
  card = L.popup(popupOptions(markerLift(i)))
    .setLatLng([-s.y, s.x])
    .setContent(content)
    .openOn(map);
  popupItem = s.id;
}

/**
 * The photos of a card, one at a time. With several there are arrows to go from one to the next
 * (also the arrow keys, and a swipe); an admin gets a button to take down the community photo on screen.
 */
function gallery(s, slides) {
  if (shown.item !== s.id) shown = { item: s.id, src: '', at: 0 };
  let at = slides.findIndex((slide) => slide.src === shown.src);
  if (at < 0) at = Math.min(shown.at, slides.length - 1); // none was chosen yet, or that photo is gone
  const image = el('img', { alt: t('popup.shotAlt', { name: s.name }) });
  const link = el('a', { class: 'shot', target: '_blank', rel: 'noopener', title: t('popup.shotOpen') }, image);
  const count = el('span', { class: 'shot-count' });
  const remove = el(
    'button',
    {
      type: 'button',
      class: 'shot-btn remove',
      title: t('photo.remove'),
      'aria-label': t('photo.remove'),
      onclick: () => removeCommunityPhoto(s.id, slides[at].photo),
    },
    icon('trash'),
  );
  const show = () => {
    image.src = link.href = slides[at].src;
    count.textContent = `${at + 1} / ${slides.length}`;
    remove.hidden = !(slides[at].photo && canRemovePhotos());
    if (slides.length > 1) new Image().src = slides[(at + 1) % slides.length].src; // have the next one ready
  };
  const go = (to) => {
    at = (to + slides.length) % slides.length;
    shown = { item: s.id, src: slides[at].src, at };
    show();
  };
  show();
  const box = el('div', { class: 'shots' }, link, remove);
  if (slides.length < 2) return box;
  const arrow = (side, label, step) =>
    el('button', { type: 'button', class: `shot-btn ${side}`, title: label, 'aria-label': label, onclick: () => go(at + step) }, icon(side));
  box.append(arrow('left', t('popup.shotPrev'), -1), arrow('right', t('popup.shotNext'), 1), count);
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation(); // or the map would move too
    go(at + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  let from = null; // where a finger went down
  box.addEventListener(
    'touchstart',
    (event) => {
      from = event.touches.length === 1 ? event.touches[0].clientX : null;
    },
    { passive: true },
  );
  box.addEventListener('touchend', (event) => {
    const moved = from === null ? 0 : event.changedTouches[0].clientX - from;
    from = null;
    if (Math.abs(moved) > 40) go(at + (moved < 0 ? 1 : -1));
  });
  return box;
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
    // beside the dot, or on the top right corner of the pin
    const style = markerStyle(order[k]);
    const pin = style.sprite && pinSize(style.radius);
    const anchor = pin ? [7 - pin.w / 2, size + pin.h - 9] : [-5, size + 5];
    L.marker([-s.y, s.x], {
      pane: 'badges',
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: big ? 'badge first' : 'badge', html: String(k + 1), iconSize: [size, size], iconAnchor: anchor }),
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
  $('start-set').classList.toggle('cta', !start); // the one loud button, while it is the step to take
  $('legend').hidden = !start;
}

// ---------- panel ----------
function renderStats() {
  const { total: nTotal, done: nFound } = progress();
  $('stat-found').textContent = t('stats.found', { found: number.format(nFound), total: number.format(nTotal) });
  let wanted = 0; // pending stops in the selected categories
  for (let i = 0; i < S; i++) if (!found[i] && !kindOff.has(stops[i].kind)) wanted++;
  $('stat-rest').textContent = start ? t('stats.inRoute', { n: number.format(order.length) }) : t('stats.wanted', { n: number.format(wanted) });
  $('progress-bar').style.width = `${nTotal ? (100 * nFound) / nTotal : 0}%`;
  const bar = $('progress-bar').parentElement;
  bar.setAttribute('aria-valuemax', nTotal);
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
  renderBar();
}

function renderNext() {
  const box = $('next');
  const jump = $('rail').querySelector('[data-go="next"]');
  if (!order.length) {
    box.hidden = jump.hidden = true; // the whole section, header included; folding only ever hides its body
    spyRail();
    return;
  }
  const i = order[0];
  const s = stops[i];
  const cat = catByKey.get(s.kind);
  box.hidden = jump.hidden = false;
  sectionHint('next', s.name);
  const picture = stopIcon(i);
  picture.id = 'next-icon';
  $('next-icon').replaceWith(picture);
  $('next-name').textContent = s.name;
  const distance = legSeconds[0] > 0 ? t('next.away', { time: duration(legSeconds[0]), km: km(legLength[0]) }) : '';
  $('next-meta').textContent = [cat.label, s.area].filter(Boolean).join(' · ') + distance;
  $('next-done').onclick = () => setFound(i, true);
  $('next-show').onclick = () => focusStop(i);
  spyRail();
}

/** The buttons above the sections: every category on or off, collected ones on the map, the night map. */
function renderActions() {
  const included = categories.filter((cat) => !kindOff.has(cat.key)).length;
  $('cats-all').disabled = included === categories.length;
  $('cats-none').disabled = included === 0;
  $('toggle-found').setAttribute('aria-pressed', String(!hideFound));
  $('found-count').textContent = number.format(progress().done);
  $('toggle-night').setAttribute('aria-pressed', String(baseMap === 'night'));
}

function renderCategories() {
  const done = new Map();
  let any = 0;
  for (let i = 0; i < S; i++) {
    if (!found[i]) continue;
    done.set(stops[i].kind, (done.get(stops[i].kind) || 0) + 1);
    any++;
  }
  for (const group of groups) {
    const included = group.cats.filter((cat) => !kindOff.has(cat.key)).length;
    sectionHint(
      group.key,
      included === group.cats.length ? t('hint.all') : included ? t('hint.some', { n: included, total: group.cats.length }) : t('hint.none'),
    );
    const eye = $(`eye-${group.key}`);
    const label = `${t(`sec.${group.key}`)}: ${t(included ? 'cats.none' : 'cats.all')}`;
    eye.setAttribute('aria-pressed', String(included > 0));
    eye.setAttribute('aria-label', label);
    eye.title = label;
    const box = $(`cats-${group.key}`);
    box.replaceChildren();
    for (const cat of group.cats) {
      const on = !kindOff.has(cat.key);
      // the count is the total until something is collected, then "collected/total"
      const count = any ? `${number.format(done.get(cat.key) || 0)}/${number.format(cat.total)}` : number.format(cat.total);
      box.append(
        el(
          'button',
          {
            type: 'button',
            class: 'cat',
            'aria-pressed': String(on),
            onclick: () => toggleCategory(cat.key),
            oncontextmenu: (event) => {
              event.preventDefault();
              onlyCategory(cat.key);
            },
          },
          tile(cat),
          el('span', { class: 'name', text: cat.label }),
          el('span', { class: 'count', text: count }),
        ),
      );
    }
  }
}

// ---------- search ----------
// Typing in the search box opens a list of the collectibles that match, whatever their category;
// choosing one flies to it on the map. The list of the route below is not filtered by it.
const RESULTS = 30;
let results = []; // stop indices on show
let activeResult = -1;

function closeResults() {
  $('search-results').hidden = true;
  $('search').setAttribute('aria-expanded', 'false');
  $('search').removeAttribute('aria-activedescendant');
}

/** `text` with the parts that match any of `words` (already normalised) wrapped in <mark>. */
function marked(text, words) {
  // norm() can change the length of a text (an accented letter may be one character or two), so
  // match on a normalised copy made one character at a time, which keeps the positions.
  const chars = [...text];
  const plain = chars.map((char) => norm(char) || ' ');
  const hit = new Uint8Array(chars.length);
  const flat = plain.map((part) => part[0]).join('');
  for (const word of words) {
    for (let at = flat.indexOf(word); at >= 0; at = flat.indexOf(word, at + 1)) hit.fill(1, at, at + word.length);
  }
  const nodes = [];
  for (let k = 0; k < chars.length;) {
    let end = k;
    while (end < chars.length && hit[end] === hit[k]) end++;
    const part = chars.slice(k, end).join('');
    nodes.push(hit[k] ? el('mark', { text: part }) : part);
    k = end;
  }
  return nodes;
}

function renderResults() {
  const box = $('search-results');
  const words = norm(query).split(/\s+/).filter(Boolean);
  $('search-clear').hidden = !query;
  if (!words.length) {
    results = [];
    closeResults();
    return;
  }
  const all = [];
  for (let i = 0; i < S; i++) if (words.every((word) => haystack[i].includes(word))) all.push(i);
  // first those of the sections that are switched on (the rest are not on the map), then those whose
  // name has the first word, then by name
  const counted = countedKinds();
  const hidden = (i) => (counted.has(stops[i].kind) ? 0 : 1);
  const inName = (i) => (norm(stops[i].name).includes(words[0]) ? 0 : 1);
  all.sort((a, b) => hidden(a) - hidden(b) || inName(a) - inName(b) || stops[a].name.localeCompare(stops[b].name, language(), { numeric: true }));
  results = all.slice(0, RESULTS);
  activeResult = results.length ? 0 : -1;
  box.replaceChildren(el('div', { class: 'results-head', text: results.length ? t('search.results') : t('search.none') }));
  results.forEach((i, k) => {
    const s = stops[i];
    const cat = catByKey.get(s.kind);
    box.append(
      el(
        'div',
        { class: 'result', role: 'option', id: `result-${k}`, 'aria-selected': String(k === activeResult), onclick: () => pickResult(k) },
        stopIcon(i),
        el(
          'span',
          { class: 'text' },
          el('span', { class: 'name' }, ...marked(s.name, words)),
          el('span', { class: 'meta', text: [cat.label, s.area].filter(Boolean).join(' · ') }),
        ),
      ),
    );
  });
  if (all.length > results.length) box.append(el('div', { class: 'results-more', text: t('search.more', { n: number.format(all.length - results.length) }) }));
  box.hidden = false;
  box.scrollTop = 0;
  $('search').setAttribute('aria-expanded', 'true');
  setActiveResult(activeResult);
}

function setActiveResult(k) {
  activeResult = k;
  const box = $('search-results');
  for (const option of box.querySelectorAll('.result')) option.setAttribute('aria-selected', String(option.id === `result-${k}`));
  if (k < 0) {
    $('search').removeAttribute('aria-activedescendant');
    return;
  }
  $('search').setAttribute('aria-activedescendant', `result-${k}`);
  box.querySelector(`#result-${k}`).scrollIntoView({ block: 'nearest' });
}

function pickResult(k) {
  if (k < 0 || k >= results.length) return;
  const i = results[k];
  closeResults();
  $('search').blur();
  focusStop(i);
}

function clearSearch() {
  $('search').value = '';
  query = '';
  renderResults();
}

function bindSearch() {
  const input = $('search');
  input.addEventListener('input', () => {
    query = input.value;
    renderResults();
  });
  input.addEventListener('focus', () => {
    if (query.trim()) renderResults();
  });
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (event) => {
    const open = !$('search-results').hidden && results.length;
    if (event.key === 'ArrowDown' && open) {
      event.preventDefault();
      setActiveResult((activeResult + 1) % results.length);
    } else if (event.key === 'ArrowUp' && open) {
      event.preventDefault();
      setActiveResult((activeResult - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      pickResult(activeResult);
    } else if (event.key === 'Escape') {
      event.stopPropagation(); // not also what Escape does elsewhere on the page
      if (query) clearSearch();
      else input.blur();
    }
  });
  // a press on the results must not take the focus from the box, or they would close under the finger
  $('search-results').addEventListener('mousedown', (event) => event.preventDefault());
  $('search-clear').addEventListener('mousedown', (event) => event.preventDefault());
  $('search-clear').addEventListener('click', () => {
    clearSearch();
    input.focus();
  });
}

function listItems() {
  const items = [];
  for (let i = 0; i < S; i++) {
    if (kindOff.has(stops[i].kind)) continue;
    if (show === 'pending' && found[i]) continue;
    if (show === 'found' && !found[i]) continue;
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
  list.replaceChildren();
  const count = t(`list.${show}`, { n: number.format(items.length) }); // list.pending, list.found or list.all
  sectionHint('list', count);
  $('list-info').textContent = show === 'found' || !order.length ? count : t('list.inRouteOrder', { count });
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
      stopIcon(i),
      el(
        'span',
        { class: 'text' },
        el('span', { class: 'name', text: s.name }),
        el('span', { class: 'meta', text: [!found[i] && rank[i] >= 0 ? `#${rank[i] + 1}` : '', cat.label, s.area].filter(Boolean).join(' · ') }),
      ),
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
}

function renderAll() {
  renderStats();
  renderNext();
  renderActions();
  renderCategories();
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
  bindSearch();
  $('cats-all').addEventListener('click', () => setAllCategories(true));
  $('cats-none').addEventListener('click', () => setAllCategories(false));
  for (const group of groups) $(`eye-${group.key}`).addEventListener('click', () => toggleGroup(group));
  $('toggle-found').addEventListener('click', () => {
    hideFound = !hideFound;
    save();
    refreshAllMarkers();
    renderActions();
  });
  $('toggle-night').addEventListener('click', () => {
    setBaseMap(baseMap === 'night' ? 'day' : 'night');
    save();
  });
  for (const tab of document.querySelectorAll('.tabs button')) {
    tab.addEventListener('click', () => {
      show = tab.dataset.show;
      listLimit = CONFIG.listPage;
      for (const other of document.querySelectorAll('.tabs button')) other.setAttribute('aria-pressed', String(other === tab));
      renderList();
    });
  }
  $('opt-follow').checked = follow;
  $('opt-follow').addEventListener('change', (event) => {
    follow = event.target.checked;
    save();
  });
  $('opt-reset').addEventListener('click', () => {
    if (!window.confirm(accountId() ? t('opt.resetConfirmSynced') : t('opt.resetConfirm'))) return;
    found.fill(0);
    refreshAllMarkers();
    setStart(null);
  });
  $('about-open').addEventListener('click', openAbout);
  $('help-open').addEventListener('click', openHelp);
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
    if (event.key === '/' && !typing && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      setMenu(true); // the search box is at the top of the menu
      $('search').focus();
    } else if (event.key === 'Escape' && picking) {
      setPicking(false);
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

// ---------- about and help ----------
/** A titled box inside a dialog. */
const box = (title, ...children) => el('section', { class: 'box' }, el('h3', { text: title }), ...children);

function openAbout() {
  const dialog = $('about-dialog');
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
  const repo = /^https:\/\//.test(source.repository) ? source.repository : 'https://github.com/fbritoferreira/gta6';
  const date = String(source.commit_date || '').slice(0, 10);
  dialog.replaceChildren(
    el('h2', { text: t('about.title') }),
    el('p', { text: t('about.what') }),
    el('p', { class: 'dim', text: t('about.limits') + (date ? ` ${t('about.dataDate', { date })}` : '') }),
    box(
      t('about.creditsTitle'),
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
    ),
    box(
      t('about.privacyTitle'),
      el('p', { text: communityOn() ? t('about.privacyAccounts') : t('about.privacy') }),
      el('p', { class: 'small' }, link('privacidad.html', t('about.policy'))),
    ),
    el('p', { class: 'dim small', text: t('about.fan') }),
    ...(CONFIG.repository ? [el('p', { class: 'small' }, link(CONFIG.repository, t('about.source')))] : []),
  );
  if (!dialog.open) dialog.showModal();
}

function openHelp() {
  const dialog = $('help-dialog');
  dialog.replaceChildren(
    el('h2', { text: t('help.title') }),
    box(t('sec.start'), el('p', { text: t(TOUCH ? 'help.routeTouch' : 'help.route') })),
    box(t('help.onMap'), el('p', { text: t(TOUCH ? 'opt.helpTouch' : 'opt.help') })),
    box(t('menu.tab'), el('p', { text: t(TOUCH ? 'help.menuTouch' : 'help.menu') })),
  );
  if (!dialog.open) dialog.showModal();
}

/** Every dialog gets a close button in its corner, whoever draws its content and whenever. */
function bindDialogs() {
  for (const dialog of document.querySelectorAll('dialog.dialog')) {
    const add = () => {
      if (!dialog.childElementCount || dialog.querySelector(':scope > .dialog-x')) return;
      // last in the dialog, so that opening it still puts the focus on its first button
      dialog.append(
        el('button', { type: 'button', class: 'dialog-x icon-btn', title: t('close'), 'aria-label': t('close'), onclick: () => dialog.close() }, icon('x')),
      );
    };
    new MutationObserver(add).observe(dialog, { childList: true });
  }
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
  if (remember) {
    try {
      localStorage.setItem(LANGUAGE_KEY, language());
    } catch {
      // storage unavailable: the language is chosen again from the browser's on reload
    }
  }
  if (!drawn) return;
  renderCredit();
  renderSpeeds();
  renderPhotosInfo();
  renderAll();
  refreshCommunity();
  $('toast').hidden = true;
  if ($('about-dialog').open) openAbout();
  if ($('help-dialog').open) openHelp();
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
  bindMenu();
  bindDialogs();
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
      section: CONFIG.sections.some((section) => section.key === c.section) ? c.section : CONFIG.sections[0].key,
      icon: CONFIG.ownIcons[c.key] || `${CONFIG.icons}${c.key}.svg`,
      total: totals.get(c.key) || 0,
      get label() {
        return (language() === 'es' && CATEGORY_NAMES[c.key]) || c.name;
      },
    }))
    .sort((a, b) => b.total - a.total);
  for (const cat of categories) catByKey.set(cat.key, cat);
  groups = CONFIG.sections.map((section) => ({ ...section, cats: categories.filter((cat) => cat.section === section.key) }));
  for (const group of groups) {
    // a section the data has nothing for is not shown, nor is its button in the rail
    document.querySelector(`.sec[data-sec="${group.key}"]`).hidden = !group.cats.length;
    $('rail').querySelector(`[data-go="${group.key}"]`).hidden = !group.cats.length;
  }
  for (const key of startOff()) kindOff.add(key); // until a saved state says otherwise
  haystack = stops.map((s) => {
    const cat = catByKey.get(s.kind);
    // both names of the category, so a search works whatever language the page is in
    return norm([s.name, s.type, CATEGORY_NAMES[s.kind] || '', cat.english, s.area, s.id].join(' '));
  });
  restore();
  await Promise.all([loadOwnPhotos(), loadPins()]);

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
    card = null;
  });
  bindCommunityDialogs();
  initCommunity({
    toast,
    itemName: (id) => (indexById.has(id) ? stops[indexById.get(id)].name : id),
    showItem: (id) => indexById.has(id) && focusStop(indexById.get(id)),
    // redraw the open popup if its photo changed, or when the photos first arrive (no id)
    onPhotosChanged: (id, added) => {
      if (id && id !== popupItem) return;
      if (added) shown = { item: id, src: added.url, at: 0 }; // show the one that has just arrived
      refreshPopup();
    },
    onAccount: (user) => {
      refreshPopup(); // what the card offers depends on who is signed in
      if (user) syncNow();
    },
    syncNote,
  });
}

main();
