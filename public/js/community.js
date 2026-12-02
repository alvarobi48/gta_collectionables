// The screens of the optional community features: account, sending a photo, admin review.
// main.js calls initCommunity() once; if no backend is configured nothing here is ever shown.
import * as backend from './backend.js';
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
};
const previews = []; // object URLs to release when the review screen closes

/** The approved community photo of an item, or null. */
export const communityPhoto = (itemId) => photos.get(itemId) || null;

/** Whether accounts and community photos are switched on (a backend is configured and reachable). */
export const communityOn = () => on;

/** Redraws the texts of this module that stay on screen (called when the language changes). */
export function refreshCommunity() {
  if (on) renderAccount();
}

export async function initCommunity(options) {
  hooks = { ...hooks, ...options };
  if (!backend.backendConfigured()) return;
  on = await backend.initBackend(renderAccount);
  if (!on) return;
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
      el('p', {
        class: 'dim',
        text: t(backend.isAdmin() ? 'account.adminNote' : 'account.userNote'),
      }),
      buttons,
    );
    return;
  }

  const email = el('input', { type: 'email', name: 'email', autocomplete: 'email', required: '', placeholder: t('account.emailPlaceholder') });
  const password = el('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: '', minlength: '6' });
  const message = el('p', { class: 'message', role: 'status' });
  const enter = el('button', { type: 'submit', class: 'primary', text: t('account.signIn') });
  const create = el('button', { type: 'button', text: t('account.create') });
  const form = el(
    'form',
    {},
    el('label', {}, el('span', { text: t('account.email') }), email),
    el('label', {}, el('span', { text: t('account.password') }), password),
    message,
    el('div', { class: 'buttons' }, enter, create, close),
  );
  const act = async (creating) => {
    if (!form.reportValidity()) return;
    enter.disabled = create.disabled = true;
    message.textContent = t(creating ? 'account.creating' : 'account.entering');
    try {
      if (creating) {
        const { confirm } = await backend.signUp(email.value.trim(), password.value);
        if (confirm) {
          message.textContent = t('account.confirm');
          return;
        }
      } else {
        await backend.signIn(email.value.trim(), password.value);
      }
      dialog.close();
      hooks.toast(t('account.signedIn'));
    } catch (error) {
      message.textContent = error.message;
    } finally {
      enter.disabled = create.disabled = false;
    }
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    act(false);
  });
  create.addEventListener('click', () => act(true));
  dialog.replaceChildren(
    el('h2', { text: t('account.optional') }),
    el('p', { text: t('account.why') }),
    form,
    el('p', {
      class: 'dim small',
      text: t('account.privacy'),
    }),
  );
}

// ---------- sending a photo (inside an item's popup) ----------
/** Nodes to add to the popup of an item: the upload button, or an invitation to sign in. */
export function popupExtras(itemId) {
  if (!on) return [];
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
