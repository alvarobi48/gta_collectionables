# Encender las cuentas: guía paso a paso

Tiempo: unos 30 minutos. Todo es gratis. Necesitas tu cuenta de Google y tu cuenta de GitHub.

Vas a usar dos servicios:

- **Supabase** guarda las cuentas, el progreso y las fotos.
- **Google Cloud** da permiso a tu web para usar el botón «Entrar con Google».

Los nombres de los menús están comprobados en la documentación de ambos el 3 de diciembre de 2026. Si
alguno ha cambiado, busca el más parecido o dime qué ves.

Durante el proceso verás **dos claves secretas** (el *Client secret* de Google y las *Secret keys* de
Supabase). **No las pegues en el chat ni en ningún archivo del proyecto.** A mí solo me tienes que pasar
los dos datos públicos del paso 4.

---

## Paso 1 · Supabase: crear el proyecto y las reglas

### 1.1 Crear la cuenta y el proyecto

1. Abre <https://supabase.com> y pulsa **Start your project**. Lo más cómodo es **Continue with GitHub**.
2. Te pedirá crear una **organización**: ponle cualquier nombre y deja el plan **Free**.
3. Pulsa **New project** y rellena:
   - **Name:** por ejemplo `ruta-gta6`.
   - **Database Password:** pulsa **Generate a password** y guárdala en tu gestor de contraseñas. La web
     no la usa; es solo por si algún día la necesitas tú.
   - **Region:** una de Europa (por ejemplo *West EU* o *Central EU*).
4. Pulsa **Create new project** y espera uno o dos minutos a que termine de prepararse.

### 1.2 Crear las tablas y las reglas

1. En tu ordenador, copia al portapapeles el archivo de reglas. En la terminal, dentro de la carpeta del
   proyecto:

   ```bash
   pbcopy < supabase/schema.sql
   ```

2. En Supabase, en la barra de la izquierda, abre **SQL Editor** y pulsa **New query** (o el **+**).
3. Pega (Cmd+V) y pulsa **Run** (abajo a la derecha, o Cmd+Enter).
4. Supabase puede avisar de que la consulta contiene operaciones «destructivas», porque el archivo
   sustituye reglas si ya existían. Es lo esperado: confirma con **Run this query**.
5. Debe terminar con **Success. No rows returned**.

### 1.3 Comprobar las reglas (el autotest)

1. Copia el autotest:

   ```bash
   pbcopy < supabase/selftest.sql
   ```

2. En **SQL Editor**, **New query**, pega y pulsa **Run**.
3. En los resultados aparece una fila con una columna `result`. Tiene que empezar por **`OK:`**, por
   ejemplo `OK: 48 checks passed. Nothing was changed.`

**Si empieza por `FAILED` o `COULD NOT RUN`, para aquí y pégame el texto completo.** Es la primera vez
que estas reglas se ejecutan en un Supabase de verdad, así que es posible que haya que ajustar algo. El
autotest no deja nada creado: deshace todo lo que hace.

### 1.4 Apuntar la dirección de retorno

1. En la barra de la izquierda: **Authentication** y, dentro, **Sign In / Providers** (puede llamarse
   solo **Providers**).
2. Busca **Google** en la lista y ábrelo.
3. Copia la dirección que aparece como **Callback URL (for OAuth)**. Tiene esta forma:

   ```text
   https://abcdefghijklmnop.supabase.co/auth/v1/callback
   ```

   Déjala a mano en una nota. No actives nada todavía; deja esta pestaña abierta.

---

## Paso 2 · Google Cloud: el permiso para «Entrar con Google»

1. Abre <https://console.cloud.google.com> con tu cuenta de Google. Si es tu primera vez, acepta las
   condiciones. No hace falta poner tarjeta ni activar ninguna prueba de pago.
2. **Crear el proyecto:** arriba a la izquierda, pulsa el selector de proyecto y luego **New project**.
   Nombre: `ruta-gta6`. Pulsa **Create** y selecciónalo cuando termine.
3. **Abrir Google Auth Platform:** en el buscador de arriba escribe `Google Auth Platform` y entra. Si es
   la primera vez, pulsa **Get started**.
4. **Branding** (los datos de la pantalla de consentimiento):
   - **App name:** `Ruta de coleccionables GTA VI`.
   - **User support email:** tu correo.
   - **Developer contact information:** tu correo.
   - Deja el logotipo vacío: subir uno obliga a pasar una verificación.
