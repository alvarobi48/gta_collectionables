// The page's own texts in every language it speaks. Nothing here touches the DOM at import time, so
// the Node tests can load the dictionaries. Names of collectibles are not translated: they come from
// the data in English. Categories have Spanish names in config.js and their upstream name otherwise.
//
// To add a text: add the same key to every language below (tests/i18n.test.mjs checks they match) and
// use t('key') in a script, or data-i18n="key" on an element in index.html.

export const LANGUAGES = { es: 'Español', en: 'English' };

export const MESSAGES = {
  es: {
    'app.title': 'Ruta de coleccionables · GTA VI',
    'app.name': 'Ruta de coleccionables',
    'app.description':
      'Mapa interactivo de Leonida con coleccionables de GTA VI y una ruta rápida por carretera para recogerlos. Marca los que consigas y la ruta se recalcula. Proyecto de fans.',
    'about.open': 'Acerca de y privacidad',
    'about.title': 'Acerca de',
    'about.what':
      'Un mapa interactivo de Leonida con coleccionables de GTA VI y una ruta por carretera para recogerlos. Eliges qué buscar, fijas dónde empiezas y, al marcar lo que consigues, la ruta se recalcula.',
    'about.limits':
      'La ruta es una buena aproximación, no la mejor posible demostrada, y los tiempos salen de velocidades supuestas (están en Opciones). El mapa muestra lo que contienen los datos de origen, que puede no ser todo lo que hay en el juego.',
    'about.dataDate': 'Datos del {date}.',
    'about.creditsTitle': 'Créditos',
    'about.creditsBefore': 'Mapa, coleccionables, carreteras y capturas: ',
    'about.creditsAfter': ', modificados aquí: la red de carreteras está reparada y enlazada para poder calcular rutas. El mapa se dibuja con ',
    'about.privacyTitle': 'Privacidad',
    'about.privacy':
      'Tu progreso y tus preferencias se guardan solo en este navegador y no se envían a ningún sitio. No hay cookies de seguimiento, publicidad ni analítica.',
    'about.privacyAccounts':
      'Sin cuenta, tu progreso y tus preferencias se guardan solo en este navegador. Si entras con Google, recibimos tu nombre, tu email y tu foto de perfil, y guardamos en tu cuenta los coleccionables que marcas para llevarlos a tus otros dispositivos. No hay cookies de seguimiento, publicidad ni analítica.',
    'about.fan': 'Proyecto de fans sin relación con Rockstar Games ni Take-Two Interactive. Grand Theft Auto es una marca de sus propietarios.',
    'about.policy': 'Política de privacidad completa',
    'about.source': 'Código fuente y avisos de errores',
    'panel.label': 'Coleccionables y ruta',
    'progress.label': 'Coleccionables conseguidos',
    'map.label': 'Mapa de Leonida',
    loading: 'Cargando datos…',
    cancel: 'Cancelar',
    close: 'Cerrar',
    undo: 'Deshacer',

    'sheet.open': 'Abrir el panel',
    'sheet.close': 'Recoger el panel',
    'start.noneTouch': 'Sin punto de inicio: el mapa muestra solo los puntos. Pulsa el botón y toca el mapa.',
    'pick.bannerTouch': 'Toca el mapa o un coleccionable para fijar el inicio',
    'opt.helpTouch':
      'Toca un punto: ficha y botón de conseguido. Mantén pulsado un punto: marcar o desmarcar al instante. Mantén pulsado el mapa: empezar la ruta ahí.',
    'opt.export': 'Exportar progreso',
    'opt.import': 'Importar progreso',
    'opt.share': 'Copiar enlace con mi progreso',
    'progress.title': 'Cargar progreso',
    'progress.fromFile': 'El archivo tiene {n} conseguidos.',
    'progress.fromLink': 'El enlace trae {n} conseguidos.',
    'progress.current': 'En este navegador tienes {n}.',
    'progress.unknown': '{n} ya no existen en el mapa y se ignoran.',
    'progress.replaceNote': 'Sustituir cambia también el punto de inicio y las opciones por los del archivo.',
    'progress.syncedNote': 'Has entrado en tu cuenta: el cambio llegará también a tus otros dispositivos.',
    'progress.merge': 'Juntar los dos',
    'progress.replace': 'Sustituir el mío',
    'progress.load': 'Cargar',
    'progress.done': 'Progreso cargado: {n} conseguidos.',
    'progress.empty': 'Ese enlace no trae ningún coleccionable de este mapa.',
    'progress.badFile': 'Ese archivo no es una copia de progreso de esta web.',
    'progress.badLink': 'El enlace de progreso no es válido.',
    'progress.exported': 'Copia guardada: {name}',
    'share.nothing': 'Todavía no has marcado ninguno.',
    'share.copied': 'Enlace copiado. Ábrelo en el otro dispositivo.',
    'share.manual': 'Copia este enlace',
    'link.copied': 'Enlace copiado.',
    'popup.copyLink': 'Copiar enlace a este coleccionable',
    'sec.cats': '1 · Qué quieres buscar',
    'sec.start': '2 · Desde dónde sales',
    'sec.next': 'Siguiente parada',
    'sec.list': 'Lista',
    'sec.options': 'Opciones',
    'hint.all': 'todas',
    'hint.none': 'ninguna',
    'hint.some': '{n} de {total}',
    'hint.noStart': 'sin fijar',
    'hint.mapPoint': 'punto del mapa',
    'cat.remove': 'Quitar de la ruta',
    'cat.add': 'Añadir a la ruta',

    'start.set': 'Fijar punto de inicio',
    'start.change': 'Cambiar punto de inicio',
    'start.clear': 'Quitar',
    'start.none': 'Sin punto de inicio: el mapa muestra solo los puntos. Pulsa el botón y haz clic en el mapa.',
    'start.atStop': 'Inicio: {name}.',
    'start.atPoint': 'Inicio: punto fijado en el mapa.',
    'start.here': 'Empezar la ruta aquí',
    'start.mapPoint': 'Punto del mapa',
    'pick.banner': 'Haz clic en el mapa o en un coleccionable para fijar el inicio',

    'next.done': '✓ Conseguido',
    'next.show': 'Ver en el mapa',
    'next.away': ' · a ≈ {time} ({km} km)',

    'search.placeholder': 'Buscar por nombre, tipo o zona…  ( / )',
    'search.label': 'Buscar coleccionables',
    'tabs.label': 'Qué mostrar en la lista',
    'tab.pending': 'Pendientes',
    'tab.found': 'Conseguidos',
    'tab.all': 'Todos',
    'list.pending': '{n} pendientes',
    'list.found': '{n} conseguidos',
    'list.all': '{n} coleccionables',
    'list.for': '{count} para «{query}»',
    'list.inRouteOrder': '{count}, en orden de ruta',
    'list.more': 'Mostrar {n} más',
    'item.found': 'Conseguido: {name}',
    'item.pendingAgain': 'Pendiente otra vez: {name}',

    'opt.follow': 'El inicio se mueve al último que marco',
    'opt.hide': 'Ocultar los conseguidos en el mapa',
    'opt.map': 'Mapa: {current} (cambiar a {other})',
    'opt.reset': 'Borrar progreso',
    'opt.resetConfirm': '¿Borrar todo el progreso? Se desmarcarán todos los coleccionables y se quitará el inicio.',
    'opt.resetConfirmSynced':
      '¿Borrar todo el progreso? Has entrado en tu cuenta, así que también se borrará en tus otros dispositivos. Se quitará además el inicio.',
    'opt.language': 'Idioma',
    'opt.help':
      'Clic en un punto: ficha y botón de conseguido. Clic derecho en un punto: marcar o desmarcar al instante. Clic derecho en el mapa: empezar la ruta ahí.',
    'opt.speeds': 'Velocidades medias supuestas para calcular tiempos: {speeds}. Solo la de autopista sale de una medición; el resto son estimaciones.',
    'opt.ownPhotos': 'Tus capturas: {n} en la carpeta public/photos (recarga la página después de añadir alguna).',
    'basemap.day': 'Día',
    'basemap.night': 'Noche',
    'kind.0': 'autopista',
    'kind.1': 'avenida',
    'kind.2': 'calle',
    'kind.3': 'camino',
    'kind.4': 'campo a través',
    'kind.5': 'barco',
    'group.highway': 'autopista',
    'group.roads': 'otras carreteras',
    'group.offroad': 'campo a través',
    'group.water': 'agua',

    'stats.found': '{found} / {total} conseguidos',
    'stats.inRoute': '· {n} en la ruta',
    'stats.wanted': '· {n} por buscar',
    'stats.noStart': 'Elige qué buscar y fija el punto de inicio para calcular la ruta.',
    'stats.nothing': 'No queda nada en la ruta.',
    'stats.solving': 'Calculando la ruta…',
    'stats.downloading': 'Descargando los datos de ruta… {percent} %',
    'stats.route': 'Ruta restante ≈ {time} · {km} km ({parts})',
    'stats.optimising': ' · optimizando…',

    'popup.found': 'Conseguido',
    'popup.noStart': 'Fija el punto de inicio para ver su posición en la ruta',
    'popup.rank': 'Parada {n} de {total} en la ruta',
    'popup.off': 'Su categoría está fuera de la ruta',
    'popup.wait': 'Calculando su posición en la ruta…',
    'popup.shotAlt': 'Captura del lugar: {name}',
    'popup.shotOpen': 'Abrir la captura a tamaño completo',
    'popup.noShot': 'Sin captura todavía · buscar fotos de este sitio ↗',
    'popup.ownHint': 'Tu captura: guárdala en public/photos como ',
    'popup.copyName': 'Copiar nombre',
    'popup.unmark': 'Desmarcar',
    copied: 'Copiado: {text}',
    copyFallback: 'Nombre del archivo: {text}',

    'credit.before': 'Mapa y datos de ',
    'credit.modified': ', modificados aquí para calcular rutas',
    'credit.date': ' · datos del {date}',
    'credit.fan': '. Proyecto de fans sin relación con Rockstar Games ni Take-Two.',
    'credit.map': 'Open GTA 6 Map (fbritoferreira), CC BY 4.0, modificado',

    'fatal.worker': 'No se pudo iniciar el cálculo de rutas.',
    'fatal.stale': 'Los datos del mapa se han actualizado mientras tenías la página abierta.\nRecárgala para seguir (tu progreso se conserva).',
    'fatal.route': 'No se pudo calcular la ruta.',
    'fatal.noData': 'Faltan los datos de la ruta ({error}).\nEjecuta en la carpeta del proyecto:\nnpm run fetch:data\nnpm run build:data',

    'dialog.account': 'Cuenta',
    'dialog.review': 'Fotos pendientes de revisión',
    'account.signIn': 'Entrar',
    'account.google': 'Entrar con Google',
    'account.leaving': 'Abriendo Google…',
    'account.notSignedIn': 'No se completó la entrada con Google. Puedes intentarlo otra vez.',
    'sync.starting': 'Tu progreso se está sincronizando con tu cuenta…',
    'sync.ok': 'Tu progreso está sincronizado con tu cuenta (última vez a las {time}).',
    'sync.failed': 'Ahora mismo no se puede sincronizar el progreso. Lo que marques se guarda aquí y se enviará cuando vuelva la conexión.',
    'sync.changed': 'Progreso actualizado desde tu cuenta: {n} cambios.',
    'sync.joined': 'Lo que tenías marcado en este navegador se ha añadido a tu cuenta.',
    'account.mine': 'Mi cuenta',
    'account.admin': 'Cuenta (admin)',
    'account.review': 'Revisar fotos pendientes',
    'account.signOut': 'Salir de la cuenta',
    'account.signedOut': 'Has salido de tu cuenta.',
    'account.delete': 'Borrar mi cuenta',
    'account.deleteTitle': 'Borrar tu cuenta',
    'account.deleteWhat':
      'Se borrarán para siempre tu cuenta, el progreso guardado en ella y las fotos que hayas enviado y sigan pendientes de revisión. No se puede deshacer.',
    'account.deleteStays': 'Lo que tengas marcado en este navegador se queda aquí. Las fotos tuyas que ya estén publicadas siguen en el mapa, sin autor.',
    'account.deleteYes': 'Sí, borrar mi cuenta',
    'account.deleting': 'Borrando la cuenta…',
    'account.deleted': 'Tu cuenta se ha borrado.',
    'account.yours': 'Tu cuenta',
    'account.as': 'Has entrado como {email}.',
    'account.asAdmin': 'Has entrado como {email} (administrador).',
    'account.adminNote': 'Las fotos que subas se publican al momento. Las de los demás esperan a que las apruebes.',
    'account.userNote': 'Abre un coleccionable en el mapa y pulsa «Enviar una foto de este sitio». Se publicará cuando se apruebe.',
    'account.optional': 'Cuenta (opcional)',
    'account.why': 'El mapa y tu progreso funcionan sin cuenta. La cuenta sirve para tener el mismo progreso en todos tus dispositivos y para enviar fotos.',
    'account.privacy':
      'Al entrar, Google nos da tu nombre, tu email y tu foto de perfil. Guardamos el email para identificar tu cuenta. No vemos tu contraseña ni nada más de tu cuenta de Google.',

    'photo.signInToSend': 'Entra en tu cuenta para enviar una foto de este sitio',
    'photo.send': 'Enviar una foto de este sitio',
    'photo.sendAnother': 'Enviar otra foto de este sitio',
    'photo.sending': 'Enviando…',
    'photo.published': 'Foto publicada.',
    'photo.sentShort': 'Foto enviada ✓',
    'photo.sent': 'Foto enviada. Se verá en el mapa cuando se apruebe.',
    'photo.ownOnly': ' Solo capturas tuyas del juego.',
    'photo.remove': 'Quitar la foto publicada',
    'photo.removeConfirm': '¿Quitar esta foto del mapa? Se borra para todos.',
    'photo.removed': 'Foto quitada.',

    'review.loading': 'Cargando…',
    'review.left': '{n} por revisar. Aprobar publica la foto para todos; rechazar la borra.',
    'review.none': 'No hay fotos pendientes.',
    'review.alt': 'Foto enviada para {name}',
    'review.loadFailed': 'No se pudo cargar la imagen.',
    'review.approve': 'Aprobar',
    'review.reject': 'Rechazar',
    'review.sentOn': '{id} · enviada el {date}',
    'review.approved': 'Foto aprobada y publicada.',
    'review.rejectConfirm': '¿Rechazar esta foto? Se borra definitivamente.',
    'review.rejected': 'Foto rechazada.',

    'err.rateLimit': 'Demasiados intentos. Espera unos minutos y prueba otra vez.',
    'err.provider': 'La entrada con Google no está activada todavía.',
    'err.duplicate': 'Ya tienes una foto pendiente de revisión para este sitio.',
    'err.tooManyPending': 'Tienes demasiadas fotos pendientes de revisión (máximo 20).',
    'err.forbidden': 'No tienes permiso para hacer eso.',
    'err.network': 'El servicio de cuentas no responde ahora mismo. Inténtalo más tarde.',
    'err.generic': 'Algo ha fallado.',
    'err.script': 'No se pudo cargar {src}',
    'err.signInFirst': 'Entra en tu cuenta para enviar fotos.',
    'img.format': 'Formato no admitido: usa una imagen PNG, JPG o WebP.',
    'img.unreadable': 'No se pudo leer la imagen.',
    'img.tooBig': 'La imagen sigue siendo demasiado grande después de reducirla.',
  },

  en: {
    'app.title': 'Collectibles route · GTA VI',
    'app.name': 'Collectibles route',
    'app.description':
      'Interactive map of Leonida with GTA VI collectibles and a quick road route to pick them up. Mark the ones you get and the route is planned again. A fan project.',
    'about.open': 'About and privacy',
    'about.title': 'About',
    'about.what':
      'An interactive map of Leonida with GTA VI collectibles and a road route to pick them up. You choose what to look for, set where you start and, as you mark what you get, the route is planned again.',
    'about.limits':
      'The route is a good approximation, not a proven best, and the times come from assumed speeds (listed in Options). The map shows what the source data contains, which may not be everything in the game.',
    'about.dataDate': 'Data from {date}.',
    'about.creditsTitle': 'Credits',
    'about.creditsBefore': 'Map, collectibles, roads and screenshots: ',
    'about.creditsAfter': ', modified here: the road network is repaired and linked so that routes can be planned. The map is drawn with ',
    'about.privacyTitle': 'Privacy',
    'about.privacy':
      'Your progress and your preferences are stored in this browser only and are not sent anywhere. There are no tracking cookies, ads or analytics.',
    'about.privacyAccounts':
      'Without an account, your progress and your preferences are stored in this browser only. If you sign in with Google, we receive your name, your email and your profile picture, and store the collectibles you mark in your account so they reach your other devices. There are no tracking cookies, ads or analytics.',
    'about.fan': 'A fan project, not affiliated with Rockstar Games or Take-Two Interactive. Grand Theft Auto is a trademark of its owners.',
    'about.policy': 'Full privacy policy',
    'about.source': 'Source code and bug reports',
    'panel.label': 'Collectibles and route',
    'progress.label': 'Collectibles collected',
    'map.label': 'Map of Leonida',
    loading: 'Loading data…',
    cancel: 'Cancel',
    close: 'Close',
    undo: 'Undo',

    'sheet.open': 'Open the panel',
    'sheet.close': 'Lower the panel',
    'start.noneTouch': 'No starting point: the map shows the points only. Press the button, then tap the map.',
    'pick.bannerTouch': 'Tap the map or a collectible to set the start',
    'opt.helpTouch':
      'Tap a point: its card and the collected button. Press and hold a point: mark or unmark it at once. Press and hold the map: start the route there.',
    'opt.export': 'Export progress',
    'opt.import': 'Import progress',
    'opt.share': 'Copy a link with my progress',
    'progress.title': 'Load progress',
    'progress.fromFile': 'The file has {n} collected.',
    'progress.fromLink': 'The link carries {n} collected.',
    'progress.current': 'In this browser you have {n}.',
    'progress.unknown': '{n} no longer exist on the map and are ignored.',
    'progress.replaceNote': 'Replacing also takes the starting point and the options from the file.',
    'progress.syncedNote': 'You are signed in: the change will reach your other devices too.',
    'progress.merge': 'Merge both',
    'progress.replace': 'Replace mine',
    'progress.load': 'Load',
    'progress.done': 'Progress loaded: {n} collected.',
    'progress.empty': 'That link carries no collectible from this map.',
    'progress.badFile': 'That file is not a progress copy from this site.',
    'progress.badLink': 'The progress link is not valid.',
    'progress.exported': 'Copy saved: {name}',
    'share.nothing': 'You have not marked any yet.',
    'share.copied': 'Link copied. Open it on the other device.',
    'share.manual': 'Copy this link',
    'link.copied': 'Link copied.',
    'popup.copyLink': 'Copy a link to this collectible',
    'sec.cats': '1 · What to look for',
    'sec.start': '2 · Where you start',
    'sec.next': 'Next stop',
    'sec.list': 'List',
    'sec.options': 'Options',
    'hint.all': 'all',
    'hint.none': 'none',
    'hint.some': '{n} of {total}',
    'hint.noStart': 'not set',
    'hint.mapPoint': 'point on the map',
    'cat.remove': 'Leave out of the route',
    'cat.add': 'Add to the route',

    'start.set': 'Set starting point',
    'start.change': 'Change starting point',
    'start.clear': 'Remove',
    'start.none': 'No starting point: the map shows the points only. Press the button, then click the map.',
    'start.atStop': 'Start: {name}.',
    'start.atPoint': 'Start: a point set on the map.',
    'start.here': 'Start the route here',
    'start.mapPoint': 'Point on the map',
    'pick.banner': 'Click the map or a collectible to set the start',

    'next.done': '✓ Collected',
    'next.show': 'Show on map',
    'next.away': ' · ≈ {time} away ({km} km)',

    'search.placeholder': 'Search by name, type or area…  ( / )',
    'search.label': 'Search collectibles',
    'tabs.label': 'What the list shows',
    'tab.pending': 'Pending',
    'tab.found': 'Collected',
    'tab.all': 'All',
    'list.pending': '{n} pending',
    'list.found': '{n} collected',
    'list.all': '{n} collectibles',
    'list.for': '{count} for “{query}”',
    'list.inRouteOrder': '{count}, in route order',
    'list.more': 'Show {n} more',
    'item.found': 'Collected: {name}',
    'item.pendingAgain': 'Pending again: {name}',

    'opt.follow': 'The start moves to the last one I mark',
    'opt.hide': 'Hide collected ones on the map',
    'opt.map': 'Map: {current} (switch to {other})',
    'opt.reset': 'Clear progress',
    'opt.resetConfirm': 'Clear all progress? Every collectible will be unmarked and the start removed.',
    'opt.resetConfirmSynced': 'Clear all progress? You are signed in, so it will be cleared on your other devices too. The start will be removed as well.',
    'opt.language': 'Language',
    'opt.help': 'Click a point: its card and the collected button. Right-click a point: mark or unmark it at once. Right-click the map: start the route there.',
    'opt.speeds': 'Assumed average speeds used for the times: {speeds}. Only the highway figure comes from a measurement; the rest are estimates.',
    'opt.ownPhotos': 'Your captures: {n} in the public/photos folder (reload the page after adding one).',
    'basemap.day': 'Day',
    'basemap.night': 'Night',
    'kind.0': 'highway',
    'kind.1': 'avenue',
    'kind.2': 'street',
    'kind.3': 'track',
    'kind.4': 'off-road',
    'kind.5': 'boat',
    'group.highway': 'highway',
    'group.roads': 'other roads',
    'group.offroad': 'off-road',
    'group.water': 'water',

    'stats.found': '{found} / {total} collected',
    'stats.inRoute': '· {n} on the route',
    'stats.wanted': '· {n} to find',
    'stats.noStart': 'Choose what to look for and set the starting point to plan the route.',
    'stats.nothing': 'Nothing left on the route.',
    'stats.solving': 'Planning the route…',
    'stats.downloading': 'Downloading the route data… {percent}%',
    'stats.route': 'Route left ≈ {time} · {km} km ({parts})',
    'stats.optimising': ' · optimising…',

    'popup.found': 'Collected',
    'popup.noStart': 'Set the starting point to see its place on the route',
    'popup.rank': 'Stop {n} of {total} on the route',
    'popup.off': 'Its category is left out of the route',
    'popup.wait': 'Working out its place on the route…',
    'popup.shotAlt': 'Screenshot of the spot: {name}',
    'popup.shotOpen': 'Open the screenshot at full size',
    'popup.noShot': 'No screenshot yet · search the web for photos of this spot ↗',
    'popup.ownHint': 'Your capture: save it in public/photos as ',
    'popup.copyName': 'Copy name',
    'popup.unmark': 'Unmark',
    copied: 'Copied: {text}',
    copyFallback: 'File name: {text}',

    'credit.before': 'Map and data from ',
    'credit.modified': ', modified here to plan routes',
    'credit.date': ' · data from {date}',
    'credit.fan': '. A fan project, not affiliated with Rockstar Games or Take-Two.',
    'credit.map': 'Open GTA 6 Map (fbritoferreira), CC BY 4.0, modified',

    'fatal.worker': 'The route planner could not start.',
    'fatal.stale': 'The map data was updated while you had the page open.\nReload it to continue (your progress is kept).',
    'fatal.route': 'The route could not be planned.',
    'fatal.noData': 'The route data is missing ({error}).\nRun in the project folder:\nnpm run fetch:data\nnpm run build:data',

    'dialog.account': 'Account',
    'dialog.review': 'Photos awaiting review',
    'account.signIn': 'Sign in',
    'account.google': 'Sign in with Google',
    'account.leaving': 'Opening Google…',
    'account.notSignedIn': 'The Google sign-in was not completed. You can try again.',
    'sync.starting': 'Your progress is syncing with your account…',
    'sync.ok': 'Your progress is synced with your account (last at {time}).',
    'sync.failed': 'Progress cannot be synced right now. What you mark is kept here and will be sent when the connection is back.',
    'sync.changed': 'Progress updated from your account: {n} changes.',
    'sync.joined': 'What you had marked in this browser has been added to your account.',
    'account.mine': 'My account',
    'account.admin': 'Account (admin)',
    'account.review': 'Review pending photos',
    'account.signOut': 'Sign out',
    'account.signedOut': 'You have signed out.',
    'account.delete': 'Delete my account',
    'account.deleteTitle': 'Delete your account',
    'account.deleteWhat':
      'Your account, the progress stored in it and any photos you sent that are still awaiting review will be deleted for good. This cannot be undone.',
    'account.deleteStays': 'What you have marked in this browser stays here. Photos of yours that are already published stay on the map, with no author.',
    'account.deleteYes': 'Yes, delete my account',
    'account.deleting': 'Deleting the account…',
    'account.deleted': 'Your account has been deleted.',
    'account.yours': 'Your account',
    'account.as': 'Signed in as {email}.',
    'account.asAdmin': 'Signed in as {email} (administrator).',
    'account.adminNote': 'Photos you upload are published at once. Everyone else’s wait for your approval.',
    'account.userNote': 'Open a collectible on the map and press “Send a photo of this spot”. It is published once approved.',
    'account.optional': 'Account (optional)',
    'account.why': 'The map and your progress work without an account. An account keeps the same progress on all your devices and lets you send photos.',
    'account.privacy':
      'When you sign in, Google gives us your name, your email and your profile picture. We store the email to identify your account. We never see your password or anything else in your Google account.',

    'photo.signInToSend': 'Sign in to send a photo of this spot',
    'photo.send': 'Send a photo of this spot',
    'photo.sendAnother': 'Send another photo of this spot',
    'photo.sending': 'Sending…',
    'photo.published': 'Photo published.',
    'photo.sentShort': 'Photo sent ✓',
    'photo.sent': 'Photo sent. It will appear on the map once approved.',
    'photo.ownOnly': ' Your own in-game captures only.',
    'photo.remove': 'Remove the published photo',
    'photo.removeConfirm': 'Remove this photo from the map? It is deleted for everyone.',
    'photo.removed': 'Photo removed.',

    'review.loading': 'Loading…',
    'review.left': '{n} to review. Approving publishes the photo for everyone; rejecting deletes it.',
    'review.none': 'No photos awaiting review.',
    'review.alt': 'Photo sent for {name}',
    'review.loadFailed': 'The image could not be loaded.',
    'review.approve': 'Approve',
    'review.reject': 'Reject',
    'review.sentOn': '{id} · sent on {date}',
    'review.approved': 'Photo approved and published.',
    'review.rejectConfirm': 'Reject this photo? It is deleted for good.',
    'review.rejected': 'Photo rejected.',

    'err.rateLimit': 'Too many attempts. Wait a few minutes and try again.',
    'err.provider': 'Google sign-in is not switched on yet.',
    'err.duplicate': 'You already have a photo awaiting review for this spot.',
    'err.tooManyPending': 'You have too many photos awaiting review (20 at most).',
    'err.forbidden': 'You are not allowed to do that.',
    'err.network': 'The account service is not responding right now. Try again later.',
    'err.generic': 'Something went wrong.',
    'err.script': 'Could not load {src}',
    'err.signInFirst': 'Sign in to send photos.',
    'img.format': 'Unsupported format: use a PNG, JPG or WebP image.',
    'img.unreadable': 'The image could not be read.',
    'img.tooBig': 'The image is still too large after shrinking it.',
  },
};

