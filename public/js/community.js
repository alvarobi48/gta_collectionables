// The screens of the optional community features: account, sending a photo, admin review.
// main.js calls initCommunity() once; if no backend is configured nothing here is ever shown.
import * as backend from './backend.js';
import { CONFIG } from './config.js';
import { $, el } from './dom.js';
import { inAppBrowser } from './device.js';
import { locale, t } from './i18n.js';
import { prepareImage } from './images.js';

// A finger gets the phone's own camera and picker; a mouse gets the file dialog and the webcam.
const TOUCH = window.matchMedia('(pointer: coarse)').matches;

let on = false;
let waiting = 0; // admin: photos waiting for review
let photos = new Map(); // item id -> [{ id, path, url }, …] (approved photos, the newest first)
let hooks = {
  toast: () => {},
  itemName: (id) => id, // display name of a collectible
  showItem: () => {}, // centre the map on a collectible and open its popup
  onPhotosChanged: () => {}, // (itemId?, photo?) the approved photos changed; `photo` is the one just added
  onAccount: () => {}, // (user id or null) somebody signed in or out
  syncNote: () => '', // one line for the account screen about the state of the progress sync
};
const previews = []; // object URLs to release when the review screen closes

/** The approved community photos of an item, the newest first ([] when it has none). */
export const communityPhotos = (itemId) => photos.get(itemId) || [];

/** Whether the person at the screen may take published photos down (an admin). */
export const canRemovePhotos = () => on && backend.isAdmin();

function addPhoto(itemId, photo) {
  photos.set(itemId, [photo, ...communityPhotos(itemId)]);
  hooks.onPhotosChanged(itemId, photo);
}

/** Admin: takes one published photo down, after asking. */
export async function removeCommunityPhoto(itemId, photo) {
  if (!window.confirm(t('photo.removeConfirm'))) return;
  try {
    await backend.removePhoto(photo);
    const rest = communityPhotos(itemId).filter((other) => other.id !== photo.id);
    if (rest.length) photos.set(itemId, rest);
    else photos.delete(itemId);
    hooks.toast(t('photo.removed'));
    hooks.onPhotosChanged(itemId);
  } catch (error) {
    hooks.toast(error.message);
  }
}

/** Whether accounts and community photos are switched on (a backend is configured and reachable). */
export const communityOn = () => on;

/** The id of the signed-in account, or null. */
export const accountId = () => (on && backend.currentUser() ? backend.currentUser().id : null);

/** Sends changed marks to the account; resolves to all of the account's marks (see backend.syncProgress). */
export const pushProgress = (changes) => backend.syncProgress(changes);

/** Redraws the texts of this module that stay on screen (called when the language changes). */
export function refreshCommunity() {
  if (on) renderAccount();
}

export async function initCommunity(options) {
  hooks = { ...hooks, ...options };
  if (!backend.backendConfigured()) return;
  const failed = backend.takeSignInError();
  on = await backend.initBackend(() => {
    renderAccount();
    hooks.onAccount(accountId());
    countWaiting();
  });
  if (!on) return;
  if (failed) hooks.toast(t('account.notSignedIn'));
  $('account-open').hidden = false;
  $('account-open').addEventListener('click', openAccount);
  renderAccount();
  photos = await backend.approvedPhotos();
  if (photos.size) hooks.onPhotosChanged();
  recoverPending();
}

/** Admin: how many photos wait for review, shown on the account button. */
async function countWaiting() {
  let n = 0;
  if (backend.isAdmin()) {
    try {
      n = (await backend.pendingPhotos()).length;
    } catch {
      n = 0;
    }
  }
  if (n !== waiting) {
    waiting = n;
    renderAccount();
  }
}

// ---------- account ----------
function openAccount() {
  renderAccount();
  if (!$('account-dialog').open) $('account-dialog').showModal();
}

function renderAccountButton() {
  const user = backend.currentUser();
  $('account-open').textContent = !user
    ? t('account.signIn')
    : !backend.isAdmin()
      ? t('account.mine')
      : waiting
        ? t('account.adminWaiting', { n: waiting })
        : t('account.admin');
}

