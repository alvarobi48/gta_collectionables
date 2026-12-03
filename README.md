# Ruta de coleccionables · GTA VI

**[alvarobi48.github.io/gta_collectionables](https://alvarobi48.github.io/gta_collectionables/)**

![El mapa de Leonida con los coleccionables y el panel de la ruta](docs/captura.jpg)

Mapa de Leonida con los coleccionables de [Open GTA 6 Map](https://github.com/fbritoferreira/gta6) y una
ruta rápida para recogerlos. Eliges qué buscar, fijas dónde empiezas y la página calcula el recorrido por
carretera; al marcar uno como conseguido, la ruta se recalcula. La ruta es una buena aproximación, no la
óptima demostrada, y cubre lo que hay en ese mapa, que puede no ser todo lo que hay en el juego. El
progreso se guarda en el navegador de cada persona, sin cuenta. Además de los coleccionables, el menú tiene
las secciones «Atracos» (bancos, cajeros, cajas fuertes, tiendas, joyerías, casas de empeño), «Bandas» y
«Drogas» (los laboratorios Kitty Litter), con los puntos que Open GTA 6 Map tiene de cada cosa. Empiezan
apagadas: con el ojo de su cabecera se enseñan en el mapa y entran en la ruta. Qué categorías van en cada
sección se decide en `tools/build_graph.py` (`SECTIONS`). La web está en español y en inglés (se
elige al pie del menú; por defecto, el idioma del navegador).

Para no perder el progreso o llevarlo a otro dispositivo, en «Opciones» hay «Exportar progreso» (un
archivo que luego se importa) y «Copiar enlace con mi progreso» (un enlace que se abre en el otro
dispositivo). No hace falta cuenta y nada se envía a ningún servidor.

Proyecto de fans, sin relación con Rockstar Games ni Take-Two.

## Créditos

- Mapa, coleccionables, carreteras, capturas e iconos de cada tipo de coleccionable (los «pins» del mapa):
  [Open GTA 6 Map](https://github.com/fbritoferreira/gta6)
  (fbritoferreira), licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Aquí se usan
  modificados: la red de carreteras está reparada y enlazada para poder calcular rutas.
- [Leaflet](https://leafletjs.com) (BSD-2) y [supabase-js](https://github.com/supabase/supabase-js) (MIT).
- Tipografías [Oswald](https://github.com/googlefonts/OswaldFont) y [Geist](https://github.com/vercel/geist-font)
  (SIL Open Font License 1.1), servidas desde la propia web: están en `public/vendor/fonts/`, cada una con
  su licencia.
- Iconos de [Lucide](https://lucide.dev) (licencia ISC, en `public/icons/LICENSE`): los de las categorías
  vienen con Open GTA 6 Map y los de la interfaz están dibujados en la propia página.

## Usarlo en tu ordenador

Hace falta Python 3 con `numpy`, `scipy` y `pillow` (`pip install -r tools/requirements.txt`), `git` y Node.

```sh
npm run fetch:data   # descarga el mapa y los datos (~290 MB)
npm run build:data   # calcula la red de carreteras y los tiempos (~30 s)
npm start            # http://127.0.0.1:8000
npm install && npm test
npm run lint           # ESLint y formato (Prettier); `npm run format` lo arregla
```

## Licencia

El código de este repositorio tiene licencia [MIT](LICENSE). El mapa, los coleccionables, las carreteras y
las capturas no son de este proyecto: son de Open GTA 6 Map y siguen bajo su licencia CC BY 4.0 (ver
Créditos).

## Publicarlo gratis en GitHub Pages

Nada se queda funcionando en tu ordenador: GitHub descarga los datos, los calcula y publica la página.

1. Crea un repositorio **público** y vacío en GitHub.
2. En el repositorio: **Settings → Pages → Source: GitHub Actions**.
3. Sube esta carpeta:
   ```sh
   git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
   git push -u origin main
   ```
4. En la pestaña **Actions** verás «Publicar». Cuando termine, la web está en
   `https://TU_USUARIO.github.io/TU_REPO/`. Si la primera ejecución falla porque Pages aún no estaba
   activado, repite el paso 2 y pulsa **Re-run all jobs** en esa ejecución.

Se vuelve a publicar sola con cada cambio que subas y una vez por semana para traer datos nuevos. Si algo
falla, no se publica nada y la versión anterior sigue en línea. (GitHub desactiva la ejecución semanal si
el repositorio pasa 60 días sin actividad; se reactiva desde la pestaña Actions.)

## Tus fotos, sin cuentas

Guarda una imagen en `public/photos/` con el identificador del coleccionable como nombre
(`hidden-package-004.png`; ver `public/photos/LEEME.txt`). Puedes subirla desde la web de GitHub
arrastrándola a esa carpeta: la página se republica sola.

## Cuentas y fotos de la comunidad (opcional, Supabase)

Permite entrar con una cuenta de Google. Las cuentas sirven para tener el mismo progreso en varios
dispositivos y para enviar fotos de los sitios, que esperan en una cola privada hasta que un administrador
las aprueba. Sin configurar esto, la web funciona igual y no muestra nada de cuentas.

Se entra **solo con Google** a propósito: el correo que incluye el plan gratuito de Supabase solo llega a
los miembros del equipo del proyecto, así que confirmar una dirección o recuperar una contraseña por correo
no funcionaría para nadie más.

Los nombres de los menús de Supabase y de Google cambian de vez en cuando; si alguno no coincide, busca
el más parecido.

### 1. El proyecto de Supabase

1. Crea un proyecto gratuito en [supabase.com](https://supabase.com) (región de la UE).
2. **SQL Editor → New query**: pega el contenido de `supabase/schema.sql` y pulsa *Run*.
3. Comprueba las reglas: pega `supabase/selftest.sql` y pulsa *Run*. Debe responder una línea que
   empieza por `OK:` (por ejemplo `OK: 48 checks passed. Nothing was changed.`). Si empieza por `FAILED` o
   `COULD NOT RUN`, no sigas.
4. **Authentication → Sign In / Providers → Google**: copia la dirección que aparece como *Callback URL*
   (termina en `/auth/v1/callback`). La necesitas en el paso siguiente.

### 2. El permiso de Google

En [console.cloud.google.com](https://console.cloud.google.com), con tu cuenta de Google:

1. Crea un proyecto (el nombre da igual).
2. **Google Auth Platform → Branding**: pon el nombre de la web y tu correo de contacto.
3. **Audience**: tipo *External*, y publica la aplicación (*Publish app*). Mientras esté «en pruebas» solo
   pueden entrar las cuentas que añadas a mano.
4. **Clients → Create client → Web application**:
   - *Authorized JavaScript origins*: `https://TU_USUARIO.github.io` y, para probar en tu ordenador,
     `http://localhost:8000`.
   - *Authorized redirect URIs*: la *Callback URL* que copiaste de Supabase.
5. Google te da un **Client ID** y un **Client secret**.

### 3. Unir las dos cosas

1. De vuelta en Supabase, **Authentication → Sign In / Providers → Google**: actívalo y pega el Client ID
   y el Client secret. El secreto solo vive ahí: no lo pongas en este repositorio ni se lo pases a nadie.
2. En la misma lista, **desactiva el proveedor Email**. Si se queda activo, cualquiera podría crear cuentas
   con contraseña usando la clave pública de la web.
3. **Authentication → URL Configuration**: pon la dirección de tu web
   (`https://TU_USUARIO.github.io/TU_REPO/`) en *Site URL*, y añade a *Redirect URLs* esa misma dirección y
   `http://localhost:8000/`.

### 4. Encenderlo en la web

1. Copia la **Project URL** y la clave pública (**anon** o **publishable**; nunca la *service_role* ni la
   *secret*). Pruébalo primero en tu ordenador, sin tocar ningún archivo: con `npm start` en marcha, abre
   `http://localhost:8000`, y en la consola del navegador escribe (con tus datos):
   ```js
   localStorage['gta6-backend'] = '{"url":"https://xxxx.supabase.co","anonKey":"eyJ..."}'
   ```
   Recarga y pulsa **Entrar → Entrar con Google**.
2. Cuando funcione, ponlas en `public/js/config.js` y sube el cambio:
   ```js
   supabase: { url: 'https://xxxx.supabase.co', anonKey: 'eyJ...' },
   ```
   Esas dos claves son públicas por diseño: lo que cada uno puede hacer lo deciden las reglas de
   `schema.sql`. A partir de aquí las cuentas están encendidas para todo el que abra la web.
3. Entra una vez con tu cuenta de Google y hazte administrador en el SQL Editor:
   ```sql
   insert into private.admins (user_id) select id from auth.users where email = 'TU_EMAIL';
   ```
   Recarga la web: el botón de la cuenta dirá «Admin» y, al pulsarlo, tendrás «Revisar fotos pendientes».

A tener en cuenta:

- Supabase pausa los proyectos gratuitos tras una semana sin actividad. El mapa sigue funcionando; las
  cuentas y las fotos de la comunidad vuelven al reactivar el proyecto desde su panel.
- Guardas el nombre, el email y la foto de perfil de Google de quien entre: eres responsable de esos datos.
- En la pantalla de Google puede aparecer la dirección del proyecto de Supabase en lugar del nombre de la
  web; cambiarlo exige un dominio propio.
- Las fotos se reducen y recodifican en el navegador antes de subirse (máx. 1600 px y 1 MB), y otra vez
  al aprobarlas. Cada persona puede tener como mucho 20 pendientes.
- Un coleccionable puede tener varias fotos aprobadas: su ficha las enseña de una en una, la más nueva
  primero, y se pasa de una a otra con las flechas. Un administrador puede quitar la que tiene delante con
  el botón de la papelera.
- Enviar fotos está reservado a los administradores hasta que se ponga `photoSubmissions: true` en
  `public/js/config.js`. En el móvil se puede hacer la foto con la cámara o elegirla de la galería; en el
  ordenador, subir un archivo o usar la cámara web. Siempre se enseña la foto antes de enviarla.

### Probar las cuentas sin Supabase

```sh
npm run fake-backend          # imitación en http://localhost:8020 (en memoria)
```

y en la consola del navegador, con la página abierta en `localhost`:

```js
localStorage['gta6-backend'] = '{"url":"http://localhost:8020","anonKey":"test"}'
```

En la imitación, «Entrar con Google» abre una pantalla de mentira con tres personas de prueba; la que
empieza por `admin` es administradora.
