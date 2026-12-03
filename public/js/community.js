// The screens of the optional community features: account, sending a photo, admin review.
// main.js calls initCommunity() once; if no backend is configured nothing here is ever shown.
import * as backend from './backend.js';
import { CONFIG } from './config.js';
import { $, el } from './dom.js';
import { locale, t } from './i18n.js';
import { ACCEPT_ATTRIBUTE } from './images.js';

let on = false;
let photos = new Map(); // item id -> { id, path, url } (approved photos)
let hooks = {
  toast: () => {},
  itemName: (id) => id, // display name of a collectible
  showItem: () => {}, // centre the map on a collectible and open its popup
  onPhotosChanged: () => {}, // (itemId?) the approved photos changed
  onAccount: () => {}, // (user id or null) somebody signed in or out
  syncNote: () => '', // one line for the account screen about the state of the progress sync
};
const previews = []; // object URLs to release when the review screen closes

/** The approved community photo of an item, or null. */
export const communityPhoto = (itemId) => photos.get(itemId) || null;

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
  });
  if (!on) return;
  if (failed) hooks.toast(t('account.notSignedIn'));
  $('account-open').hidden = false;
  $('account-open').addEventListener('click', openAccount);
  renderAccount();
  photos = await backend.approvedPhotos();
  if (photos.size) hooks.onPhotosChanged();
}

// ---------- account ----------
function openAccount() {
  renderAccount();
  if (!$('account-dialog').open) $('account-dialog').showModal();
}

function renderAccount() {
  const user = backend.currentUser();
  $('account-open').textContent = t(user ? (backend.isAdmin() ? 'account.admin' : 'account.mine') : 'account.signIn');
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
  dialog.replaceChildren(
    el('h2', { text: t('account.optional') }),
    el('p', { text: t('account.why') }),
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

// ---------- sending a photo (inside an item's popup) ----------
/** Nodes to add to the popup of an item: the upload button, or an invitation to sign in. */
export function popupExtras(itemId) {
  if (!on) return [];
  // Until sending photos is open to everyone (CONFIG.photoSubmissions), only admins see it.
  if (!CONFIG.photoSubmissions && !backend.isAdmin()) return [];
  if (!backend.currentUser()) {
    return [el('p', { class: 'own dim' }, el('button', { type: 'button', class: 'link', text: t('photo.signInToSend'), onclick: openAccount }))];
  }
  const label = t(photos.has(itemId) ? 'photo.sendAnother' : 'photo.send');
  const input = el('input', { type: 'file', accept: ACCEPT_ATTRIBUTE, hidden: '' });
  const button = el('button', { type: 'button', text: label, onclick: () => input.click() });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    button.disabled = true;
    button.textContent = t('photo.sending');
    try {
      const result = await backend.submitPhoto(itemId, file);
      if (result.status === 'approved') {
        photos.set(itemId, result.photo);
        hooks.toast(t('photo.published'));
        hooks.onPhotosChanged(itemId);
      } else {
        button.textContent = t('photo.sentShort');
        hooks.toast(t('photo.sent'));
      }
    } catch (error) {
      button.disabled = false;
      button.textContent = label;
      hooks.toast(error.message);
    }
    input.value = '';
  });
  const nodes = [el('p', { class: 'own dim' }, button, input, el('span', { text: t('photo.ownOnly') }))];
  const photo = photos.get(itemId);
  if (photo && backend.isAdmin()) {
    nodes.push(
      el(
        'p',
        { class: 'own dim' },
        el('button', {
          type: 'button',
          class: 'link danger',
          text: t('photo.remove'),
          onclick: async () => {
            if (!window.confirm(t('photo.removeConfirm'))) return;
            try {
              await backend.removePhoto(photo);
              photos.delete(itemId);
              hooks.toast(t('photo.removed'));
              hooks.onPhotosChanged(itemId);
            } catch (error) {
              hooks.toast(error.message);
            }
          },
        }),
      ),
    );
  }
  return nodes;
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
        photos.set(row.item_id, await backend.approvePhoto(row));
        hooks.onPhotosChanged(row.item_id);
      }, t('review.approved')),
    );
    reject.addEventListener('click', () => {
      if (window.confirm(t('review.rejectConfirm'))) settle(() => backend.rejectPhoto(row), t('review.rejected'));
    });
    list.append(card);
  }
}

export function bindCommunityDialogs() {
  $('review-dialog').addEventListener('close', () => {
    for (const url of previews.splice(0)) URL.revokeObjectURL(url);
  });
}