5. **Audience:**
   - **User type:** **External**.
   - Verás **Publishing status: Testing**. Pulsa **Publish app** y confirma, para que quede **In
     production**. Así puede entrar cualquier cuenta de Google y no solo las que añadas a mano. Con los
     permisos básicos que usa la web (email y perfil) no hace falta verificación.
6. **Clients → Create client:**
   - **Application type:** **Web application**.
   - **Name:** `Web`.
   - **Authorized JavaScript origins:** pulsa **Add URI** y añade estas dos, una por línea y sin barra
     final:

     ```text
     https://alvarobi48.github.io
     ```

     ```text
     http://localhost:8000
     ```

   - **Authorized redirect URIs:** pulsa **Add URI** y pega la **Callback URL** que copiaste de Supabase
     en el paso 1.4.
   - Pulsa **Create**.
7. Aparece una ventana con el **Client ID** y el **Client secret**. **El secreto solo se puede ver y
   copiar entero esta vez**, así que no cierres la ventana hasta terminar el paso 3.1. Si se te cierra,
   en el cliente hay un botón **Add secret** para generar otro.

Si Google se queja de «authorized domains», ve a **Branding → Authorized domains** y añade
`alvarobi48.github.io` y el dominio de tu proyecto de Supabase (`abcdefghijklmnop.supabase.co`, con tus
letras).

Los cambios en Google pueden tardar entre cinco minutos y unas horas en hacer efecto.

---

## Paso 3 · Supabase: unir las dos cosas

### 3.1 Activar Google

1. Vuelve a la pestaña de Supabase: **Authentication → Sign In / Providers → Google**.
2. Activa **Enable Sign in with Google**.
3. Pega el **Client ID** en **Client IDs** y el **Client secret** en **Client Secret (for OAuth)**.
4. Pulsa **Save**.

### 3.2 Desactivar el acceso con email

En esa misma lista de proveedores, abre **Email**, desactiva **Enable Email provider** y guarda.

Es importante: si se queda activo, cualquiera podría crear cuentas con contraseña usando la clave pública
de la web, saltándose Google. Si no encuentras el interruptor, dímelo y lo buscamos.

### 3.3 Decirle a Supabase cuál es tu web

1. **Authentication → URL Configuration**.
2. **Site URL:**

   ```text
   https://alvarobi48.github.io/gta_collectionables/
   ```

3. **Redirect URLs → Add URL**, y añade estas dos (con la barra final):

   ```text
   https://alvarobi48.github.io/gta_collectionables/
   ```

   ```text
   http://localhost:8000/
   ```

4. Guarda.

---

## Paso 4 · Pasarme los dos datos públicos

1. En Supabase: **Settings** (el engranaje, abajo a la izquierda) **→ API Keys**. También salen en el
   botón **Connect** de arriba.
2. Copia y pégame en el chat estas dos cosas:
   - La **Project URL**: `https://abcdefghijklmnop.supabase.co`
   - La **Publishable key**: empieza por `sb_publishable_`. Si tu proyecto solo muestra las claves
     antiguas, sirve la que se llama **anon**.

Estas dos son públicas por diseño: cualquiera que abra la web puede verlas, y lo que cada persona puede
hacer lo deciden las reglas del paso 1.

**No me pases** las **Secret keys** (`sb_secret_…`), la **service_role** ni el **Client secret** de
Google.

---

## Qué pasa después

Con esos dos datos yo:

1. Pruebo «Entrar con Google» desde tu ordenador (`http://localhost:8000`) contra tu proyecto real, sin
   publicar nada.
2. Cuando funcione, te digo cómo hacerte administrador: es pegar una línea en el **SQL Editor** después de
   haber entrado una vez con tu cuenta.
3. Con tu visto bueno, lo publicamos: a partir de ahí las cuentas quedan encendidas para todo el mundo.

Más adelante te pediré repetir el paso 1.2 y el 1.3 una vez más, porque el progreso sincronizado y el
borrado de cuenta añaden reglas nuevas al mismo archivo. Son dos minutos y se puede ejecutar encima sin
perder nada.

## Cosas que conviene saber

- **Supabase pausa los proyectos gratuitos** tras una semana sin actividad. El mapa sigue funcionando; las
  cuentas vuelven al pulsar **Restore** en el panel de Supabase.
- **En la pantalla de Google** aparecerá la dirección de tu proyecto de Supabase en vez del nombre de la
  web. Cambiarlo exige verificar la marca con Google o tener un dominio propio.
- **Guardarás datos personales** de quien entre: nombre, email y foto de perfil de Google. Eres responsable
  de ellos; se ven en **Authentication → Users**.