function renderAccount() {
  const user = backend.currentUser();
  renderAccountButton();
  const dialog = $('account-dialog');
  const close = el('button', { type: 'button', text: t('close'), onclick: () => dialog.close() });
  if (user) {
    const buttons = el('div', { class: 'buttons' });
    if (backend.isAdmin()) {
      buttons.append(
        el('button', {
          type: 'button',
          class: 'primary',
          text: t('account.review'),
          onclick: () => {
            dialog.close();
            openReview();
          },
        }),
      );
    }
    buttons.append(
      el('button', {
        type: 'button',
        text: t('account.signOut'),
        onclick: async () => {
          try {
            await backend.signOut();
            dialog.close();
            hooks.toast(t('account.signedOut'));
          } catch (error) {
            hooks.toast(error.message);
          }
        },
      }),
      close,
    );
    dialog.replaceChildren(
      el('h2', { text: t('account.yours') }),
      el('p', { text: t(backend.isAdmin() ? 'account.asAdmin' : 'account.as', { email: user.email }) }),
      el('p', { class: 'dim', text: hooks.syncNote() }),
      ...(backend.isAdmin()
        ? [el('p', { class: 'dim', text: t('account.adminNote') })]
        : CONFIG.photoSubmissions
          ? [el('p', { class: 'dim', text: t('account.userNote') })]
          : []),
      buttons,
      // An admin's account is tied to the photos they published: it is removed from the Supabase dashboard.
      ...(backend.isAdmin()
        ? []
        : [el('p', { class: 'small' }, el('button', { type: 'button', class: 'link danger', text: t('account.delete'), onclick: confirmDelete }))]),
    );
    return;
  }

  const message = el('p', { class: 'message', role: 'status' });
  const enter = el('button', {
    type: 'button',
    class: 'primary',
    text: t('account.google'),
    onclick: async () => {
      enter.disabled = true;
      message.textContent = t('account.leaving');
      try {
        await backend.signInWithGoogle(); // the page leaves for Google here
      } catch (error) {
        message.textContent = error.message;
        enter.disabled = false;
      }
    },
  });
  // Google refuses to sign anyone in from the browser built into some apps: say so before they try.
  const inApp = inAppBrowser(navigator.userAgent);
  const warning = inApp
    ? [
        el('p', { class: 'warn', text: inApp === 'app' ? t('account.inAppUnknown') : t('account.inApp', { app: inApp }) }),
        el('p', {}, el('button', { type: 'button', class: 'link', text: t('account.copyAddress'), onclick: copyAddress })),
      ]
    : [];
  dialog.replaceChildren(
    el('h2', { text: t('account.optional') }),
    el('p', { text: t('account.why') }),
    ...warning,
    message,
    el('div', { class: 'buttons' }, enter, close),
    el('p', {
      class: 'dim small',
      text: t('account.privacy'),
    }),
  );
}

/** The second step of deleting an account: says what goes and what stays, and asks again. */
function confirmDelete() {
  const dialog = $('account-dialog');
  const message = el('p', { class: 'message', role: 'status' });
  const go = el('button', { type: 'button', class: 'danger', text: t('account.deleteYes') });
  const back = el('button', { type: 'button', text: t('cancel'), onclick: renderAccount });
  go.addEventListener('click', async () => {
    go.disabled = back.disabled = true;
    message.textContent = t('account.deleting');
    try {
      await backend.deleteAccount();
      dialog.close();
      hooks.toast(t('account.deleted'));
    } catch (error) {
      message.textContent = error.message;
      go.disabled = back.disabled = false;
    }
  });
  dialog.replaceChildren(
    el('h2', { text: t('account.deleteTitle') }),
    el('p', { text: t('account.deleteWhat') }),
    el('p', { class: 'dim', text: t('account.deleteStays') }),
    message,
    el('div', { class: 'buttons' }, go, back),
  );
}

async function copyAddress() {
  const address = location.origin + location.pathname;
  try {
    await navigator.clipboard.writeText(address);
    hooks.toast(t('link.copied'));
  } catch {
    hooks.toast(address); // at least show it, to be copied by hand
  }
}

// ---------- sending a photo ----------
// The buttons sit in an item's popup, but the popup is rebuilt whenever something changes (a mark,
// the language, a sync), so everything that must outlive it lives outside: two file inputs that are
// always in the page, and one dialog for the camera, the preview and the sending.