let current = 'es';

export const language = () => current;

/** The locale for numbers and dates in the current language. */
export const locale = () => (current === 'es' ? 'es-ES' : current);

/**
 * The text for a key in the current language; {name} placeholders are filled from `values`.
 * A key missing in the current language falls back to Spanish, then to the key itself.
 */
export function t(key, values) {
  const text = MESSAGES[current][key] ?? MESSAGES.es[key] ?? key;
  return values ? text.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole)) : text;
}

/**
 * Which language to start in: the saved choice if it is one we have, otherwise the first of the
 * browser's preferred languages that we have, otherwise English.
 */
export function pickLanguage(saved, preferred = []) {
  if (Object.hasOwn(LANGUAGES, saved ?? '')) return saved;
  for (const tag of preferred) {
    const code = String(tag).toLowerCase().split('-')[0];
    if (Object.hasOwn(LANGUAGES, code)) return code;
  }
  return 'en';
}

export function setLanguage(code) {
  if (Object.hasOwn(LANGUAGES, code ?? '')) current = code;
  return current;
}

/**
 * Fills in the static texts of the page: data-i18n="key" sets an element's text, and
 * data-i18n-attrs="placeholder=key,aria-label=key" sets attributes.
 */
export function translatePage(root = document) {
  root.documentElement?.setAttribute('lang', current);
  for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll('[data-i18n-attrs]')) {
    for (const pair of node.dataset.i18nAttrs.split(',')) {
      const [attribute, key] = pair.split('=');
      node.setAttribute(attribute.trim(), t(key.trim()));
    }
  }
}
