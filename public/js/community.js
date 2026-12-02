// The screens of the optional community features: account, sending a photo, admin review.
// main.js calls initCommunity() once; if no backend is configured nothing here is ever shown.
import * as backend from './backend.js';
import { $, el } from './dom.js';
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
  $('account-open').textContent = user ? (backend.isAdmin() ? 'Cuenta (admin)' : 'Mi cuenta') : 'Entrar';
  const dialog = $('account-dialog');
  const close = el('button', { type: 'button', text: 'Cerrar', onclick: () => dialog.close() });
  if (user) {
    const buttons = el('div', { class: 'buttons' });
    if (backend.isAdmin()) {
      buttons.append(
        el('button', {
          type: 'button',
          class: 'primary',
          text: 'Revisar fotos pendientes',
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
        text: 'Salir de la cuenta',
        onclick: async () => {
          try {
            await backend.signOut();
            dialog.close();
            hooks.toast('Has salido de tu cuenta.');
          } catch (error) {
            hooks.toast(error.message);
          }
        },
      }),
      close,
    );
    dialog.replaceChildren(
      el('h2', { text: 'Tu cuenta' }),
      el('p', { text: `Has entrado como ${user.email}${backend.isAdmin() ? ' (administrador).' : '.'}` }),
      el('p', {
        class: 'dim',
        text: backend.isAdmin()
          ? 'Las fotos que subas se publican al momento. Las de los demás esperan a que las apruebes.'
          : 'Abre un coleccionable en el mapa y pulsa «Enviar una foto de este sitio». Se publicará cuando se apruebe.',
      }),
      buttons,
    );
    return;
  }

  const email = el('input', { type: 'email', name: 'email', autocomplete: 'email', required: '', placeholder: 'tu@email.com' });
  const password = el('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: '', minlength: '6' });
  const message = el('p', { class: 'message', role: 'status' });
  const enter = el('button', { type: 'submit', class: 'primary', text: 'Entrar' });
  const create = el('button', { type: 'button', text: 'Crear cuenta' });
  const form = el(
    'form',
    {},
    el('label', {}, el('span', { text: 'Email' }), email),
    el('label', {}, el('span', { text: 'Contraseña (6 caracteres o más)' }), password),
    message,
    el('div', { class: 'buttons' }, enter, create, close),
  );
  const act = async (creating) => {
    if (!form.reportValidity()) return;
    enter.disabled = create.disabled = true;
    message.textContent = creating ? 'Creando la cuenta…' : 'Entrando…';
    try {
      if (creating) {
        const { confirm } = await backend.signUp(email.value.trim(), password.value);
        if (confirm) {
          message.textContent = 'Cuenta creada. Te hemos enviado un email: abre su enlace para confirmarla y después entra aquí.';
          return;
        }
      } else {
        await backend.signIn(email.value.trim(), password.value);
      }
      dialog.close();
      hooks.toast('Has entrado en tu cuenta.');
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
    el('h2', { text: 'Cuenta (opcional)' }),
    el('p', { text: 'El mapa y tu progreso funcionan sin cuenta. Solo la necesitas para enviar fotos de sitios que aún no tienen.' }),
    form,
    el('p', {
      class: 'dim small',
      text: 'Guardamos tu email para identificar tu cuenta, y nada más. Las fotos que envíes se publican para todos si se aprueban.',
    }),
  );
}

// ---------- sending a photo (inside an item's popup) ----------
/** Nodes to add to the popup of an item: the upload button, or an invitation to sign in. */
export function popupExtras(itemId) {
  if (!on) return [];
  if (!backend.currentUser()) {
    return [el('p', { class: 'own dim' }, el('button', { type: 'button', class: 'link', text: 'Entra en tu cuenta para enviar una foto de este sitio', onclick: openAccount }))];
  }
  const label = photos.has(itemId) ? 'Enviar otra foto de este sitio' : 'Enviar una foto de este sitio';
  const input = el('input', { type: 'file', accept: ACCEPT_ATTRIBUTE, hidden: '' });
  const button = el('button', { type: 'button', text: label, onclick: () => input.click() });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    button.disabled = true;
    button.textContent = 'Enviando…';
    try {
      const result = await backend.submitPhoto(itemId, file);
      if (result.status === 'approved') {
        photos.set(itemId, result.photo);
        hooks.toast('Foto publicada.');
        hooks.onPhotosChanged(itemId);
      } else {
        button.textContent = 'Foto enviada ✓';
        hooks.toast('Foto enviada. Se verá en el mapa cuando se apruebe.');
      }
    } catch (error) {
      button.disabled = false;
      button.textContent = label;
      hooks.toast(error.message);
    }
    input.value = '';
  });
  const nodes = [el('p', { class: 'own dim' }, button, input, el('span', { text: ' Solo capturas tuyas del juego.' }))];
  const photo = photos.get(itemId);
  if (photo && backend.isAdmin()) {
    nodes.push(
      el(
        'p',
        { class: 'own dim' },
        el('button', {
          type: 'button',
          class: 'link danger',
          text: 'Quitar la foto publicada',
          onclick: async () => {
            if (!window.confirm('¿Quitar esta foto del mapa? Se borra para todos.')) return;
            try {
              await backend.removePhoto(photo);
              photos.delete(itemId);
              hooks.toast('Foto quitada.');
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
  const status = el('p', { class: 'message', role: 'status', text: 'Cargando…' });
  const list = el('div', { class: 'review-list' });
  dialog.replaceChildren(
    el('h2', { text: 'Fotos pendientes de revisión' }),
    status,
    list,
    el('div', { class: 'buttons' }, el('button', { type: 'button', text: 'Cerrar', onclick: () => dialog.close() })),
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
    status.textContent = left ? `${left} por revisar. Aprobar publica la foto para todos; rechazar la borra.` : 'No hay fotos pendientes.';
  };
  count();
  for (const row of rows) {
    const image = el('img', { alt: `Foto enviada para ${hooks.itemName(row.item_id)}` });
    backend.submissionBlob(row).then(
      (blob) => {
        const url = URL.createObjectURL(blob);
        previews.push(url);
        image.src = url;
      },
      () => image.replaceWith(el('p', { class: 'dim', text: 'No se pudo cargar la imagen.' })),
    );
    const approve = el('button', { type: 'button', class: 'primary', text: 'Aprobar' });
    const reject = el('button', { type: 'button', class: 'danger', text: 'Rechazar' });
    const card = el(
      'article',
      { class: 'review-card' },
      image,
      el(
        'div',
        { class: 'review-text' },
        el('strong', { text: hooks.itemName(row.item_id) }),
        el('span', { class: 'dim', text: `${row.item_id} · enviada el ${new Date(row.created_at).toLocaleDateString('es-ES')}` }),
        el(
          'div',
          { class: 'buttons' },
          approve,
          reject,
          el('button', {
            type: 'button',
            text: 'Ver en el mapa',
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
      }, 'Foto aprobada y publicada.'),
    );
    reject.addEventListener('click', () => {
      if (window.confirm('¿Rechazar esta foto? Se borra definitivamente.')) settle(() => backend.rejectPhoto(row), 'Foto rechazada.');
    });
    list.append(card);
  }
}

export function bindCommunityDialogs() {
  $('review-dialog').addEventListener('close', () => {
    for (const url of previews.splice(0)) URL.revokeObjectURL(url);
  });
}