/** Nodes to add to the popup of an item: the buttons to send a photo, or an invitation to sign in.
 * (An admin's button to take a published photo down sits on the photo itself: see main.js.) */
export function popupExtras(itemId) {
  if (!on) return [];
  // Until sending photos is open to everyone (CONFIG.photoSubmissions), only admins see it.
  if (!CONFIG.photoSubmissions && !backend.isAdmin()) return [];
  if (!backend.currentUser()) {
    return [el('p', { class: 'own dim' }, el('button', { type: 'button', class: 'link', text: t('photo.signInToSend'), onclick: openAccount }))];
  }
  const buttons = el('div', { class: 'buttons photo-buttons' });
  if (TOUCH) {
    // Two buttons, because on Android 13 and later the photo picker has no camera in it.
    buttons.append(
      el('button', { type: 'button', text: t('photo.take'), onclick: () => pick('photo-camera', itemId) }),
      el('button', { type: 'button', text: t('photo.choose'), onclick: () => pick('photo-library', itemId) }),
    );
  } else {
    buttons.append(el('button', { type: 'button', text: t('photo.upload'), onclick: () => pick('photo-library', itemId) }));
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      buttons.append(el('button', { type: 'button', text: t('photo.webcam'), onclick: () => openCamera(itemId) }));
    }
  }
  return [buttons, el('p', { class: 'own dim', text: t('photo.rules') })];
}

// Which item the next photo from a file input is for. A phone may reload the page while its camera
// is open (it runs out of memory), so the item is also noted in sessionStorage: after such a reload
// the page reopens the item and says the photo did not arrive, instead of leaving the person lost.
const PENDING_KEY = 'gta6-photo-pending';
const PENDING_MINUTES = 10;
let target = null;

function notePending(itemId) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ item: itemId, at: Date.now() }));
  } catch {
    // no storage: a reload simply loses the photo without the notice
  }
}

function clearPending() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // nothing to clear
  }
}

/** Opens the phone's camera or the photo picker. Must be called straight from a tap: iOS ignores
 * click() on a file input after any wait, so nothing here may be awaited before it. */
function pick(inputId, itemId) {
  const input = $(inputId);
  input.value = ''; // otherwise choosing the same photo twice fires no change event
  input.click();
  target = itemId;
  notePending(itemId);
}

function bindPhotoInputs() {
  for (const inputId of ['photo-camera', 'photo-library']) {
    const input = $(inputId);
    input.addEventListener('change', () => {
      clearPending();
      const file = input.files[0];
      const itemId = target;
      if (file && itemId) reviewPhoto(itemId, file, () => pick(inputId, itemId));
    });
    input.addEventListener('cancel', clearPending);
  }
  // Coming back from the camera with nothing chosen fires no event at all in older browsers.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') setTimeout(clearPending, 5000);
  });
  // The close event arrives a frame after close(), by which time the dialog may be open again for
  // something else (the camera, right after a photo was sent): only clean up if it really is closed.
  $('photo-dialog').addEventListener('close', () => {
    if (!$('photo-dialog').open) endPhotoDialog();
  });
  window.addEventListener('pagehide', () => stopCamera());
}

/** After a reload: if a photo was on its way, go back to its item and say so. */
function recoverPending() {
  let note;
  try {
    note = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
  } catch {
    note = null;
  }
  clearPending();
  if (!note || typeof note.item !== 'string' || Date.now() - note.at > PENDING_MINUTES * 60000) return;
  hooks.showItem(note.item);
  hooks.toast(t('photo.lost'));
}

let previewUrl = '';
let reviewRun = 0; // which preview is current: a slower, older one must not take over the dialog
let stopCamera = () => {}; // replaced while the camera is on

function endPhotoDialog() {
  reviewRun++;
  stopCamera();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
}

/**
 * Shows the photo as it will be stored and asks before sending it. `source` is a File or a Blob;
 * `again` reopens whatever it came from (camera, picker or webcam) and is called straight from a tap.
 */
