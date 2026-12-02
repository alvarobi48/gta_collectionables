# Ruta de coleccionables · GTA VI

**[alvarobi48.github.io/gta_collectionables](https://alvarobi48.github.io/gta_collectionables/)**

![El mapa de Leonida con los coleccionables y el panel de la ruta](docs/captura.jpg)

Mapa de Leonida con los coleccionables de [Open GTA 6 Map](https://github.com/fbritoferreira/gta6) y una
ruta rápida para recogerlos. Eliges qué buscar, fijas dónde empiezas y la página calcula el recorrido por
carretera; al marcar uno como conseguido, la ruta se recalcula. La ruta es una buena aproximación, no la
óptima demostrada, y cubre lo que hay en ese mapa, que puede no ser todo lo que hay en el juego. El
progreso se guarda en el navegador de cada persona, sin cuenta. La web está en español y en inglés (se
elige en «Opciones»; por defecto, el idioma del navegador).

Para no perder el progreso o llevarlo a otro dispositivo, en «Opciones» hay «Exportar progreso» (un
archivo que luego se importa) y «Copiar enlace con mi progreso» (un enlace que se abre en el otro
dispositivo). No hace falta cuenta y nada se envía a ningún servidor.

Proyecto de fans, sin relación con Rockstar Games ni Take-Two.

## Créditos

- Mapa, coleccionables, carreteras y capturas: [Open GTA 6 Map](https://github.com/fbritoferreira/gta6)
  (fbritoferreira), licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Aquí se usan
  modificados: la red de carreteras está reparada y enlazada para poder calcular rutas.
- [Leaflet](https://leafletjs.com) (BSD-2) y [supabase-js](https://github.com/supabase/supabase-js) (MIT).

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

Permite que cualquiera cree una cuenta y envíe fotos de sitios que no tienen. Las fotos esperan en una cola
privada hasta que un administrador las aprueba; solo entonces se ven en el mapa. Sin configurar esto, la
web funciona igual y no muestra nada de cuentas.

1. Crea un proyecto gratuito en [supabase.com](https://supabase.com) (región de la UE).
2. **SQL Editor → New query**: pega el contenido de `supabase/schema.sql` y pulsa *Run*.
3. Comprueba las reglas: pega `supabase/selftest.sql` y pulsa *Run*. Debe responder una línea que
   empieza por `OK:` (por ejemplo `OK: 30 checks passed. Nothing was changed.`). Si empieza por `FAILED` o
   `COULD NOT RUN`, no sigas.
4. **Authentication → URL Configuration**: pon la dirección de tu web
   (`https://TU_USUARIO.github.io/TU_REPO/`) en *Site URL* y añádela también a *Redirect URLs*.
5. **Authentication → Sign In / Providers → Email**, opción *Confirm email*:
   - activada (por defecto): cada cuenta nueva debe confirmar su email, pero el plan gratuito solo envía
     2 emails por hora;
   - desactivada: las cuentas funcionan al instante, y cualquiera puede registrarse con cualquier email.
6. Copia la **Project URL** y la clave pública (**anon** o **publishable**; nunca la *service_role* ni la
   *secret*) en `public/js/config.js`:
   ```js
   supabase: { url: 'https://xxxx.supabase.co', anonKey: 'eyJ...' },
   ```
   y sube el cambio. Esas dos claves son públicas por diseño: lo que cada uno puede hacer lo deciden las
   reglas de `schema.sql`.
7. Abre la web, pulsa **Entrar → Crear cuenta** y crea la tuya. Después, en el SQL Editor:
   ```sql
   insert into private.admins (user_id) select id from auth.users where email = 'TU_EMAIL';
   ```
   Recarga la web: el botón dirá «Cuenta (admin)» y tendrás «Revisar fotos pendientes».

A tener en cuenta:

- Supabase pausa los proyectos gratuitos tras una semana sin actividad. El mapa sigue funcionando; las
  cuentas y las fotos de la comunidad vuelven al reactivar el proyecto desde su panel.
- Guardas los emails de quien se registre: eres responsable de esos datos.
- Las fotos se reducen y recodifican en el navegador antes de subirse (máx. 1600 px y 1 MB), y otra vez
  al aprobarlas. Cada persona puede tener como mucho 20 pendientes.

### Probar las cuentas sin Supabase

```sh
npm run fake-backend          # imitación en http://localhost:8020 (en memoria)
```

y en la consola del navegador, con la página abierta en `localhost`:

```js
localStorage['gta6-backend'] = '{"url":"http://localhost:8020","anonKey":"test"}'
```

En la imitación, un email que empieza por `admin` es administrador.