async function reviewPhoto(itemId, source, again) {
  const dialog = $('photo-dialog');
  const name = hooks.itemName(itemId);
  const message = el('p', { class: 'message', role: 'status', text: t('photo.preparing') });
  const cancel = el('button', { type: 'button', text: t('cancel'), onclick: () => dialog.close() });
  // Close first: while a modal dialog is open the rest of the page is inert, file inputs included.
  const retry = el('button', {
    type: 'button',
    text: t('photo.retry'),
    onclick: () => {
      dialog.close();
      again();
    },
  });
  endPhotoDialog();
  const run = reviewRun;
  dialog.replaceChildren(
    el('h2', { text: t('photo.dialog') }),
    el('p', { class: 'dim', text: t('photo.for', { name }) }),
    message,
    el('div', { class: 'buttons' }, cancel),
  );
  if (!dialog.open) dialog.showModal();
  let blob;
  try {
    blob = await prepareImage(source);
  } catch (error) {
    if (run !== reviewRun) return;
    message.textContent = error.message;
    cancel.before(retry);
    return;
  }
  if (run !== reviewRun) return; // closed, or another photo was picked, while this one was being prepared
  previewUrl = URL.createObjectURL(blob);
  const send = el('button', { type: 'button', class: 'primary', text: t('photo.sendNow') });
  send.addEventListener('click', async () => {
    send.disabled = retry.disabled = true;
    message.textContent = t('photo.sending');
    try {
      const result = await backend.submitPhoto(itemId, blob);
      dialog.close();
      if (result.status === 'approved') {
        hooks.toast(t('photo.published'));
        addPhoto(itemId, result.photo);
      } else {
        hooks.toast(t('photo.sent'));
      }
    } catch (error) {
      message.textContent = error.message;
      send.disabled = retry.disabled = false;
    }
  });
  message.textContent = '';
  dialog.replaceChildren(
    el('h2', { text: t('photo.dialog') }),
    el('p', { class: 'dim', text: t('photo.for', { name }) }),
    el('img', { class: 'photo-preview', src: previewUrl, alt: t('photo.previewAlt') }),
    el('p', { class: 'dim small', text: t('photo.rules') }),
    message,
    el('div', { class: 'buttons' }, send, retry, cancel),
  );
}

// ---------- the webcam (desktop) ----------
const cameraProblem = (error) => {
  const name = error && error.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return t('cam.denied');
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return t('cam.none');
  if (name === 'NotReadableError' || name === 'AbortError') return t('cam.busy');
  return t('cam.failed');
};

/** A live view of the webcam with a button to take the picture. Called straight from a click. */
function openCamera(itemId) {
  const dialog = $('photo-dialog');
  const video = el('video', { class: 'photo-preview', autoplay: '', playsinline: '' });
  video.muted = true;
  const message = el('p', { class: 'message', role: 'status', text: t('cam.asking') });
  const capture = el('button', { type: 'button', class: 'primary', text: t('cam.capture') });
  const chooser = el('select', { 'aria-label': t('cam.choose'), hidden: '' });
  capture.disabled = true;
  endPhotoDialog();
  dialog.replaceChildren(
    el('h2', { text: t('cam.title') }),
    el('p', { class: 'dim', text: t('photo.for', { name: hooks.itemName(itemId) }) }),
    video,
    chooser,
    message,
    el('div', { class: 'buttons' }, capture, el('button', { type: 'button', text: t('cancel'), onclick: () => dialog.close() })),
  );
  if (!dialog.open) dialog.showModal();

  let stream = null;
  let over = false; // the dialog moved on: a stream that arrives now must be switched off at once
  let watch = 0;
  const release = () => {
    if (stream) for (const track of stream.getTracks()) track.stop();
    stream = null;
    video.srcObject = null;
  };
  stopCamera = () => {
    over = true;
    clearInterval(watch);
    release();
    stopCamera = () => {};
  };
  // The first frames of a camera can be empty or black: only offer the button once there is a picture.
  const ready = () => {
    if (!over && stream && video.videoWidth > 0) capture.disabled = false;
  };
  for (const event of ['loadeddata', 'playing', 'resize']) video.addEventListener(event, ready);
  watch = setInterval(ready, 300); // some browsers fire none of those reliably

  const start = async (deviceId) => {
    capture.disabled = true;
    const hint = setTimeout(() => {
      if (!over && !stream) message.textContent = t('cam.waiting');
    }, 8000);
    let got;
    try {
      // `ideal` asks without insisting, so a modest webcam still works
      got = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
      });
    } catch (error) {
      clearTimeout(hint);
      if (!over) message.textContent = cameraProblem(error);
      return;
    }
    clearTimeout(hint);
    if (over) {
      for (const track of got.getTracks()) track.stop();
      return;
    }
    release();
    stream = got;
    video.srcObject = got;
    message.textContent = '';
    video.play().catch(() => {});
    video.requestVideoFrameCallback?.(ready);
    // camera names are only available once permission has been given
    try {
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'videoinput');
      if (cameras.length > 1 && !chooser.options.length) {
        const current = got.getVideoTracks()[0]?.getSettings().deviceId;
        for (const [k, camera] of cameras.entries())
          chooser.append(el('option', { value: camera.deviceId, text: camera.label || `${t('cam.choose')} ${k + 1}` }));
        if (current) chooser.value = current;
        chooser.hidden = false;
      }
    } catch {
      // no list: the default camera is the only choice
    }
  };
  chooser.addEventListener('change', () => start(chooser.value));
  capture.addEventListener('click', () => {
    if (!stream || !video.videoWidth) return; // no picture to take
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        canvas.width = canvas.height = 0;
        if (blob) reviewPhoto(itemId, blob, () => openCamera(itemId));
        else message.textContent = t('cam.failed');
      },
      'image/jpeg',
      0.92,
    );
  });
  start(); // the permission request is the first thing awaited after the click
}

// ---------- admin review ----------
async function openReview() {
  const dialog = $('review-dialog');
  const status = el('p', { class: 'message', role: 'status', text: t('review.loading') });
  const list = el('div', { class: 'review-list' });
  dialog.replaceChildren(
    el('h2', { text: t('dialog.review') }),
    status,
    list,
    el('div', { class: 'buttons' }, el('button', { type: 'button', text: t('close'), onclick: () => dialog.close() })),
  );
  if (!dialog.open) dialog.showModal();
  let rows;
  try {
    rows = await backend.pendingPhotos();
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  let left = rows.length;
  const count = () => {
    status.textContent = left ? t('review.left', { n: left }) : t('review.none');
    if (waiting !== left) {
      waiting = left;
      renderAccountButton();
    }
  };
  count();
  for (const row of rows) {
    const image = el('img', { alt: t('review.alt', { name: hooks.itemName(row.item_id) }) });
    backend.submissionBlob(row).then(
      (blob) => {
        const url = URL.createObjectURL(blob);
        previews.push(url);
        image.src = url;
      },
      () => image.replaceWith(el('p', { class: 'dim', text: t('review.loadFailed') })),
    );
    const approve = el('button', { type: 'button', class: 'primary', text: t('review.approve') });
    const reject = el('button', { type: 'button', class: 'danger', text: t('review.reject') });
    const card = el(
      'article',
      { class: 'review-card' },
      image,
      el(
        'div',
        { class: 'review-text' },
        el('strong', { text: hooks.itemName(row.item_id) }),
        el('span', { class: 'dim', text: t('review.sentOn', { id: row.item_id, date: new Date(row.created_at).toLocaleDateString(locale()) }) }),
        el(
          'div',
          { class: 'buttons' },
          approve,
          reject,
          el('button', {
            type: 'button',
            text: t('next.show'),
            onclick: () => {
              dialog.close();
              hooks.showItem(row.item_id);
            },
          }),
        ),
      ),
    );
    const settle = async (action, done) => {
      approve.disabled = reject.disabled = true;
      try {
        await action();
        card.remove();
        left -= 1;
        count();
        hooks.toast(done);
      } catch (error) {
        approve.disabled = reject.disabled = false;
        hooks.toast(error.message);
      }
    };
    approve.addEventListener('click', () =>
      settle(async () => {
        addPhoto(row.item_id, await backend.approvePhoto(row));
      }, t('review.approved')),
    );
    reject.addEventListener('click', () => {
      if (window.confirm(t('review.rejectConfirm'))) settle(() => backend.rejectPhoto(row), t('review.rejected'));
    });
    list.append(card);
  }
}

export function bindCommunityDialogs() {
  bindPhotoInputs();
  $('review-dialog').addEventListener('close', () => {
    for (const url of previews.splice(0)) URL.revokeObjectURL(url);
  });
}
