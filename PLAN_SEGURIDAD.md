# Plan de mejoras de seguridad: SSO General

- **Fecha de la evaluación:** 2026-12-25
- **Base auditada:** rama `main`, commit `9fe60f3` (igual a `origin/main`) **más los cambios sin commitear** del árbol de trabajo, incluida la migración `20261130000008_add_app_id_to_sessions.js`.
- **Las referencias `archivo:línea` corresponden a ese árbol de trabajo**, salvo que se indique `HEAD`. A medida que se apliquen tareas las líneas se moverán: buscar por nombre de función.

## Índice

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Modelo de amenaza, alcance y limitaciones](#2-modelo-de-amenaza-alcance-y-limitaciones)
3. [Resultado de la evaluación de dependencias](#3-resultado-de-la-evaluación-de-dependencias)
4. [Reglas comunes para los subagentes](#4-reglas-comunes-para-los-subagentes)
5. [Decisiones que requieren al usuario](#5-decisiones-que-requieren-al-usuario)
6. [Fichas de tareas](#6-fichas-de-tareas)
7. [Plan de ejecución por olas](#7-plan-de-ejecución-por-olas)
8. [Checklist final de verificación global](#8-checklist-final-de-verificación-global)

---

## 1. Resumen ejecutivo

El árbol de trabajo ya corrige varios fallos graves (state OAuth falsificable, comodines en URLs, tokens revocados que seguían siendo válidos). **Esas correcciones no están commiteadas ni publicadas**: `origin/main`, que es lo que despliega `scripts/deploy_update.sh`, conserva los fallos. Publicarlas es la primera tarea.

Sobre el código ya corregido quedan 24 tareas: **2 críticas, 6 altas, 13 medias y 3 bajas**. Lo más urgente:

1. **Correcciones sin publicar** (SEC-01): en `HEAD`, el destino del token se lee de un `state` sin firmar, lo que permite robar cuentas.
2. **Secretos publicados y aceptados** (SEC-02): el código no rechaza los secretos de ejemplo del repositorio. Con el `JWT_SECRET` conocido se puede fabricar un token temporal y entrar como cualquier usuario. El `.env` local usa valores publicados; el de producción no se pudo comprobar.
3. **Tokens de Google en texto plano** (SEC-05): se guardan sin cifrar en la tabla `oauth_sessions`, lo que anula el cifrado de la tabla `users`.
4. **Identidad por email** (SEC-06): la cuenta se busca por email y no por el identificador estable de Google, sin comprobar `email_verified`.
5. **Token temporal reutilizable** (SEC-07): viaja en la URL y sirve cuantas veces se quiera durante 10 minutos.
6. **Token válido en cualquier app** (SEC-08): `/auth/verify` no informa para qué app se emitió, así que una app puede usar el token de sus usuarios en otra.

### Tabla índice

**Severidad**: Crítica, Alta, Media o Baja, según impacto y facilidad de explotación en este proyecto (no es el CVSS del paquete).
**Tamaño** (extensión del cambio, no tiempo): **S** = 1 o 2 archivos y cambio localizado; **M** = 3 a 5 archivos; **L** = varios módulos, migración o cambio de contrato.

| ID | Título | Severidad | Tamaño | Depende de | Ola |
|---|---|---|---|---|---|
| [SEC-01](#sec-01) | Consolidar y publicar las correcciones sin commitear | **Crítica** | S | ninguna | 0 |
| [SEC-02](#sec-02) | Rechazar secretos débiles o publicados y fallar cerrado | **Crítica** | M | 01 | 1 |
| [SEC-03](#sec-03) | Actualizar dependencias y versionar el lockfile | **Alta** | M | 01 | 1 |
| [SEC-05](#sec-05) | No persistir tokens de Google en la sesión web | **Alta** | S | 01 | 1 |
| [SEC-09](#sec-09) | Endurecer el script de despliegue | **Alta** | M | 01, 03 (solo para integrar) | 1 |
| [SEC-10](#sec-10) | Redirección final segura y respuestas sin caché | Media | S | 01 | 1 |
| [SEC-04](#sec-04) | Base de pruebas automatizadas | Media | M | 03 | 2 |
| [SEC-06](#sec-06) | Identificar cuentas por `google_id` y exigir email verificado | **Alta** | M | 04, 05 | 3 |
| [SEC-11](#sec-11) | Errores: sin fugas, sin peticiones colgadas | Media | M | 04, 10 | 3 |
| [SEC-16](#sec-16) | Cifrado autenticado y rotación de claves | Media | M | 02, 04 | 3 |
| [SEC-18](#sec-18) | Gobierno de `allowed_apps` | Media | M | 04 | 3 |
| [SEC-23](#sec-23) | Integración continua con controles de seguridad | Media | S | 03, 04 | 3 |
| [SEC-07](#sec-07) | Token temporal opaco y de un solo uso | **Alta** | L | 06, 11, 18 | 4 |
| [SEC-14](#sec-14) | Integración con Google: tiempos límite, caché y revocación | Media | M | 04, 16 | 4 |
| [SEC-08](#sec-08) | Vincular el bearer token a su aplicación | **Alta** | M | 07, 14 | 5 |
| [SEC-19](#sec-19) | Logs y auditoría sin datos sensibles | Media | M | 07, 11 | 5 |
| [SEC-13](#sec-13) | Ciclo de vida de JWT y sesiones | Media | L | 08 | 6 |
| [SEC-20](#sec-20) | CORS, cookies, interfaz de escucha e información expuesta | Baja | M | 08, 11, 19 | 6 |
| [SEC-12](#sec-12) | Rate limiting efectivo | Media | M | 13, 20 | 7 |
| [SEC-17](#sec-17) | Imágenes de perfil: límites, limpieza y minimización | Media | M | 13, 19 | 7 |
| [SEC-15](#sec-15) | PKCE entre app y SSO, y entre SSO y Google | Media | L | 07, 12, 17 | 8 |
| [SEC-22](#sec-22) | Base de datos: permisos, modo SQL, zona horaria y copias | Media | M | 03, 20 | 8 |
| [SEC-21](#sec-21) | Gestión de sesiones por el usuario | Baja | S | 15 | 9 |
| [SEC-24](#sec-24) | Corregir documentación insegura o desactualizada | Baja | M | todas | 10 |

**Conteo:** 2 críticas, 6 altas, 13 medias, 3 bajas.

---

## 2. Modelo de amenaza, alcance y limitaciones

### Activos

- Cuentas de usuario del SSO y, por extensión, de todas las apps que confían en él.
- Bearer tokens, tokens temporales, tokens de acceso y de refresco de Google.
- Datos personales: email, nombre, foto, IP y user agent.
- Secretos: `JWT_SECRET`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `DB_PASSWORD`, `client_secret` de cada app.
- Acceso SSH de despliegue (por defecto, `root`).

### Actores considerados

| Actor | Capacidad |
|---|---|
| Anónimo en internet | Llama a cualquier endpoint, prepara enlaces para una víctima y conoce el contenido del repositorio |
| App cliente maliciosa o comprometida | Recibe legítimamente tokens y `unique_id` de sus propios usuarios |
| Lector de datos | Accede a logs, historial del navegador, copias de seguridad o a la BD en lectura |
| Atacante en la red | Intercepta el SSH de despliegue o el tráfico HTTP sin TLS |
| Usuario local del servidor | Lee archivos con permisos amplios o la lista de procesos |

### Alcance

Se revisaron los archivos de `src/` y `scripts/`, migraciones, seed, `.env.example`, `package.json`, el lockfile local, el `git diff` completo, la versión en `HEAD` de los archivos afectados, la documentación relevante y el historial git en busca de secretos.

### Cómo se verificó

- **[C-ejecución]**: reproducido con el código real, sin red ni BD (modelos y Google simulados en memoria).
- **[C-código]**: confirmado leyendo el código del proyecto o de la dependencia instalada.
- **[Sospecha]**: depende de la configuración o del entorno; la ficha explica cómo comprobarlo.

### No se pudo verificar

- Configuración de producción: `NODE_ENV`, secretos, Nginx, firewall, PM2 (modo fork o cluster), versión de Node y qué commit está desplegado. No se hizo ninguna petición a producción.
- Versiones reales de los paquetes en el servidor: el lockfile no está versionado, así que pueden diferir de las locales.
- Contenido y configuración de la BD: `sql_mode`, colación, zona horaria, permisos, URLs registradas y valores de `privacy`.
- Comportamiento de las apps clientes: qué campos leen, si decodifican el token temporal o si reintentan `/auth/login`.
- Visibilidad pública o privada del repositorio en GitHub.
- El flujo completo con Google real.

---

## 3. Resultado de la evaluación de dependencias

`npm audit` sobre el lockfile local: **19 paquetes vulnerables (1 crítico, 12 altos, 6 moderados)**. La severidad del aviso no equivale a la exposición real, que se detalla aquí:

| Paquete instalado | Severidad npm | Aviso principal | Exposición en este proyecto |
|---|---|---|---|
| `proxy-addr` ≤ 2.0.7 | Crítica | GHSA-jqcg-44mw-7w3h (CVE-2026-90711) | **No explotable con la configuración actual**: exige una subred IPv4 escrita como IPv6 y `app.js:33` usa `'loopback'`. Actualizar igualmente |
| `body-parser` ≤ 1.20.8 | Alta | GHSA-27r3-jxmh-p828 (CVE-2026-111181) | **Alcanzable sin autenticación**: `app.js:76` usa la configuración por defecto. El manejador `uncaughtException` (`app.js:18`) evitaría la caída. Dos variantes de prueba devolvieron 400 y no lo reprodujeron |
| `mysql2` 3.15.2 y 3.10.2 | Alta | GHSA-f763-mv98-7rv9 (CVE-2026-139877), GHSA-3f6p-5ww8-9rcr, GHSA-rgwj-5xj2-c3m3 | Inyección SQL **solo si** el servidor usa `NO_BACKSLASH_ESCAPES` (comprobar en SEC-22). Las otras exigen un servidor de BD hostil o un intermediario |
| `axios` 1.12.2 | Alta | 34 avisos; el rango vulnerable llega a 1.21.1 | Uso limitado a URLs fijas de Google y a la foto de perfil. La mayoría exige contaminación de prototipos, proxy o `FormData` |
| `express` 4.21.2, `qs`, `path-to-regexp` | Alta / moderada | GHSA-6rw7-vpxm-498p, GHSA-37ch-88jc-xwx2, entre otros | `qs` procesa entrada anónima. El de `path-to-regexp` no aplica: no hay rutas con varios parámetros |
| `jws` < 3.2.3 | Alta | GHSA-869p-cjfg-cm3x (CVE-2025-65945) | **No afectado**: el aviso excluye a los usuarios de `jsonwebtoken` |
| `validator` 13.15.15 | Alta | GHSA-vghf-hv5q-vc2g, GHSA-9965-vmph-33xx | Se importa en `validation.js:2` pero **no se usa** |
| `morgan` 1.10.1 | Moderada | GHSA-4vj7-5mj6-jm8m, GHSA-jxfw-x594-9x9m, GHSA-9f6g-j8ch-79g4 | Aplica: falsificación de líneas de log con el formato `combined` (`app.js:72`) |
| `uuid` 9.0.1 | Moderada | GHSA-w5hq-g745-h8pq | **Sin uso** en el código: eliminar |
| `follow-redirects`, `form-data`, `lodash` | Mod. / alta / alta | GHSA-r4q5-vmmm-2653, GHSA-hmw2-7cc7-3qxx, GHSA-r5fr-rjxr-66jc | Transitivas; sin ruta de explotación identificada |
| `brace-expansion`, `minimatch`, `picomatch`, `semver` | Alta / moderada | Varios de denegación de servicio | Herramientas de desarrollo (`nodemon`) o transitivas; sin entrada externa identificada |

Otros datos:

- **Lockfile no versionado**: `.gitignore:8` excluye `package-lock.json`.
- **Scripts de instalación**: solo `fsevents`, opcional y exclusivo de macOS.
- **Mantenimiento**: `passport-google-oauth20` no publica versiones desde marzo de 2019 y `express-mysql-session` desde julio de 2024. Esta última fija `mysql2` en `3.10.2` exacto, por lo que necesita `overrides`.
- **Node**: `engines` pide `>=22`; en local hay v24.13.0.
- **Sin uso**: `uuid`, `validator` (importado sin usar) y `src/config/passport.js` (archivo vacío).

---

## 4. Reglas comunes para los subagentes

Todo subagente debe leer esta sección además de su ficha.

**Contexto.** Servidor SSO en Node.js (CommonJS, Express 4, Knex, MariaDB). Las apps clientes redirigen al usuario a `GET /auth/google`; tras el login con Google, el SSO redirige a la app con un token temporal; la app lo canjea en `POST /auth/login` por un bearer token (JWT cuyo hash SHA-256 se guarda en `sessions`) y lo valida en `GET /auth/verify`.

| Ruta | Contenido |
|---|---|
| `src/app.js` | Middlewares, rutas globales y arranque (tras SEC-04, el montaje pasa a `src/createApp.js`) |
| `src/routes/auth.js` | Todos los endpoints `/auth/*` |
| `src/services/authService.js` | Lógica de login, verificación, renovación, extensión y logout |
| `src/services/googleService.js` | Llamadas a Google |
| `src/middleware/` | `auth.js` (bearer), `validation.js` (parámetros OAuth), `rateLimiter.js` |
| `src/models/` | `User`, `Session`, `AllowedApp`, `AuditLog` |
| `src/config/` | `config.js`, `knexfile.js`, `passportDynamic.js` |

**Obligaciones**

1. Modificar solo los archivos listados en "Archivos que puede modificar". Si hace falta otro, detenerse e informar.
2. **No matar procesos** (`kill`, `pkill`, `killall`...) sin permiso del usuario. Si se levantó un proceso propio, detener solo ese PID exacto.
3. No ejecutar migraciones, seeds ni scripts contra una BD real. No llamar a producción.
4. No cargar `src/app.js` en pruebas: conecta a la BD y crea la tabla `oauth_sessions`.
5. No mostrar valores de `.env` ni de `oauth_credentials.json`; referirse a ellos por nombre.
6. No desplegar ni hacer push. Hacer commit solo si el encargo lo pide.
7. Mantener el estilo existente: CommonJS, comentarios y mensajes en español, respuestas `{ success, message, error }`.
8. Volver a localizar la evidencia antes de editar. Si ya no existe, informar en lugar de forzar el cambio.
9. Las migraciones se crean con el nombre indicado en la ficha y siempre incluyen `down`.
10. Al terminar, informar: archivos cambiados, resultado literal de las pruebas, criterios no cumplidos y acciones que quedan para el usuario.

**Comandos base**

```bash
# Sintaxis de todo el código
find src scripts -name '*.js' -print0 | xargs -0 -n1 node --check
# Pruebas (disponible desde SEC-04)
npm test
# Archivos tocados
git status --short
```

**Uso de worktrees.** Un worktree nuevo no contiene archivos ignorados ni sin trackear: hay que ejecutar `npm ci` en él, no tendrá `.env` (las pruebas no deben necesitarlo) y este plan solo aparecerá si está commiteado. Si no lo está, pasar al subagente la ruta absoluta del plan.

---

## 5. Decisiones que requieren al usuario

| Nº | Decisión | Recomendación | Bloquea |
|---|---|---|---|
| D1 | ¿Commitear y desplegar ya los cambios pendientes? | Sí, antes que nada | SEC-01 |
| D2 | ¿Rotar los secretos de producción? Cierra todas las sesiones activas | Sí, si `check-secrets` detecta alguno publicado o débil | SEC-02 (operación) |
| D3 | ¿Vaciar `oauth_sessions` tras el cambio? | Sí; no afecta a los bearer tokens | SEC-05 (operación) |
| D4 | Conflicto de identidad: mismo email con otro `google_id` | Rechazar y resolver manualmente | SEC-06 |
| D5 | Vigencia del token temporal (hoy 600 s) | 120 s | SEC-07 |
| D6 | ¿Cuándo exigir `app_id` en `/auth/verify`? | Opcional primero; obligatorio cuando migren los clientes | SEC-08 (fase 2) |
| D7 | Usuario de despliegue y fin del login SSH con contraseña | Usuario dedicado sin privilegios y clave SSH | SEC-09 |
| D8 | ¿Terminar el proceso ante `uncaughtException`? | Sí, con PM2 reiniciando | SEC-11 |
| D9 | Límites por IP y exención de `localhost` | Ver la ficha; exige conocer qué backends llaman | SEC-12 |
| D10 | Duración máxima de la sesión (hoy 30 días) | Mantenerla si se detecta la reutilización; si no, 7 días | SEC-13 |
| D11 | ¿Debe depender la sesión del token de Google? | Opción B de la ficha: dejar de depender y no guardar el token de refresco | SEC-14 |
| D12 | ¿Cuándo hacer obligatorio PKCE por app? | App por app, según migren | SEC-15 |
| D13 | ¿Quitar la imagen base64 de `/login`, `/renew` y `/extend`? | Sí, salvo con `full_info=true` | SEC-17 |
| D14 | `privacy` por defecto para apps nuevas | `id_only` | SEC-18 |
| D15 | ¿Permitir URLs `http://localhost` en producción? | No | SEC-18 |
| D16 | Retención de auditoría y tratamiento de IP | 90 días; IP completa solo durante 30 | SEC-19 |
| D17 | ¿Usar GitHub Actions? | Sí | SEC-23 |

---

## 6. Fichas de tareas

<a id="sec-01"></a>
### SEC-01 · Consolidar y publicar las correcciones sin commitear

**Severidad:** Crítica · **Tamaño:** S · **Depende de:** ninguna · **Ola:** 0

**Evidencia [C-código].** `git status` muestra 18 archivos modificados y una migración sin trackear, mientras `main` coincide con `origin/main`. El script de despliegue instala lo que hay en `origin` (`scripts/deploy_update.sh:248`). En `HEAD` siguen presentes:

- `src/routes/auth.js` (`HEAD`), callback: el destino se lee del `state` recibido, que es solo Base64 sin firma ni comparación con la sesión, y no se revalida contra la lista blanca:
  ```js
  const stateData = JSON.parse(Buffer.from(req.query.state, 'base64').toString());
  redirectUrl = stateData.url_redireccion_app;
  ```
- `src/models/AllowedApp.js` (`HEAD`), `matchesPattern`: convierte `*` en `.*`, de modo que un comodín puede aceptar otros dominios.
- `src/middleware/auth.js` (`HEAD`), `verifyBearerToken`: no consulta la sesión en BD, así que acepta tokens revocados.
- `src/services/authService.js:280,382` (`HEAD`): usa `decodeToken`, sin verificar la firma, en `renew` y `extend`.
- `src/middleware/validation.js` (`HEAD`), `extractRequestInfo`: toma la IP del primer valor de `X-Forwarded-For`, falsificable.

**Ataque.** Un atacante construye una URL de autorización de Google con el `client_id` público y un `state` cuyo destino es su dominio. La víctima inicia sesión y el SSO entrega el token temporal al atacante, que lo canjea por un bearer token.

**Archivos que puede modificar.** Ninguno en su contenido; solo crea commits con los cambios existentes.

**Pasos**

1. Revisar `git diff` y `git status`. Comprobar que no se incluyen `.env`, `oauth_credentials.json` ni imágenes de `user_data/`.
2. Crear la rama `security/base`.
3. Hacer commit de los 18 archivos y la migración 008. Commitear también `PLAN_SEGURIDAD.md`, en un commit aparte, para que esté disponible en los worktrees.
4. Entregar al usuario el procedimiento de publicación:
   - copia de seguridad de la BD;
   - buscar comodines, que dejarán de funcionar: `SELECT id, app_name FROM allowed_apps WHERE allowed_redirect_urls LIKE '%*%';`
   - comprobar que cada app activa tiene `app_id` y credenciales;
   - fusionar, desplegar, migrar y reiniciar;
   - probar un login completo por cada app.

**Decisiones:** D1.

**Compatibilidad**

- Las apps registradas con comodines dejarán de funcionar hasta registrar URLs exactas.
- Las sesiones existentes tendrán `app_id = NULL` y recibirán solo `{ id }` hasta un nuevo login (comportamiento intencional de la migración 008).
- Los tokens ya revocados dejarán de aceptarse.

**Criterios de aceptación**

- [ ] `git status --short` queda limpio.
- [ ] La migración 008 está trackeada: `git ls-files src/database/migrations | grep 000008`.
- [ ] El diff de la rama respecto a `main` contiene solo los cambios previstos.
- [ ] `node --check` pasa en todos los archivos.

**Verificación**

```bash
git diff --stat main..security/base
git ls-files | grep -E '(^|/)\.env$|oauth_credentials\.json$' && echo "ERROR: secretos trackeados" || echo OK
```

**Riesgos y rollback.** Riesgo principal: comodines en producción. Rollback: volver al commit anterior; la columna `app_id` es anulable y el código antiguo la ignora, así que no hace falta revertir la migración.

**Prompt sugerido**

> Lee las secciones 4 y SEC-01 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` y ejecútala. El usuario autoriza crear la rama `security/base` y los commits descritos. No hagas push ni despliegues. Devuelve los hashes de los commits, la comprobación de que no hay secretos y la lista de pasos que debe hacer el usuario.

---

<a id="sec-02"></a>
### SEC-02 · Rechazar secretos débiles o publicados y fallar cerrado

**Severidad:** Crítica (condicionada a que producción use un valor publicado o arranque sin `NODE_ENV=production`) · **Tamaño:** M · **Depende de:** SEC-01 · **Ola:** 1

**Evidencia**

- **[C-código]** `src/config/config.js:83,96,109`: valores por defecto públicos para `SESSION_SECRET`, `JWT_SECRET` y `ENCRYPTION_KEY`.
- **[C-código]** `src/config/config.js:4`: la validación solo se ejecuta si `NODE_ENV === 'production'`, y solo comprueba presencia:
  ```js
  const missing = required.filter(key => !process.env[key]);
  ```
- **[C-código]** `src/config/config.js:65`: sin `NODE_ENV` se asume `development`. Eso acepta cualquier origen CORS con credenciales (`app.js:48`), desactiva el límite general (`app.js:98`), devuelve trazas (`app.js:175`) y emite cookies sin `Secure` (`config.js:87`).
- **[C-código]** `src/app.js:194-203`: un `JWT_SECRET` por defecto o una `ENCRYPTION_KEY` corta solo generan una advertencia. No se detectan los valores de `.env.example`.
- **[C-código]** El `.env` local usa el `JWT_SECRET`, la `ENCRYPTION_KEY` y la `DB_PASSWORD` de `.env.example`, y un `SESSION_SECRET` que aparece en el historial (commit `2372879`).
- **[C-código]** `.env` y `oauth_credentials.json` tienen permisos `644` en local.
- **[C-código]** El entorno del proceso prevalece sobre `.env` (comportamiento de `dotenv`). En esta máquina el shell exporta `SESSION_SECRET` y `ENCRYPTION_KEY` con longitudes distintas a las del archivo; la segunda mide 47 caracteres y no sirve como clave de 32 bytes. PM2 también hereda el entorno del shell que lo lanza.
- **[Sospecha]** `INSTALL.md:175` arranca PM2 sin fijar `NODE_ENV`, y `.env.example:7` trae `development`: producción podría estar en modo desarrollo.

**Ataque [C-ejecución].** Con el secreto conocido se firma `{ userId, uniqueId, appId, type: 'temporal' }` y se envía a `POST /auth/login`. El servidor respondió 200 con un bearer token para el usuario elegido: suplantación completa sin contraseña ni interacción.

**Archivos que puede modificar:** `src/config/config.js`, `.env.example`, `scripts/check-secrets.js` (nuevo), `test/config.test.js` (nuevo).

**Pasos**

1. En `config.js`, tratar `NODE_ENV` ausente como `production`. Aceptar solo `development`, `test` y `production`; con otro valor, salir con error.
2. Eliminar los valores por defecto de los tres secretos y de `DB_USER`/`DB_PASSWORD`.
3. Añadir `validateSecrets(env)`, función pura y exportada que devuelve una lista de problemas **sin incluir valores**:
   - `JWT_SECRET` y `SESSION_SECRET`: al menos 32 caracteres y distintos entre sí;
   - `ENCRYPTION_KEY`: `/^[0-9a-f]{64}$/i`;
   - ninguno igual a un valor publicado. Comparar por SHA-256 con una lista de hashes de los valores que aparecen en `.env.example` y `config.js`, en `HEAD` y en el historial.
4. Aplicarla en todos los entornos salvo `test`. Si hay problemas: imprimir nombre y motivo, y terminar con código 1.
5. Avisar, solo con el nombre, cuando una variable sensible del entorno sea distinta de la del archivo `.env`.
6. Avisar si `.env` u `oauth_credentials.json` son legibles por grupo u otros (`mode & 0o077`).
7. Crear `scripts/check-secrets.js`, que reutiliza la función e imprime por variable `OK`, `PUBLICADO`, `DÉBIL` o `AUSENTE`, nunca el valor. No debe cargar la BD.
8. En `.env.example`, dejar vacíos los secretos y remitir a `node scripts/generate-keys.js`.
9. Conservar la forma del objeto exportado y `getOAuthCredentials`.

**Operación a cargo del usuario**

1. Ejecutar `node scripts/check-secrets.js` en el servidor y `chmod 600 .env oauth_credentials.json`.
2. Confirmar `NODE_ENV=production` en el proceso PM2.
3. Si hay que rotar (D2):
   - `JWT_SECRET`: invalida todos los bearer tokens; todos los usuarios vuelven a iniciar sesión.
   - `SESSION_SECRET`: solo interrumpe los logins en curso y la cookie del SSO.
   - `ENCRYPTION_KEY`: **no cambiarla sola**. `User.findByEmail` descifra los tokens guardados (`src/models/User.js:13-18`) y un fallo de descifrado impediría el login de los usuarios existentes. Antes hay que hacer una copia y poner a `NULL` `google_access_token` y `google_refresh_token`, o esperar a SEC-16, que permite rotar con clave anterior.

**Decisiones:** D2 (rotación en producción).

**Compatibilidad.** Sin cambios de API. El servicio **no arrancará** con secretos inválidos: ejecutar `check-secrets` antes de desplegar.

**Criterios de aceptación**

- [ ] Sin `NODE_ENV` y sin secretos, cargar la configuración termina con código distinto de 0.
- [ ] Los valores publicados se rechazan también en `development`.
- [ ] Con secretos generados, la configuración carga correctamente.
- [ ] Ninguna salida contiene el valor de un secreto.

**Verificación**

```bash
cd "$(mktemp -d)"   # sin .env
R=/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general
env -i PATH="$PATH" node -e "require('$R/src/config/config')"; echo "esperado != 0: $?"
env -i PATH="$PATH" NODE_ENV=development DB_USER=u DB_PASSWORD=p DB_NAME=d DB_HOST=h \
  GOOGLE_CLIENT_ID=x GOOGLE_CLIENT_SECRET=x \
  JWT_SECRET=$(openssl rand -hex 32) SESSION_SECRET=$(openssl rand -hex 32) ENCRYPTION_KEY=$(openssl rand -hex 32) \
  node -e "require('$R/src/config/config')"; echo "esperado 0: $?"
```

**Riesgos y rollback.** Riesgo: caída al desplegar con un `.env` incompleto; se evita con `check-secrets`. Rollback: revertir el commit. Una rotación no se revierte reutilizando un valor publicado.

**Prompt sugerido**

> Lee las secciones 4 y SEC-02 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. No leas ni muestres valores de `.env`. No rotes secretos ni cambies permisos: solo código, script y pruebas. Devuelve los resultados de la verificación y las acciones pendientes del usuario.

---

<a id="sec-03"></a>
### SEC-03 · Actualizar dependencias y versionar el lockfile

**Severidad:** Alta · **Tamaño:** M · **Depende de:** SEC-01 · **Ola:** 1

**Evidencia [C-código]**

- `npm audit`: 19 paquetes vulnerables (sección 3).
- `.gitignore:8` excluye `package-lock.json`, y el despliegue ejecuta `npm install` (`scripts/deploy_update.sh:251`): las versiones de producción no son reproducibles ni auditables.
- `npm ls mysql2` muestra dos copias: 3.15.2 y 3.10.2, esta última fijada por `express-mysql-session@3.0.3`.
- `uuid` no se importa en ningún archivo.

**Impacto.** Denegación de servicio por cuerpos comprimidos, falsificación de logs, posible inyección SQL con `NO_BACKSLASH_ESCAPES`, y exposición a versiones no revisadas.

**Archivos que puede modificar:** `package.json`, `package-lock.json`, `.gitignore`.

**Pasos**

1. Quitar `package-lock.json` y `yarn.lock` de `.gitignore`. No tocar las demás exclusiones.
2. Actualizar a versiones sin avisos. Referencia del registro al 2026-12-25:

   | Paquete | Versión mínima |
   |---|---|
   | `axios` | `^1.23.0` |
   | `express` | `^4.22.3` (no pasar a la 5) |
   | `mysql2` | `^3.27.0` |
   | `morgan` | `^1.12.1` |
   | `jsonwebtoken` | `^9.0.3` |
   | `express-session` | `^1.19.0` |
   | `knex` | `^3.3.0` |
   | `cors` | `^2.8.6` |
   | `validator` | `^13.15.35` (se retira cuando SEC-11 quite el import) |
   | `nodemon` | `^3.1.14` |

3. Eliminar `uuid`.
4. Unificar `mysql2`:
   ```json
   "overrides": { "express-mysql-session": { "mysql2": "$mysql2" } }
   ```
   No aplicar la solución que sugiere npm (bajar `express-mysql-session` a 2.1.8).
5. Regenerar el lockfile con `npm install --ignore-scripts` y comprobar una instalación limpia con `npm ci --ignore-scripts`.
6. No subir en esta tarea `helmet`, `express-rate-limit`, `dotenv` ni `express` de versión mayor. Informar de las alternativas a `passport-google-oauth20` sin cambiarlo.

**Decisiones:** ninguna. **Compatibilidad:** sin cambios de API previstos.

**Criterios de aceptación**

- [ ] `npm audit --omit=dev` no informa vulnerabilidades altas ni críticas; cualquier resto queda justificado.
- [ ] `npm ls mysql2` muestra una sola versión.
- [ ] `git check-ignore package-lock.json` no devuelve nada.
- [ ] `npm ci --ignore-scripts` termina correctamente.

**Verificación**

```bash
npm ci --ignore-scripts && npm audit --omit=dev; npm ls mysql2 express-mysql-session
node -e "
const s=require('express-session');const M=require('express-mysql-session')(s);
require('knex')({client:'mysql2'});require('axios');require('helmet');require('morgan');
console.log('carga OK',typeof M)"
```

La integración real de `express-mysql-session` con el `mysql2` forzado debe probarse contra una BD de desarrollo autorizada por el usuario: arranque, login y lectura de `oauth_sessions`.

**Riesgos y rollback.** Riesgo: incompatibilidad del almacén de sesiones con el `mysql2` nuevo. Rollback: restaurar `package.json` y `package-lock.json`, y ejecutar `npm ci`.

**Prompt sugerido**

> Lee las secciones 3, 4 y SEC-03 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. Estás autorizado a instalar paquetes de npm dentro del proyecto con `--ignore-scripts`. No uses `npm audit fix --force`. No te conectes a ninguna BD. Devuelve el `npm audit` antes y después, y la prueba manual pendiente.

---

<a id="sec-04"></a>
### SEC-04 · Base de pruebas automatizadas

**Severidad:** Media (habilita verificar el resto) · **Tamaño:** M · **Depende de:** SEC-03 · **Ola:** 2

**Evidencia [C-código]**

- `package.json`: `"test": "echo \"Error: no test specified\" && exit 1"`. No hay pruebas ni CI.
- `src/app.js:80,181`: requerir la app crea el almacén MySQL y abre el puerto; `src/config/database.js:11` conecta al cargarse. No se puede probar sin BD.

**Impacto.** Las regresiones de seguridad no se detectan.

**Archivos que puede modificar:** `src/app.js`, `src/createApp.js` (nuevo), `package.json`, `package-lock.json`, `test/**`.

**Pasos**

1. Crear `src/createApp.js` con `createApp({ sessionStore })`, que monta middlewares, rutas y manejo de errores **en el mismo orden actual**, sin escuchar ni crear el almacén.
2. Dejar en `src/app.js` los manejadores globales, la creación de `MySQLStore`, `createApp`, `listen` y los mensajes de arranque. Debe seguir siendo el punto de entrada (`node src/app.js`), porque PM2 lo usa.
3. Crear `test/helpers/app.js`: sustituye en `require.cache`, antes de cargar la app, `src/config/database.js`, los modelos y `googleService.js` por dobles en memoria, y usa `MemoryStore`. Definir en el propio helper `NODE_ENV=test` y secretos aleatorios.
4. Usar `node:test`, `node:assert` y `fetch` sobre un puerto efímero en `127.0.0.1`, sin dependencias nuevas.
5. Pruebas de caracterización mínimas:
   - `/auth/google`: sin `unique_id` → 400; URL no permitida → 403; válida → 302 a Google con `state`;
   - callback: `state` ausente, incorrecto o reutilizado → `INVALID_STATE`;
   - login con token inválido → 401; con token válido → 200;
   - verify: sesión revocada, `unique_id` distinto y sesión de Google inactiva → 401; correcto → 200;
   - renew y extend: firma alterada y sesión vencida → 401; `expires_at` lejano se recorta;
   - logout revoca la sesión;
   - privacidad: `id_only` y app inexistente devuelven solo `id`;
   - `renderErrorPage` escapa HTML.
6. Script: `"test": "node --test test/"`. Comprobar que funciona en Node 22 y 24; si la forma con directorio falla en alguna versión, usar un patrón de archivos.

**Decisiones:** ninguna. **Compatibilidad:** sin cambios de API.

**Criterios de aceptación**

- [ ] `npm test` pasa sin `.env`, sin BD y sin acceso a internet.
- [ ] El orden de middlewares es idéntico al anterior.
- [ ] `node --check src/app.js` pasa y el arranque no cambia.
- [ ] Al menos una prueba falla si se elimina la comprobación del `state` (comprobarlo y revertir).

**Verificación**

```bash
env -i PATH="$PATH" HOME="$HOME" npm test
git diff src/app.js src/createApp.js
```

**Riesgos y rollback.** Riesgo: alterar el orden de middlewares. Rollback: revertir el commit; no hay datos afectados.

**Prompt sugerido**

> Lee las secciones 4 y SEC-04 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. Es una refactorización sin cambios de comportamiento más pruebas. Nunca cargues `src/app.js` en las pruebas. Devuelve la salida de `npm test`.

---

<a id="sec-05"></a>
### SEC-05 · No persistir tokens de Google en la sesión web

**Severidad:** Alta · **Tamaño:** S · **Depende de:** SEC-01 · **Ola:** 1

**Evidencia [C-código]**

- `src/config/passportDynamic.js:29-41`: el usuario de Passport incluye `accessToken`, `refreshToken` y `profile`.
- `src/config/passportDynamic.js:76-78`: se guarda completo:
  ```js
  passport.serializeUser((user, done) => {
    done(null, user);
  });
  ```
- `src/app.js:80-91`: esa sesión se guarda como JSON en la tabla `oauth_sessions` durante 24 horas.
- `src/models/User.js:71-72` cifra esos mismos tokens en `users`: la copia en claro anula la protección.

**Ataque.** Quien lea la BD o una copia obtiene tokens de refresco de Google y datos de perfil sin necesitar `ENCRYPTION_KEY`.

**Archivos que puede modificar:** `src/config/passportDynamic.js`, `test/passportSerialize.test.js` (nuevo).

**Pasos**

1. Serializar solo lo que usa `/auth/status` (`src/routes/auth.js:631-641`): `{ id, email, provider, appId }`.
2. En `deserializeUser`, reconstruir el objeto con esos mismos campos, de modo que las sesiones antiguas no expongan los tokens en `req.user`.
3. No cambiar `/auth/google/callback`: dentro de la misma petición, `req.user` sigue siendo el objeto completo, porque Passport lo asigna antes de serializar (`node_modules/passport/lib/http/request.js:34`). Verificarlo con una prueba.
4. Exportar las dos funciones para poder probarlas.

**Operación a cargo del usuario (D3).** Después de desplegar, `DELETE FROM oauth_sessions;`. Solo obliga a repetir logins a medio completar. Valorar la eliminación de copias antiguas que contengan esa tabla.

**Decisiones:** D3 (vaciar `oauth_sessions`).

**Compatibilidad.** Sin cambios para las apps clientes.

**Criterios de aceptación**

- [ ] El objeto serializado contiene exactamente `id`, `email`, `provider` y `appId`.
- [ ] Deserializar una sesión antigua descarta los tokens.
- [ ] `/auth/status` responde igual que antes.

**Verificación**

```bash
grep -n "serializeUser" -A8 src/config/passportDynamic.js
node --test test/passportSerialize.test.js
```

**Riesgos y rollback.** Riesgo bajo. Rollback: revertir el commit; volvería a guardar tokens en claro.

**Prompt sugerido**

> Lee las secciones 4 y SEC-05 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. No ejecutes SQL. Demuestra con una prueba que ningún token de Google llega a la sesión serializada. Devuelve la prueba y la acción pendiente del usuario.

---

<a id="sec-06"></a>
### SEC-06 · Identificar cuentas por `google_id` y exigir email verificado

**Severidad:** Alta · **Tamaño:** M · **Depende de:** SEC-04, SEC-05 · **Ola:** 3

**Evidencia [C-código]**

- `src/services/authService.js:25-26`: la cuenta se busca por email:
  ```js
  const email = profile.emails[0].value;
  let user = await User.findByEmail(email);
  ```
- `src/services/authService.js:65-71`: si existe, se actualiza sin comparar `google_id`.
- `src/models/User.js:85-94`: `update` no toca `google_id` ni `email`, así que la discrepancia queda oculta.
- La librería entrega `emails[0].verified` (`node_modules/passport-google-oauth20/lib/profile/openid.js`) y el código no lo consulta.
- `User.findByGoogleId` existe (`src/models/User.js:44`) pero no se usa.
- **[Sospecha]** `INSTALL.md:84` crea la BD con `utf8mb4_unicode_ci`, que no distingue acentos: dos emails que difieran en un acento podrían coincidir en la búsqueda.

**Ataque.** Si un email cambia de dueño (dominio vencido o dirección reasignada en una organización), el nuevo titular entra en la cuenta SSO del anterior y en todas sus apps. A la inversa, si un usuario cambia su email en Google, el `INSERT` choca con el `google_id` único y pierde el acceso.

**Archivos que puede modificar:** `src/services/authService.js` (solo `handleGoogleCallback`), `src/models/User.js`, `src/config/passportDynamic.js`, `src/utils/errorPage.js`, `test/identity.test.js` (nuevo).

**Pasos**

1. En `passportDynamic.js`, tolerar perfiles sin foto, nombre o email (`profile.photos?.[0]?.value`): hoy un perfil sin foto provoca una excepción (`passportDynamic.js:36`).
2. En `handleGoogleCallback`:
   1. exigir `profile.id` y email; exigir `verified === true` o `'true'`; si no, lanzar `EMAIL_NOT_VERIFIED`;
   2. buscar por `google_id`;
   3. si existe y el email cambió, comprobar que no pertenece a otra fila. Si está libre, actualizarlo; si no, lanzar `ACCOUNT_CONFLICT`;
   4. si no existe por `google_id` pero sí por email, lanzar `ACCOUNT_CONFLICT` (D4). No enlazar automáticamente;
   5. si no existe, crear.
3. Rechazar en el callback a los usuarios con `is_active` falso, antes de actualizar sus tokens.
4. Permitir que `User.update` reciba `email`.
5. Hacer estas comprobaciones **antes** de descargar la imagen de perfil.
6. Añadir los códigos a `FAILURE_MESSAGES`, con un texto que no revele datos de la otra cuenta. El callback usa hoy siempre `AUTH_ERROR`; SEC-11 se encargará de transmitir el código permitido.

**Decisiones:** D4. **Compatibilidad:** `users.id` no cambia. Los usuarios con conflicto verán un error hasta que se resuelva manualmente.

**Criterios de aceptación**

- [ ] Mismo `google_id` y email nuevo libre → mismo `users.id` con el email actualizado.
- [ ] Mismo email y distinto `google_id` → `ACCOUNT_CONFLICT` sin escrituras en `users`.
- [ ] Email no verificado → rechazo sin escrituras.
- [ ] Perfil sin foto → login correcto.
- [ ] Usuario inactivo → rechazo.

**Verificación:** `node --test test/identity.test.js && npm test`

**Riesgos y rollback.** Riesgo: usuarios legítimos con un `google_id` antiguo quedan bloqueados; revisar los registros `AUTH_ERROR` en la auditoría tras desplegar. Rollback: revertir el commit; no hay migración.

**Prompt sugerido**

> Lee las secciones 4 y SEC-06 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha con la decisión D4 = rechazar conflictos. Limítate a `handleGoogleCallback` dentro de `authService.js`. Escribe primero las pruebas de los cinco criterios. Devuelve sus resultados.

---

<a id="sec-07"></a>
### SEC-07 · Token temporal opaco y de un solo uso

**Severidad:** Alta · **Tamaño:** L · **Depende de:** SEC-06, SEC-11, SEC-18 · **Ola:** 4

**Evidencia**

- **[C-código]** `src/services/authService.js:75-81`: el token temporal es un JWT sin registro en BD, válido 600 s (`src/config/config.js:101`).
- **[C-código]** `src/services/authService.js:96-129`: el canje no lo invalida.
- **[C-ejecución]** El mismo token canjeado dos veces, con un segundo de diferencia, devolvió 200 en ambos casos y creó dos sesiones.
- **[C-código]** `src/routes/auth.js:692`: el token viaja en la URL. Si la URL registrada no tiene `#`, queda en la query y llega a los logs del servidor de la app y al historial.

**Ataque.** Quien lea la URL en un log, historial o herramienta de analítica dentro de los 10 minutos obtiene su propio bearer token, aunque la víctima ya haya iniciado sesión. Además, ser un JWT permite falsificarlo si se conoce `JWT_SECRET` (SEC-02).

**Archivos que puede modificar:** `src/services/authService.js` (`handleGoogleCallback`, `loginWithTemporalToken`), `src/routes/auth.js` (`/login`), `src/models/AuthCode.js` (nuevo), `src/database/migrations/20261226000010_create_auth_codes_table.js` (nuevo), `scripts/cleanup.js`, `src/utils/tokenGenerator.js`, `test/**`.

**Pasos**

1. Migración `auth_codes`: `id`; `code_hash` CHAR(64) único; `user_id` con clave foránea a `users` y borrado en cascada; `app_id` VARCHAR(255) no nulo; `unique_id` VARCHAR(255) no nulo; `redirect_url` TEXT; `expires_at` DATETIME indexado; `used_at` DATETIME nulo; `created_at`.
2. Generar el código con `crypto.randomBytes(32).toString('base64url')` y guardar solo su SHA-256.
3. `AuthCode.consume(code)` debe ser atómico:
   ```sql
   UPDATE auth_codes SET used_at = :ahora
   WHERE code_hash = :hash AND used_at IS NULL AND expires_at > :ahora
   ```
   Continuar solo si se afectó una fila. Calcular `:ahora` en Node, igual que `expires_at`, para no depender de la zona horaria de la BD.
4. `loginWithTemporalToken`: validar que sea una cadena de longitud acotada, consumir, cargar el usuario activo, comprobar que la app siga activa y crear la sesión.
5. Conservar el nombre del campo `token` en la URL y en `POST /auth/login`, y los códigos `INVALID_TOKEN` y `TOKEN_EXPIRED`. Un código ya usado responde `INVALID_TOKEN` y registra `CODE_REUSED` en la auditoría, sin el código.
6. Eliminar `generateTemporalToken` y rechazar los JWT temporales antiguos.
7. Borrar los códigos vencidos en `scripts/cleanup.js`.
8. Aplicar la vigencia de D5 mediante `TEMPORAL_TOKEN_EXPIRY`.

**Decisiones:** D5 (vigencia del token temporal).

**Compatibilidad**

- El token deja de ser un JWT: rompe a los clientes que lo decodifiquen. Confirmarlo antes.
- Un segundo canje falla. Afecta a clientes que reintenten y a React en `StrictMode`, que ejecuta los efectos dos veces en desarrollo; el ejemplo de `INTEGRATION_EXAMPLES.md:398` tiene ese patrón.
- Los logins en curso durante el despliegue deben repetirse.

**Criterios de aceptación**

- [ ] El segundo canje devuelve 401 `INVALID_TOKEN`.
- [ ] De dos canjes simultáneos, solo uno devuelve 200.
- [ ] Un JWT temporal firmado con el secreto correcto es rechazado.
- [ ] La BD guarda solo el hash, y el código no aparece en logs ni en la auditoría.

**Verificación**

```bash
npm test
grep -rn "type: 'temporal'" src && echo "REVISAR" || echo OK
```

La atomicidad debe confirmarse también con MariaDB real en un entorno de desarrollo autorizado.

**Riesgos y rollback.** Desplegar la migración antes que el código. Rollback: revertir el código; la tabla puede quedar sin uso.

**Prompt sugerido**

> Lee las secciones 4 y SEC-07 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha con D5 = 120 s. Crea la migración pero no la ejecutes. Incluye una prueba de canje simultáneo. Devuelve los resultados y el impacto sobre las apps clientes.

---

<a id="sec-08"></a>
### SEC-08 · Vincular el bearer token a su aplicación

**Severidad:** Alta · **Tamaño:** M · **Depende de:** SEC-07, SEC-14 · **Ola:** 5

**Evidencia**

- **[C-código]** `src/services/authService.js:111-114`: el bearer token solo contiene `userId` y `type`.
- **[C-código]** `sessions.app_id` ya se guarda, pero `verifyAndExtendToken` (`authService.js:177-254`) solo lo usa para la privacidad.
- **[C-ejecución]** La respuesta de `/auth/verify` contiene `valid`, `extended`, `expires_at` y `user`; no indica la app (`src/routes/auth.js:299-308`).

**Ataque.** La app A, maliciosa o comprometida, recibe el bearer token de un usuario y conoce su `unique_id`, que ella misma generó. Los envía al backend de la app B. B llama a `/auth/verify`, obtiene `valid: true` y abre la sesión de la víctima. B no tiene forma de detectarlo.

**Archivos que puede modificar:** `src/services/authService.js`, `src/routes/auth.js` (`/verify`, `/renew`, `/extend`, `/login`), `src/config/config.js`, `.env.example`, `test/**`.

**Pasos**

1. **Fase 1, compatible:**
   - añadir `app_id` a `data` en `/login`, `/verify`, `/renew` y `/extend`;
   - aceptar `app_id` opcional: query en `/verify`, cuerpo en `/renew` y `/extend`. Si se envía y no coincide con la sesión, responder 403 `APP_MISMATCH` **sin extender ni renovar**;
   - registrar en la auditoría el rechazo y las verificaciones sin `app_id`, para saber qué clientes faltan por migrar.
2. **Fase 2, con interruptor:** `REQUIRE_APP_ID_ON_VERIFY` (por defecto `false`). Si es `true`, la falta de `app_id` devuelve 400 `MISSING_APP_ID`.
3. Rechazar también los tokens cuya app esté inactiva o ya no exista (`APP_INACTIVE`). Hoy solo se reducen los datos devueltos.
4. Redactar las instrucciones para los clientes: el `app_id` esperado es una **constante del backend**, nunca un valor recibido del navegador.

**Decisiones:** D6. **Compatibilidad:** la fase 1 solo añade campos. La fase 2 rompe a quien no envíe `app_id`. Las sesiones con `app_id` nulo no podrán coincidir y exigirán un nuevo login.

**Criterios de aceptación**

- [ ] Token de A con `app_id=B` → 403 y `expires_at` sin cambios en la BD.
- [ ] Token de A con `app_id=A` → 200 con `data.app_id = A`.
- [ ] Sin `app_id` e interruptor en `false` → 200; en `true` → 400.
- [ ] App desactivada → 401 o 403 en `/verify`, `/renew` y `/extend`.

**Verificación:** `npm test`

**Riesgos y rollback.** La protección solo es efectiva cuando los backends comprueban la app; hasta entonces el riesgo continúa. Rollback: interruptor en `false` o revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-08 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa las dos fases, con el interruptor en `false`. Escribe una prueba que reproduzca el uso del token de la app A en la app B. Devuelve los resultados y un texto breve para los equipos de las apps clientes.

---

<a id="sec-09"></a>
### SEC-09 · Endurecer el script de despliegue

**Severidad:** Alta · **Tamaño:** M · **Depende de:** SEC-01; integrar después de SEC-03 · **Ola:** 1

**Evidencia**

- **[C-código]** `scripts/deploy_update.sh:198`: no se comprueba la identidad del servidor:
  ```bash
  SSH_OPTS="-p $SSH_PORT -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null"
  ```
- **[C-código]** Línea 23: usuario por defecto `root`.
- **[C-código]** Líneas 36 y 44: la contraseña se acepta como argumento y queda visible en el historial y en la lista de procesos.
- **[C-ejecución]** Línea 76: `local` fuera de una función. Con `set -e`, el script termina con error, así que **`--key` no funciona** y empuja a usar contraseña.
- **[C-código]** Líneas 222 y 270: `eval` con valores de los argumentos. Líneas 266-268: los valores se insertan en el script remoto sin escapar.
- **[C-código]** Línea 242: `git stash --include-untracked` oculta cambios hechos en el servidor.
- **[C-código]** Líneas 251-257: `npm install` sin lockfile, migración sin copia previa y reinicio sin comprobar el estado.
- **[C-código]** Línea 182: `git commit` incluye todo lo que ya estuviera en el índice, no solo `package.json`.

**Ataque.** Un intermediario en la red se hace pasar por el servidor, captura la contraseña de `root` y toma el control del SSO y sus secretos.

**Archivos que puede modificar:** `scripts/deploy_update.sh`.

**Pasos**

1. Usar `StrictHostKeyChecking=yes` y el `known_hosts` del usuario. Si el host es desconocido, detenerse y explicar cómo registrar la huella tras comprobarla por otra vía.
2. Eliminar `-P/--password` y `sshpass`; exigir clave o agente SSH. Mostrar un error claro si se usa la opción antigua.
3. Quitar el valor por defecto `root` y exigir `--user`.
4. Corregir `local perms` y rechazar claves cuyos permisos no sean `600` ni `400`.
5. Sustituir `eval` y cadenas por un arreglo: `ssh_cmd=(ssh -p "$SSH_PORT" -i "$SSH_KEY" -o StrictHostKeyChecking=yes -- "$SSH_USER@$SSH_HOST")`.
6. Validar los argumentos con expresiones estrictas (host, puerto, rama, ruta absoluta, nombre PM2) y pasarlos al script remoto con `printf '%q'` y `bash -s --`.
7. Comprobar que el índice esté vacío antes del cambio de versión, y commitear solo `package.json` y `package-lock.json`, ambos con la versión nueva.
8. En el servidor: abortar si `git status --porcelain` no está vacío, en lugar de hacer `stash`; usar `git pull --ff-only`.
9. Usar `npm ci --omit=dev --ignore-scripts`.
10. Antes de migrar, crear una copia de la BD con permisos `600` y sin la contraseña en la línea de comandos (`--defaults-extra-file`). Abortar si falla.
11. Ejecutar `node scripts/check-secrets.js`, si existe, antes de reiniciar.
12. Tras `pm2 restart`, consultar `http://127.0.0.1:<PORT>/health` con reintentos y, si falla, mostrar cómo volver al commit anterior.
13. Añadir `--dry-run`, que imprime las acciones sin conectarse, sin commitear y sin hacer push.

**Decisiones:** D7. **Compatibilidad:** no afecta a las apps. Cambia el modo de despliegue: requiere clave SSH, huella registrada y un usuario con permisos sobre la ruta y PM2.

**Criterios de aceptación**

- [ ] `bash -n` pasa; `shellcheck`, si está disponible, no informa errores.
- [ ] No quedan `eval`, `sshpass` ni `StrictHostKeyChecking=no`.
- [ ] `--key` funciona con `--dry-run`.
- [ ] Una rama como `main";id;"` se rechaza.
- [ ] `--dry-run` no modifica archivos ni crea commits.

**Verificación**

```bash
bash -n scripts/deploy_update.sh
grep -nE 'eval|sshpass|StrictHostKeyChecking=no|UserKnownHostsFile=/dev/null' scripts/deploy_update.sh || echo OK
K=$(mktemp); chmod 600 "$K"
bash scripts/deploy_update.sh --dry-run --host ejemplo.invalid --user deploy --key "$K" --branch main
git status --short
```

**Riesgos y rollback.** Riesgo: el primer despliegue falla si no se preparó la clave o la huella; mantener abierta una sesión SSH alternativa. Rollback: revertir el script.

**Prompt sugerido**

> Lee las secciones 4 y SEC-09 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. **No ejecutes el script salvo con `--dry-run`** y contra `ejemplo.invalid`; no abras conexiones SSH ni hagas push. Devuelve la salida de la verificación y la preparación que debe hacer el usuario en el servidor.

---

<a id="sec-10"></a>
### SEC-10 · Redirección final segura y respuestas sin caché

**Severidad:** Media · **Tamaño:** S · **Depende de:** SEC-01 · **Ola:** 1

**Evidencia**

- **[C-código]** `src/routes/auth.js:692`: `unique_id`, controlado por quien crea el enlace, se concatena sin codificar:
  ```js
  const finalUrl = `${redirectUrl}${separator}token=${temporalToken}&unique_id=${uniqueId}`;
  ```
- **[C-ejecución]** Con `unique_id = a&token=ATACANTE` el destino fue `https://app/cb?token=VICTIMA&unique_id=a&token=ATACANTE`.
- **[C-código]** Las respuestas con tokens (`/login`, `/renew`, `/extend`, `/success`) no envían `Cache-Control: no-store`.

**Ataque.** Un enlace preparado inyecta un segundo `token`. En las apps cuyo servidor toma el último valor repetido, la víctima acaba dentro de la cuenta del atacante y puede cargar allí datos propios. También permite inyectar otros parámetros.

**Archivos que puede modificar:** `src/routes/auth.js`, `src/utils/redirectUrl.js` (nuevo), `test/redirectUrl.test.js` (nuevo).

**Pasos**

1. Crear `buildRedirectUrl(redirectUrl, params)`, que codifica nombres y valores con `encodeURIComponent`.
2. **Conservar la posición actual de los parámetros.** Con `https://app/#/login`, se añaden al final, dentro del fragmento, y las apps dependen de ello. No usar `URL.searchParams`, porque los movería antes del `#`.
3. Usarla en `/auth/success`.
4. Añadir al inicio del router un middleware con `Cache-Control: no-store`.
5. Comprobar que se mantiene `Referrer-Policy: no-referrer`, que Helmet envía por defecto.

**Decisiones:** ninguna. **Compatibilidad:** los `unique_id` alfanuméricos quedan igual. Los que tengan caracteres especiales llegarán codificados y `URLSearchParams` los devolverá correctamente.

**Criterios de aceptación**

- [ ] `a&token=X#y` produce un único parámetro `token`, y `unique_id` se recupera íntegro.
- [ ] URLs con `?`, sin `?` y con `#/ruta` mantienen el formato actual para valores simples.
- [ ] Todas las respuestas de `/auth/*` incluyen `Cache-Control: no-store`.

**Verificación:** `node --test test/redirectUrl.test.js`

**Riesgos y rollback.** Riesgo bajo. Rollback: revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-10 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. Es esencial conservar el formato para URLs con fragmento `#/ruta`. Devuelve las pruebas y sus resultados.

---

<a id="sec-11"></a>
### SEC-11 · Errores: sin fugas, sin peticiones colgadas

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-04, SEC-10 · **Ola:** 3

**Evidencia**

- **[C-ejecución]** `GET /auth/google?unique_id=x&url_redireccion_app[toString]=1` **no recibe respuesta**. `decodeURIComponent` falla con un objeto (`src/middleware/validation.js:57`), y el propio manejo del error vuelve a fallar al mostrar `detail` (línea 63). Express 4 no captura rechazos en middlewares asíncronos.
- **[C-ejecución]** `GET /auth/failure?error[toString]=1` devuelve 500 con el mensaje interno (`src/routes/auth.js:711`).
- **[C-código]** `src/routes/auth.js:241,313,390,489,569,607,702` devuelven `error.message`. Knex antepone a sus errores la consulta **con los valores incluidos** (`node_modules/knex/lib/execution/internal/query-executioner.js:40-45`): un fallo de BD puede revelar hashes, IP o email al cliente y a los logs.
- **[C-ejecución]** Dos logins del mismo usuario en el mismo segundo generan el mismo JWT, chocan con el índice único y exponen ese mensaje (la causa se corrige en SEC-13).
- **[C-código]** `src/app.js:174`: el manejador global devuelve `error.message` también en los 500. Un origen CORS no permitido termina como 500 (`app.js:62`).
- **[C-código]** `src/routes/auth.js:183-197` y los bloques `catch` de `authService.js` esperan a `AuditLog` sin protegerlo: si la auditoría falla, la petición se cuelga o se oculta el error original.
- **[C-código]** `src/app.js:15-20`: el proceso continúa tras `uncaughtException`, en estado indefinido.
- **[C-código]** `/auth/failure` muestra cualquier texto recibido como código. Está escapado, así que no es XSS, pero permite insertar mensajes falsos.

**Archivos que puede modificar:** `src/routes/auth.js`, `src/middleware/auth.js`, `src/middleware/validation.js`, `src/createApp.js`, `src/app.js`, `src/config/knexfile.js`, `src/models/AuditLog.js`, `src/utils/errors.js` (nuevo), `src/utils/asyncHandler.js` (nuevo), `package.json`, `package-lock.json`, `test/**`.

**Pasos**

1. `asyncHandler(fn)` envía los rechazos a `next`. Aplicarlo a todos los middlewares y manejadores asíncronos.
2. En `validateOAuthParams`, exigir que `url_redireccion_app` sea una cadena de hasta 2048 caracteres antes de usarla. Quitar el import de `validator` y la dependencia si nadie más la usa.
3. En `errors.js`, definir la lista de códigos públicos con su estado y mensaje. Todo lo demás se convierte en 500 `INTERNAL_ERROR`, con un identificador aleatorio que también se registra en el log. **Conservar los códigos, estados y `require_reauth` documentados.**
4. Sustituir los bloques `if/else` de mensajes repetidos por esa función.
5. Añadir `compileSqlOnError: false` a las dos configuraciones de `knexfile.js`.
6. Hacer que `AuditLog.create` no interrumpa el flujo: registrar el fallo sin datos y devolver `null`.
7. Transmitir desde el callback solo códigos permitidos (`EMAIL_NOT_VERIFIED`, `ACCOUNT_CONFLICT`); el resto, `AUTH_ERROR`.
8. En `/auth/failure`, aceptar solo cadenas presentes como propiedad propia de `FAILURE_MESSAGES` (`Object.hasOwn`); si no, `UNKNOWN_ERROR`.
9. Devolver 403 para orígenes CORS no permitidos, sin traza en el log.
10. En `/auth/status`, buscar por `User.findByGoogleId(req.user.id)` en lugar de por email (completa SEC-06).
11. Según D8: ante `uncaughtException`, registrar, dejar de aceptar conexiones y salir con código 1 tras un plazo corto. Mantener el registro de `unhandledRejection`.

**Decisiones:** D8. **Compatibilidad:** los errores internos pasan de 401 a 500 `INTERNAL_ERROR`; un cliente que cierre la sesión ante cualquier 401 dejará de hacerlo por fallos internos.

**Criterios de aceptación**

- [ ] Las dos peticiones con objetos reciben un 4xx inmediato.
- [ ] Un error simulado con texto SQL no aparece en ninguna respuesta.
- [ ] Con la auditoría caída, el login y el callback siguen respondiendo.
- [ ] Los códigos documentados en `DOCUMENTATION.md` se conservan.

**Verificación**

```bash
npm test
grep -nE "error: (error\.message|errorCode)" src/routes/auth.js src/middleware/auth.js || echo OK
```

**Riesgos y rollback.** Riesgo: terminar el proceso puede causar cortes si persiste un error recurrente; revisar antes los logs de `Uncaught Exception` y separar el paso 11 en su propio commit. Rollback: revertir por commits.

**Prompt sugerido**

> Lee las secciones 4 y SEC-11 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha; aplica el paso 11 solo si el encargo confirma D8. Escribe primero las pruebas que reproducen la petición colgada y la fuga del mensaje SQL. No cambies los códigos públicos. Devuelve la tabla de códigos y los resultados.

---

<a id="sec-12"></a>
### SEC-12 · Rate limiting efectivo

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-13, SEC-20 · **Ola:** 7

**Evidencia [C-código]**

- `src/routes/auth.js:268-271`: `verifyLimiter` va después de `verifyBearerToken`, que ya consultó la BD. En `/auth/google` (líneas 33-36), `authLimiter` va después de validar contra la BD.
- `src/middleware/rateLimiter.js:71`: `authLimiter` usa `skipSuccessfulRequests`. La librería considera éxito cualquier estado inferior a 400, así que los 302 de `/auth/google` nunca cuentan, aunque cada uno crea una sesión en BD.
- `/renew`, `/extend`, `/logout`, `/sessions` y `/status` solo tienen el límite general.
- `src/app.js:91-100`: el límite general se aplica después de cargar la sesión desde la BD.
- El límite general es de 100 peticiones cada 15 minutos y también cuenta `/auth/verify`: el límite documentado de 60 por minuto es inalcanzable, y un backend que verifique por el dominio público puede bloquear a sus usuarios.
- `src/middleware/rateLimiter.js:38-40`: `localhost` queda exento. Si Nginx no envía `X-Forwarded-For`, **todos** los clientes quedan exentos; hoy solo se avisa.
- `express-rate-limit` 7 usa la IP completa: quien tenga un bloque IPv6 `/64` puede rotar direcciones.
- Los contadores están en memoria: se reinician con el proceso y no se comparten en modo cluster.

**Archivos que puede modificar:** `src/middleware/rateLimiter.js`, `src/routes/auth.js` (orden de middlewares), `src/createApp.js`, `package.json`, `package-lock.json`, `test/**`.

**Pasos**

1. Colocar cada limitador antes de cualquier acceso a la BD, y el general antes de `session()`.
2. Separar los limitadores de inicio OAuth (contando todas las respuestas), canje de token, verificación, y renovación/extensión/logout.
3. Excluir `/auth/verify` del límite general y darle uno propio por IP más otro por hash del token.
4. Agrupar IPv6 por `/64`, con `ipKeyGenerator` de `express-rate-limit` 8 o con una función propia si se mantiene la 7.
5. Restringir la exención de `localhost` según D9: exigir conexión directa de loopback **y** ausencia de cabeceras de proxy. Si llega tráfico de proxy sin `X-Forwarded-For` en producción, aplicar un límite global compartido alto en lugar de la exención.
6. Confirmar con el usuario si PM2 usa cluster; en ese caso, proponer un almacén compartido sin implementarlo.
7. Devolver `Retry-After` y conservar los códigos actuales.

**Decisiones:** D9. Hace falta saber qué backends llaman desde el mismo servidor y con qué frecuencia. **Compatibilidad:** algunos clientes pueden empezar a recibir 429.

**Criterios de aceptación**

- [ ] Con el límite superado, ningún doble de modelo registra llamadas a la BD.
- [ ] Peticiones repetidas a `/auth/google` terminan en 429.
- [ ] Dos IP del mismo `/64` comparten contador.
- [ ] Un `X-Forwarded-For` falsificado desde fuera de loopback no cambia la clave.

**Verificación:** `npm test`

**Riesgos y rollback.** Riesgo: bloquear redes con muchos usuarios tras una misma IP; empezar con límites amplios y observar los 429. Rollback: revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-12 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha con los límites que figuren en el encargo (D9). Si no figuran, detente y pídelos. Demuestra con pruebas que el límite actúa antes de la BD. Devuelve la tabla de límites por endpoint.

---

<a id="sec-13"></a>
### SEC-13 · Ciclo de vida de JWT y sesiones

**Severidad:** Media · **Tamaño:** L · **Depende de:** SEC-08 · **Ola:** 6

**Evidencia**

- **[C-ejecución]** `src/services/authService.js:111,319`: el JWT no lleva `jti`. Dos emisiones para el mismo usuario en el mismo segundo son idénticas y la segunda falla por `bearer_token_hash` único.
- **[C-código]** `src/utils/tokenGenerator.js:39-41`: no hay `iss` ni `aud`.
- **[C-código]** `src/models/Session.js:87-101`: `renew` actualiza solo por `id`. Dos renovaciones simultáneas con el mismo token responden 200 y la última invalida a la otra. Tampoco se detecta la reutilización de un token ya rotado.
- **[C-código]** `src/routes/auth.js:521-523`: `/logout` exige un JWT vigente, pero `/renew` acepta uno vencido. Un usuario con el JWT vencido **no puede cerrar una sesión que todavía es renovable**.
- **[C-código]** `extend` prolonga la sesión hasta 30 días sin cambiar el JWT, que vence a las 24 horas.
- **[C-código]** `src/routes/auth.js:526`: el logout exige `unique_id` en la URL, de donde pasa a los logs.
- **[C-código]** `decodeToken` (`tokenGenerator.js:75`), sin verificación de firma, sigue exportada y sin uso.

**Ataque.** Un token robado permite renovar la sesión hasta 30 días si también se conoce el `unique_id`, que viaja en URLs; la víctima no lo nota y su logout puede fallar.

**Archivos que puede modificar:** `src/utils/tokenGenerator.js`, `src/models/Session.js`, `src/services/authService.js`, `src/middleware/auth.js`, `src/routes/auth.js` (`/logout`, `/renew`), `src/database/migrations/20261226000011_add_previous_hash_to_sessions.js` (nuevo), `test/**`.

**Pasos**

1. Añadir `jti: crypto.randomUUID()`, `iss: 'sso_general'` y `aud: appId` al bearer token.
2. Durante la transición, validar `iss` y `aud` solo cuando estén presentes. Documentar cuándo exigirlos: tras pasar `SESSION_MAX_LIFETIME` desde el despliegue.
3. Fijar los algoritmos permitidos a HMAC (`HS256`, `HS384`, `HS512`) y rechazar otro `JWT_ALGORITHM`.
4. Hacer atómica la renovación: `UPDATE ... WHERE id = ? AND bearer_token_hash = <hash anterior> AND revoked = 0`. Con cero filas, responder `SESSION_NOT_FOUND`.
5. Guardar el hash anterior y el momento de la rotación en columnas anulables e indexadas. Si se presenta el hash anterior pasado un margen de 60 s, revocar la sesión y registrar `TOKEN_REUSE_DETECTED`. Dentro del margen, responder `SESSION_NOT_FOUND` sin revocar, para tolerar pestañas simultáneas.
6. Permitir el logout con JWT vencido pero firma válida, buscando la sesión por hash y comprobando el usuario. Hacerlo idempotente: una sesión ya cerrada responde 200.
7. Aceptar `unique_id` en el cuerpo del logout y mantener la query por compatibilidad.
8. Usar en `clearCookie` el nombre y las opciones de `config.session` (`config.session.name || 'connect.sid'`), y responder después de destruir la sesión.
9. Eliminar `decodeToken`, `isNearExpiration` y los imports sin uso.
10. Aplicar D10 a `SESSION_MAX_LIFETIME` si el usuario la cambia.

**Decisiones:** D10. **Compatibilidad:** los tokens existentes siguen funcionando. Un cliente que reintente con un token antiguo pasado el margen perderá la sesión: debe guardar siempre el token nuevo.

**Criterios de aceptación**

- [ ] Dos logins en el mismo segundo generan tokens distintos y ambos responden 200.
- [ ] De dos renovaciones simultáneas, solo una responde 200.
- [ ] Usar el token anterior pasado el margen revoca la sesión.
- [ ] Logout con JWT vencido → 200 y sesión revocada; con firma inválida → 401.
- [ ] Un token sin `iss`, emitido antes del cambio, sigue siendo válido.

**Verificación**

```bash
npm test
grep -rn "decodeToken" src || echo OK
```

**Riesgos y rollback.** Riesgo: cierres inesperados por falsos positivos de reutilización; el margen debe ser configurable. Rollback: revertir el código; las columnas nuevas son anulables.

**Prompt sugerido**

> Lee las secciones 4 y SEC-13 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. Crea la migración sin ejecutarla. Cubre con pruebas los cinco criterios, incluida la concurrencia. Devuelve los resultados y los cambios visibles para las apps clientes.

---

<a id="sec-14"></a>
### SEC-14 · Integración con Google: tiempos límite, caché y revocación

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-04, SEC-16 · **Ola:** 4

**Evidencia [C-código]**

- `src/services/googleService.js:17,80`: llamadas sin `timeout`; `axios` no lo aplica por defecto. Cada `/verify`, `/renew` y `/extend` espera a Google.
- `src/services/googleService.js:87-90`: cualquier fallo de red se interpreta como sesión vencida. Una caída de Google desconecta a todos los usuarios.
- `src/services/googleService.js:80-86`: solo se comprueba el estado 200; no se valida para qué `client_id` se emitió el token.
- `src/config/passportDynamic.js:25`: se pide acceso `offline` y se guarda el token de refresco, pero **ningún código lo usa para refrescar**. Los tokens de acceso de Google duran alrededor de una hora, así que `/verify` empezaría a responder `GOOGLE_SESSION_EXPIRED` mucho antes de las 24 horas configuradas. Confirmarlo en la auditoría de producción.
- `src/models/User.js:99-104`: hay un solo token por usuario para todas las apps. `src/services/authService.js:508`: el logout en una app lo revoca y afecta a las demás.
- `src/services/googleService.js:58`: si la revocación falla, los tokens permanecen en la BD.

**Archivos que puede modificar:** `src/services/googleService.js`, `src/config/config.js`, `src/config/passportDynamic.js`, `test/**`.

**Pasos comunes**

1. Aplicar `timeout` de 3 s, `maxRedirects: 0` y un límite de tamaño de respuesta.
2. Distinguir tres resultados: válido, inválido (4xx de Google) e indeterminado (red, 429 o 5xx).
3. Ante un resultado indeterminado, aceptar la última validación correcta en caché si tiene menos de 10 minutos. Si no la hay, rechazar con el código actual y registrar el motivo real.
4. Guardar en memoria los resultados válidos durante 60 s, con el hash del token como clave y tamaño máximo.
5. Comprobar que `aud` o `azp` pertenezca a un `client_id` configurado.
6. En el logout, revocar los tokens de Google solo si el usuario no tiene otras sesiones activas (`Session.countActiveByUserId`). Borrarlos de la BD en ese caso aunque la llamada a Google falle.

**Según D11**

- **Opción A, mantener la dependencia:** implementar el refresco. Hay que saber qué `client_id` emitió el token (columna nueva en `users`) y usar sus credenciales. Amplía el alcance con una migración y `User.js`; pedir autorización.
- **Opción B, recomendada:** controlar la vida de la sesión solo con el SSO. `hasActiveGoogleSession` deja de consultarse tras el login, controlado por `REQUIRE_GOOGLE_SESSION=false`; se elimina `accessType: 'offline'` y se dejan de guardar los tokens. Reduce datos sensibles, latencia y dependencia. Contrapartida: revocar el acceso en Google no cierra la sesión del SSO antes de su vencimiento.

**Decisiones:** D11 (opción A o B).

**Compatibilidad.** Se mantienen códigos y formato. Con la opción B las sesiones durarán lo configurado, posiblemente más que hoy.

**Criterios de aceptación**

- [ ] Con Google sin responder, `/verify` contesta en menos de 4 s.
- [ ] Un 503 de Google con validación reciente en caché no expulsa al usuario; un 400 sí.
- [ ] Dos verificaciones seguidas producen una sola llamada a Google.
- [ ] El logout en una app con otra sesión activa no revoca los tokens.

**Verificación:** `npm test` (servidor simulado; nunca Google real).

**Riesgos y rollback.** Un token revocado en Google puede seguir aceptándose durante la caché. Rollback: `REQUIRE_GOOGLE_SESSION=true` o revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-14 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa los pasos comunes y la opción de D11 indicada en el encargo. Si no se indica, haz solo los pasos comunes. No llames a Google. Devuelve los resultados de las pruebas.

---

<a id="sec-15"></a>
### SEC-15 · PKCE entre app y SSO, y entre SSO y Google

**Severidad:** Media · **Tamaño:** L · **Depende de:** SEC-07, SEC-12, SEC-17 · **Ola:** 8

**Evidencia [C-código]**

- `src/routes/auth.js:206-226`: `POST /auth/login` solo exige el token. Quien lo intercepte **antes** que la app puede canjearlo, aunque sea de un solo uso.
- `src/config/passportDynamic.js:21-27`: la estrategia de Google no activa PKCE.
- `node_modules/passport-oauth2/lib/strategy.js`: si `state` se pasa como cadena, como hace `src/routes/auth.js:74`, el verificador PKCE no se guarda. Añadir solo `pkce: true` no funciona; la librería acepta un `store` propio.

**Archivos que puede modificar:** `src/config/passportDynamic.js`, `src/middleware/validation.js`, `src/routes/auth.js`, `src/services/authService.js`, `src/models/AuthCode.js`, `src/models/AllowedApp.js`, `src/utils/pkce.js` (nuevo), `src/database/migrations/20261226000012_add_pkce.js` (nuevo), `test/**`.

**Pasos: app ↔ SSO**

1. Aceptar en `/auth/google` `code_challenge` (43 caracteres Base64URL) y `code_challenge_method=S256`. Rechazar `plain`.
2. Guardar el reto en `req.session.oauth_flow` y después en `auth_codes.code_challenge`.
3. En `/auth/login`, si el código tiene reto, exigir `code_verifier` (43 a 128 caracteres permitidos por la RFC 7636) y comparar en tiempo constante. Un verificador incorrecto **consume** el código.
4. Añadir `allowed_apps.require_pkce` (por defecto `false`); si es `true`, `/auth/google` rechaza las peticiones sin reto.

**Pasos: SSO ↔ Google**

5. Configurar la estrategia con `pkce: true` y un `store` propio:
   - `store(req, verifier, state, meta, cb)` guarda el verificador en `req.session.oauth_flow` y devuelve el `state` generado por la ruta;
   - `verify(req, providedState, meta, cb)` recupera el verificador de `req.oauthFlow`, ya validado y consumido por el callback, y lo devuelve como segundo argumento.
6. Dejar de pasar `state` como cadena a `passport.authenticate`, sin perder la comparación en tiempo constante ni el uso único actuales.

**Decisiones:** D12. **Compatibilidad:** opcional para las apps hasta activar `require_pkce`.

**Criterios de aceptación**

- [ ] Reto presente y verificador ausente o incorrecto → 401, y el código queda inutilizado.
- [ ] Verificador correcto → 200.
- [ ] App sin PKCE y `require_pkce = false` → funciona igual que antes.
- [ ] La URL hacia Google incluye `code_challenge` y `code_challenge_method=S256`, y el intercambio envía `code_verifier`.
- [ ] Las pruebas de `state` de SEC-04 siguen pasando.

**Verificación:** `npm test`, más un login real en desarrollo a cargo del usuario.

**Riesgos y rollback.** Riesgo: romper el intercambio con Google; separar las dos mitades en commits distintos. Rollback: revertir solo la mitad afectada.

**Prompt sugerido**

> Lee las secciones 4 y SEC-15 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa las dos mitades en commits separados. Lee antes `node_modules/passport-oauth2/lib/strategy.js` para confirmar la interfaz del `store`. No ejecutes la migración. Devuelve resultados y la guía de uso para las apps.

---

<a id="sec-16"></a>
### SEC-16 · Cifrado autenticado y rotación de claves

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-02, SEC-04 · **Ola:** 3

**Evidencia [C-código]**

- `src/utils/encryption.js:5`: `aes-256-cbc` sin autenticación; no se detecta la manipulación del texto cifrado.
- `src/utils/encryption.js:20-23`: el formato `iv:datos` no identifica la clave, por lo que no se puede rotar gradualmente.
- `src/models/User.js:13-18,31-36`: el descifrado ocurre en cada lectura de usuario y, si falla, lanza una excepción que impide el login y toda verificación.

**Archivos que puede modificar:** `src/utils/encryption.js`, `src/config/config.js`, `.env.example`, `scripts/reencrypt-tokens.js` (nuevo), `test/encryption.test.js` (nuevo).

**Pasos**

1. Cifrar con `aes-256-gcm`, IV aleatorio de 12 bytes y etiqueta de 16. Formato: `v2:<id_clave>:<iv>:<etiqueta>:<datos>`. El identificador son los primeros 8 caracteres hexadecimales del SHA-256 de la clave.
2. Pasar `authTagLength: 16` al descifrar y validar las longitudes.
3. Seguir leyendo el formato antiguo en modo CBC.
4. Admitir `ENCRYPTION_KEY_PREVIOUS`, opcional y con la misma validación de formato, solo para descifrar.
5. Si el descifrado falla, registrar el hecho sin datos y devolver `null`: el usuario deberá volver a autenticarse con Google, pero no quedará bloqueado.
6. Crear `scripts/reencrypt-tokens.js`, con simulación por defecto y `--apply` para escribir; por lotes, idempotente y con recuento final.

**Procedimiento de rotación, a cargo del usuario:** copia de seguridad → clave nueva en `ENCRYPTION_KEY` y anterior en `ENCRYPTION_KEY_PREVIOUS` → reinicio → simulación → `--apply` → retirar la anterior.

**Decisiones:** ninguna; si se elige la opción B de D11, basta con borrar los tokens guardados y el script pierde utilidad. **Compatibilidad:** sin cambios de API. El código antiguo no puede leer `v2`.

**Criterios de aceptación**

- [ ] Alterar un byte del texto o de la etiqueta produce `null`, no datos incorrectos.
- [ ] Se leen valores en formato antiguo y con la clave anterior.
- [ ] Dos cifrados del mismo texto son distintos.
- [ ] Ejecutar el script dos veces no genera cambios la segunda vez.

**Verificación:** `node --test test/encryption.test.js && npm test`

**Riesgos y rollback.** Si se revierte el código tras escribir valores `v2`, el código antiguo fallará al descifrarlos: antes hay que poner a `NULL` esos tokens.

**Prompt sugerido**

> Lee las secciones 4 y SEC-16 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. No ejecutes el script contra ninguna BD; pruébalo con dobles. Devuelve los resultados y el procedimiento de rotación.

---

<a id="sec-17"></a>
### SEC-17 · Imágenes de perfil: límites, limpieza y minimización

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-13, SEC-19 · **Ola:** 7

**Evidencia [C-código]**

- `src/services/authService.js:55`: descarga sin tiempo límite, tamaño máximo ni comprobación del tipo:
  ```js
  const response = await axios.get(imgUrl, { responseType: 'arraybuffer' });
  ```
- `src/services/authService.js:49-57`: cada login crea un archivo nuevo y no borra el anterior; `user_data/` crece sin límite y conserva fotos antiguas.
- El nombre contiene el identificador de Google del usuario (`user_<google_id>_<fecha>`).
- Lectura síncrona de disco en cada `/login`, `/verify`, `/renew` y `/extend` (líneas 148, 239, 346 y 430), incluso cuando la app no puede ver los datos.
- `/login`, `/renew` y `/extend` devuelven siempre la imagen en Base64, aunque `PRIVACY_FEATURE.md:63` la documenta solo con `full_info=true`.

**Impacto.** Agotamiento de disco, bloqueo del proceso, retención innecesaria de datos personales y respuestas grandes. La URL procede de Google, por lo que el riesgo de que apunte a la red interna es bajo.

**Archivos que puede modificar:** `src/services/authService.js`, `src/utils/profileImage.js` (nuevo), `src/routes/auth.js` (solo el paso de `full_info`; en la ola 7 lo modifica SEC-12, ver nota), `scripts/cleanup.js`, `test/**`.

> **Nota de coordinación:** en la ola 7, `src/routes/auth.js` pertenece a SEC-12. SEC-17 debe dejar listo el parámetro `includeImage` en el servicio y se fusiona **después** de SEC-12, añadiendo entonces las líneas de la ruta.

**Pasos**

1. Extraer `downloadProfileImage` y `readProfileImage`, y eliminar los cuatro bloques repetidos.
2. Descarga: solo `https`, host `googleusercontent.com` o subdominio, 5 s, 2 MB, sin redirecciones, tipo `image/jpeg`, `image/png` o `image/webp`, y firma binaria coherente.
3. Nombre aleatorio (`crypto.randomUUID()`) con extensión según el tipo, y permisos `600`.
4. Descargar solo si cambió `photo_url` o no hay imagen. Borrar la anterior después de actualizar la BD.
5. Leer de forma asíncrona, solo si la app puede ver los datos y se pidió la imagen. Usar `path.basename` sobre el valor de la BD.
6. Aplicar D13.
7. Añadir a `cleanup.js` la detección de archivos huérfanos, con simulación por defecto y `--apply-images` para borrar. Excluir `.gitkeep`.

**Decisiones:** D13. **Compatibilidad:** quitar la imagen rompe a los clientes que la lean de `/login`, `/renew` o `/extend` sin `full_info=true`.

**Criterios de aceptación**

- [ ] Se rechazan host ajeno, tipo HTML, archivo de más de 2 MB y respuesta lenta, sin impedir el login.
- [ ] Dos logins con la misma foto dejan un solo archivo.
- [ ] Con `id_only`, no se lee el disco.
- [ ] No queda `readFileSync` en `authService.js`.

**Verificación**

```bash
npm test
grep -n "readFileSync\|writeFileSync" src/services/authService.js || echo OK
```

**Riesgos y rollback.** Riesgo: borrar imágenes en uso; por eso la limpieza simula por defecto. Rollback: revertir el código; las imágenes borradas se descargan de nuevo en el siguiente login.

**Prompt sugerido**

> Lee las secciones 4 y SEC-17 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha con la decisión D13 del encargo. No borres archivos reales de `user_data/`; prueba en un directorio temporal. Respeta la nota de coordinación con SEC-12. Devuelve los resultados.

---

<a id="sec-18"></a>
### SEC-18 · Gobierno de `allowed_apps`

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-04 · **Ola:** 3

**Evidencia [C-código]**

- `src/models/AllowedApp.js:64-73`: solo se rechazan los comodines; no se comprueban protocolo, credenciales en la URL ni parámetros reservados.
- `src/database/seeds/001_allowed_apps.js:16-17` e `INSTALL.md:108,119`: registran `http://localhost` junto a URLs de producción.
- `src/models/AllowedApp.js:107-118` y `scripts/add-allowed-app.js:58-61`: crean apps sin `app_id` ni `privacy`. Sin `app_id` no funcionan, y `privacy` nulo entrega **todos** los datos (`authService.js:554-556`).
- `src/models/AllowedApp.js:36-41`: si dos apps registran la misma URL, gana la primera sin orden definido, con sus credenciales y su privacidad.
- `src/models/AllowedApp.js:13-24,36-47`: un solo registro con JSON inválido interrumpe el recorrido y puede impedir el login en las demás apps.
- `src/database/seeds/001_allowed_apps.js:7`: el seed **borra todas las apps** sin comprobar el entorno.
- `scripts/update-app-ids.js:19-24`: dos nombres similares pueden generar el mismo `app_id`.

**Archivos que puede modificar:** `src/models/AllowedApp.js`, `scripts/add-allowed-app.js`, `scripts/update-app-ids.js`, `scripts/audit-allowed-apps.js` (nuevo), `src/database/seeds/001_allowed_apps.js`, `src/database/migrations/20261226000009_harden_allowed_apps.js` (nuevo), `test/**`.

**Pasos**

1. Validar al registrar: `new URL()` válido; `https:` obligatorio salvo `http` hacia loopback cuando se permita (D15); sin usuario ni contraseña; sin espacios ni caracteres de control; máximo 2048 caracteres; sin parámetros `token` ni `unique_id`. **No normalizar** la cadena guardada, porque la comparación es exacta.
2. Rechazar una URL ya registrada en otra app activa.
3. Hacer obligatorio `app_id` (`/^[a-z0-9_]{3,64}$/`) y explícito `privacy` (`all_info` o `id_only`). Aplicar D14 si se omite.
4. Interpretar el JSON por fila: registrar el `id` de la fila inválida e ignorar solo esa. Si una URL coincide con más de una app, rechazar.
5. Reunir la búsqueda en una sola función que devuelva la app completa y mantener `isUrlAllowed` y `getAppIdByUrl` como envoltorios.
6. El script acepta `--app-id` y `--privacy`, y muestra la diferencia de URLs antes de reemplazarlas.
7. El seed se niega a ejecutarse en producción y no borra datos.
8. La migración rellena `privacy` nulo o vacío con `all_info`, que es su significado actual, y cambia el valor por defecto a `id_only`. No debe reducir los datos de las apps existentes.
9. `audit-allowed-apps.js`, de solo lectura, enumera URLs no seguras, duplicadas, sin `app_id` o con JSON inválido.

**Decisiones:** D14 y D15. **Compatibilidad:** la validación se aplica al registrar; las URLs existentes siguen funcionando hasta que el usuario las corrija.

**Criterios de aceptación**

- [ ] Se rechazan `javascript:`, `http://dominio.com`, `https://u:p@host`, comodines y duplicados entre apps.
- [ ] Una fila con JSON inválido no afecta a las demás.
- [ ] Una app nueva sin `--privacy` queda en `id_only`.
- [ ] El seed falla con `NODE_ENV=production`.

**Verificación:** `npm test`

**Riesgos y rollback.** Riesgo: URLs duplicadas en producción dejarían de funcionar; ejecutar antes `audit-allowed-apps.js`. En el `down`, restaurar el valor por defecto sin tocar los datos.

**Prompt sugerido**

> Lee las secciones 4 y SEC-18 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha con D14 = `id_only` y D15 = no permitir `localhost` en producción. No ejecutes migraciones, seeds ni scripts contra la BD. Devuelve los resultados y las comprobaciones previas al despliegue.

---

<a id="sec-19"></a>
### SEC-19 · Logs y auditoría sin datos sensibles

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-07, SEC-11 · **Ola:** 5

**Evidencia [C-código]**

- `src/app.js:72`: `morgan('combined')` registra la URL completa: `code` y `state` del callback de Google, y `unique_id` de `/auth/google`, `/auth/verify` y `/auth/logout`. También registra el `Referer`.
- `unique_id` es una de las comprobaciones de `/verify`, `/renew` y `/logout`: no debería quedar en los logs.
- Los `console.error(..., error)` imprimen el objeto completo; los errores de Knex incluyen datos personales mientras no se aplique el paso 5 de SEC-11.
- `src/models/AuditLog.js:127`: la retención de 90 días depende de una tarea programada manualmente (`INSTALL.md:248`).
- `src/services/authService.js:165`: los fallos de login se registran sin usuario ni app, lo que dificulta investigar.
- Cada `/verify` correcto añade un registro `TOKEN_EXTENDED`: volumen alto y poco valor.

**Archivos que puede modificar:** `src/createApp.js`, `src/models/AuditLog.js`, `src/utils/logger.js` (nuevo), `scripts/cleanup.js`, `test/**`.

**Pasos**

1. Definir un formato de `morgan` que sustituya por `[REDACTADO]` los parámetros `code`, `state`, `token`, `unique_id`, `code_verifier`, `code_challenge` y `access_token`, y que registre solo el origen del `Referer`.
2. Neutralizar los caracteres de control y los separadores Unicode.
3. Crear un registrador mínimo que oculte claves sensibles y muestre de los errores solo nombre, código, mensaje e identificador. Usarlo en `createApp.js`; enumerar los demás `console.error` para migrarlos después, sin tocar archivos fuera del alcance.
4. Limitar la longitud de `user_agent` (512) y `details` (4 KB) en `AuditLog.create`, y retirar de `details` las claves sensibles.
5. Añadir a `cleanup.js` una opción para anonimizar IP antiguas según D16 (IPv4 a `/24`, IPv6 a `/48`), y validar `--days` como entero positivo. Hoy un valor no numérico produce una fecha inválida.
6. Proponer, sin implementar, muestreo o agregación de `TOKEN_EXTENDED`.

**Operación a cargo del usuario.** Aplicar la misma redacción en los logs de Nginx, configurar rotación y permisos de los logs de PM2 y confirmar la tarea programada de limpieza.

**Decisiones:** D16. **Compatibilidad:** sin cambios de API; revisar herramientas que lean `unique_id` de los logs.

**Criterios de aceptación**

- [ ] Una petición con `code=AAA&state=BBB&unique_id=CCC` no deja ninguno de esos valores en el log.
- [ ] Un salto de línea en el `User-Agent` no crea una línea nueva.
- [ ] `--days=abc` termina con error y sin borrar nada.

**Verificación:** `npm test`

**Riesgos y rollback.** Riesgo: menos información para depurar; se compensa con el identificador de error. Rollback: revertir el commit. La anonimización de IP no es reversible.

**Prompt sugerido**

> Lee las secciones 4 y SEC-19 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha con D16 = 90 días de auditoría e IP completa durante 30. No ejecutes `cleanup.js` contra ninguna BD. Devuelve los resultados y una configuración de log para Nginx que oculte los mismos parámetros.

---

<a id="sec-20"></a>
### SEC-20 · CORS, cookies, interfaz de escucha e información expuesta

**Severidad:** Baja · **Tamaño:** M · **Depende de:** SEC-08, SEC-11, SEC-19 · **Ola:** 6

**Evidencia [C-código]**

- `src/app.js:181`: `app.listen(PORT)` escucha en todas las interfaces. Sin firewall, se puede llegar al servicio por HTTP sin pasar por Nginx.
- `src/config/config.js:122`: `BASE_URL` sirve a la vez de URL base y de lista de orígenes CORS (`app.js:52-59`).
- `src/app.js:65`: `credentials: true`, aunque la API usa bearer tokens y la cookie `SameSite=Lax` no se envía en `fetch` entre sitios.
- `src/config/config.js:82-93`: cookie con el nombre por defecto `connect.sid`, sin prefijo `__Host-` y con 24 horas de vida, cuando solo sirve durante el login.
- `src/app.js:112-157`: `/` describe todos los endpoints; `/health` publica el entorno y el tiempo de actividad.
- `src/app.js:103-106`: middleware de depuración vacío.

**Archivos que puede modificar:** `src/createApp.js`, `src/app.js`, `src/config/config.js`, `.env.example`, `test/**`.

**Pasos**

1. Escuchar en `HOST`, por defecto `127.0.0.1`. Documentar `HOST=0.0.0.0` para contenedores.
2. Crear `CORS_ORIGINS`, usar `BASE_URL` como respaldo durante la transición y avisar de ello.
3. Quitar `credentials: true` tras confirmar que ninguna app usa `credentials: 'include'`.
4. Llamar a la cookie `__Host-sso` en producción (`Secure`, `Path=/`, sin `Domain`) y `sso` en desarrollo, y exponer el nombre en `config.session.name`. `clearCookie` se ajusta en SEC-13.
5. Reducir la cookie y el almacén a 30 minutos. Implica que la rama de cookie de `/auth/status` dejará de responder pasado ese tiempo.
6. Reducir `/` a nombre y estado, y `/health` a `{ success, status }`. Conservar el 200 para la monitorización.
7. Limitar los cuerpos JSON y de formulario a 16 KB, con `extended: false`.
8. Revisar la CSP para la página de error: `default-src 'none'`, `style-src 'unsafe-inline'`, `frame-ancestors 'none'` y `base-uri 'none'`.
9. Eliminar el middleware vacío.

**Decisiones:** ninguna; el usuario debe confirmar si Nginx está en la misma máquina y si alguna app usa `credentials: 'include'`.

**Compatibilidad.** Si Nginx está en otra máquina o en un contenedor, hay que definir `HOST` antes de desplegar. Los logins en curso se reinician una vez.

**Criterios de aceptación**

- [ ] Por defecto, el servicio escucha solo en `127.0.0.1`.
- [ ] Un origen no registrado no recibe `Access-Control-Allow-Origin`.
- [ ] En producción la cookie es `__Host-sso; Secure; HttpOnly; SameSite=Lax; Path=/`.
- [ ] `/health` no muestra el entorno.

**Verificación:** `npm test`

**Riesgos y rollback.** Riesgo principal: `HOST` incorrecto deja a Nginx sin servicio. Rollback: `HOST=0.0.0.0` o revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-20 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. No modifiques `src/routes/auth.js`: lo edita SEC-13 en paralelo. Devuelve los resultados y las variables nuevas que el usuario debe configurar.

---

<a id="sec-21"></a>
### SEC-21 · Gestión de sesiones por el usuario

**Severidad:** Baja · **Tamaño:** S · **Depende de:** SEC-15 · **Ola:** 9

**Evidencia [C-código]**

- `GET /auth/sessions` lista las sesiones, pero no hay forma de cerrar una distinta de la actual.
- `Session.revokeAllByUserId` (`src/models/Session.js:119`) y `User.deactivate` (`src/models/User.js:128`) existen y no se usan en ningún endpoint ni script.

**Impacto.** Ante un robo de token, ni el usuario ni un administrador disponen de una herramienta para cortar el acceso.

**Archivos que puede modificar:** `src/routes/auth.js`, `src/services/authService.js`, `src/models/Session.js`, `scripts/revoke-user-sessions.js` (nuevo), `test/**`.

**Pasos**

1. `DELETE /auth/sessions/:id`: revoca una sesión del mismo usuario. Aplicar la misma visibilidad que `getActiveSessions`: una app `id_only` solo puede cerrar las suyas. Responder 404 si no existe o es ajena.
2. `POST /auth/logout-all`: revoca las sesiones visibles; `keep_current` opcional.
3. Marcar la sesión actual con `current: true` en el listado.
4. Aplicar limitadores y registrar en la auditoría.
5. Script administrativo por `users.id`, con confirmación y opción `--deactivate`.

**Decisiones:** ninguna. **Compatibilidad:** solo añade funciones.

**Criterios de aceptación**

- [ ] Un usuario no puede cerrar ni detectar la sesión de otro.
- [ ] Una app `id_only` no puede cerrar sesiones de otra app.
- [ ] Un token de una sesión cerrada falla de inmediato en `/verify`.

**Verificación:** `npm test`

**Riesgos y rollback.** Riesgo bajo. Rollback: revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-21 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. Prioriza las pruebas de aislamiento entre usuarios y entre apps. Devuelve el contrato de los endpoints nuevos y los resultados.

---

<a id="sec-22"></a>
### SEC-22 · Base de datos: permisos, modo SQL, zona horaria y copias

**Severidad:** Media · **Tamaño:** M · **Depende de:** SEC-03, SEC-20 · **Ola:** 8

**Evidencia**

- **[C-código]** `INSTALL.md:272`: `GRANT ALL PRIVILEGES`; `INSTALL.md:43` y `DOCUMENTATION.md:53` proponen el usuario `root`.
- **[C-código]** `src/app.js:86`: `createDatabaseTable: true` obliga a dar permisos de creación a la app.
- **[C-código]** `INSTALL.md:258`: copia programada con la contraseña en la línea de comandos y sin cifrar.
- **[C-código]** `src/config/knexfile.js:7-13,26-32`: sin TLS hacia la BD.
- **[Sospecha]** `NO_BACKSLASH_ESCAPES` activaría la inyección SQL de `mysql2` descrita en la sección 3.
- **[Sospecha]** Diferencia horaria: `Session.findByTokenHash` compara `expires_at`, escrito desde Node, con `NOW()` de la BD (`src/models/Session.js:40`). Si difieren, las sesiones caducan antes o después de lo debido.
- **[Sospecha]** Según la versión y configuración de MariaDB, `sessions.expires_at` (`20251008000002...:10`), por ser la primera columna `TIMESTAMP` sin valor por defecto, puede haber recibido `ON UPDATE CURRENT_TIMESTAMP`.

**Archivos que puede modificar:** `scripts/check-db.js` (nuevo), `src/app.js`, `src/config/knexfile.js`, `src/database/migrations/20261226000013_create_oauth_sessions_table.js` (nuevo), `test/**`.

**Pasos**

1. Crear `scripts/check-db.js`, **estrictamente de solo lectura** (`SELECT` y `SHOW`), que informe con `OK` o `REVISAR`:
   - `@@sql_mode`;
   - diferencia entre `NOW()` y el reloj de Node, usando la misma conexión que la app;
   - colación de `users.email`;
   - definición de `sessions.expires_at`;
   - permisos del usuario actual;
   - si la conexión usa TLS;
   - número de sesiones sin `app_id`.
   No debe mostrar datos personales.
2. Migrar la creación de `oauth_sessions` con el esquema de la librería y una comprobación `hasTable`. Pasar a `createDatabaseTable: false`.
3. Admitir `DB_SSL=true` con verificación del certificado y `DB_SSL_CA` opcional, tanto en Knex como en el almacén de sesiones.
4. Entregar el SQL propuesto para dos usuarios: uno de ejecución (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) y otro de migraciones.
5. Entregar un procedimiento de copias: credenciales en un archivo `600`, cifrado, retención, prueba de restauración y exclusión de los datos de `oauth_sessions`.

**Decisiones:** ninguna previa; el usuario ejecuta el script y aplica los permisos. **Compatibilidad:** sin cambios de API.

**Criterios de aceptación**

- [ ] `check-db.js` no contiene sentencias de escritura.
- [ ] La app arranca con un usuario sin permiso `CREATE` cuando la tabla existe.
- [ ] La migración no falla si la tabla ya existe.

**Verificación**

```bash
npm test
grep -nEi "insert|update |delete|alter|drop|create " scripts/check-db.js || echo OK
```

**Riesgos y rollback.** Riesgo: arrancar sin la tabla; ejecutar la migración antes de reiniciar. El `down` **no debe borrar** una tabla que ya existía. Rollback: `createDatabaseTable: true`.

**Prompt sugerido**

> Lee las secciones 4 y SEC-22 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. No te conectes a ninguna BD: prueba con dobles y deja al usuario la ejecución. Devuelve los comandos que debe ejecutar y cómo interpretar cada resultado.

---

<a id="sec-23"></a>
### SEC-23 · Integración continua con controles de seguridad

**Severidad:** Media · **Tamaño:** S · **Depende de:** SEC-03, SEC-04 · **Ola:** 3

**Evidencia [C-código].** No existe `.github/`; no hay pruebas, auditoría ni búsqueda de secretos automáticas. El script de despliegue hace push directo a la rama (`scripts/deploy_update.sh:188`).

**Archivos que puede modificar:** `.github/workflows/ci.yml` (nuevo), `.github/dependabot.yml` (nuevo), `.gitleaks.toml` (nuevo, si hace falta).

**Pasos**

1. Flujo en `pull_request` y en `push` a `main`, con `permissions: contents: read` y sin secretos.
2. Matriz con Node 22 y 24: `npm ci --ignore-scripts`, `node --check` y `npm test`.
3. `npm audit --omit=dev --audit-level=high` como control obligatorio.
4. Búsqueda de secretos en el historial. Excluir solo los valores de ejemplo conocidos, por huella y no por ruta completa.
5. `bash -n` y `shellcheck` sobre `scripts/*.sh`.
6. Fijar cada acción externa por su SHA de commit, comprobado en el repositorio oficial. No usar `pull_request_target`.
7. Dependabot semanal para npm y GitHub Actions, agrupando versiones menores.
8. Recomendar al usuario proteger `main` con revisión y controles obligatorios. Advertirle de que el push directo del script de despliegue sería rechazado y habrá que ajustar el cambio de versión.

**Decisiones:** D17. **Compatibilidad:** no afecta a la API.

**Criterios de aceptación**

- [ ] Los YAML son válidos y los permisos son mínimos.
- [ ] Todas las acciones están fijadas por SHA.
- [ ] Los comandos del flujo pasan en local.

**Verificación**

```bash
npm ci --ignore-scripts && npm test && npm audit --omit=dev --audit-level=high
grep -nE 'uses: .+@' .github/workflows/ci.yml | grep -vE '@[0-9a-f]{40}' && echo "REVISAR" || echo OK
```

**Riesgos y rollback.** Riesgo: un aviso nuevo bloquea cambios ajenos; documentar excepciones con fecha de revisión. Rollback: eliminar el flujo.

**Prompt sugerido**

> Lee las secciones 4 y SEC-23 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` e implementa la ficha. Comprueba cada SHA en el repositorio oficial de la acción. No hagas push. Devuelve la salida local de los comandos y los ajustes que el usuario debe hacer en GitHub.

---

<a id="sec-24"></a>
### SEC-24 · Corregir documentación insegura o desactualizada

**Severidad:** Baja · **Tamaño:** M · **Depende de:** todas las anteriores aplicadas · **Ola:** 10

**Evidencia [C-código]**

- `INTEGRATION_EXAMPLES.md:85,242,485`: llaman a `/auth/verify` sin `unique_id`, que es obligatorio; `:141,315` hacen lo mismo con `/auth/logout`.
- `INTEGRATION_EXAMPLES.md:172,267`: generan `unique_id` con `Date.now()` y `Math.random()`, predecibles.
- `INTEGRATION_EXAMPLES.md:69,299,554`: guardan el bearer token en `localStorage`, accesible para cualquier script de la página.
- `INTEGRATION_EXAMPLES.md:398-414`: el canje en `useEffect` puede ejecutarse dos veces.
- `PRIVACY_FEATURE.md:121-144`: documenta `/admin/apps`, que **no existe** y además aparece sin autenticación. La línea 152 afirma que se registra el nivel de privacidad, y no es así.
- `OAUTH_MULTIPLE_CREDENTIALS.md:265`: describe un respaldo a las credenciales globales que el código no implementa (`src/routes/auth.js:50-53`).
- `INSTALL.md:43,175,258,272`: usuario `root`, PM2 sin `NODE_ENV=production`, contraseña en la línea de comandos y permisos totales.
- `INSTALL.md:175` y `scripts/deploy_update.sh:19` usan nombres de proceso PM2 distintos.
- `DOCUMENTATION.md:240-245`: formato de respuesta de `/renew` distinto del real; `:596-603`: `/auth/failure` devuelve HTML, no JSON.

**Impacto.** Los integradores copian patrones inseguros o que no funcionan.

**Archivos que puede modificar:** todos los `*.md` excepto `PLAN_SEGURIDAD.md`.

**Pasos**

1. Corregir cada punto comprobándolo contra el código final, no contra este plan.
2. Reescribir los ejemplos: `crypto.randomUUID()`, PKCE, un solo canje, `unique_id` y `app_id`. En el backend, el `app_id` esperado debe ser una constante.
3. Recomendar que el backend de la app canjee el token y use una cookie `HttpOnly` propia. Si se mantiene `localStorage`, explicar el riesgo.
4. Eliminar de la URL el token recibido con `history.replaceState`.
5. Crear en `DOCUMENTATION.md` una guía de migración para las apps clientes con todos los cambios de contrato aplicados.
6. Sustituir `/admin/apps` por los scripts reales.
7. Marcar como históricos `IMPLEMENTATION_SUMMARY.md`, `COMPLETED_OAUTH_IMPLEMENTATION.md` y `CHECKLIST.md`, o proponer su eliminación sin borrarlos.

**Decisiones:** ninguna. **Compatibilidad:** no afecta a la API.

**Criterios de aceptación**

- [ ] Todos los endpoints documentados existen en `src/routes/auth.js`.
- [ ] Los ejemplos incluyen los parámetros obligatorios.
- [ ] No quedan `Math.random` ni contraseñas en la línea de comandos.

**Verificación**

```bash
grep -nE "Math\.random|/admin/apps|-pPASSWORD" *.md | grep -v PLAN_SEGURIDAD || echo OK
grep -noE "/auth/[a-z-]+" *.md | grep -v PLAN_SEGURIDAD | sed 's/.*://' | sort -u
grep -nE "router\.(get|post|delete)\(" src/routes/auth.js
```

**Riesgos y rollback.** Riesgo bajo. Rollback: revertir el commit.

**Prompt sugerido**

> Lee las secciones 4 y SEC-24 de `PLAN_SEGURIDAD.md` en `/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general` y actualiza la documentación según el código actual. Escribe en español con ortografía completa. No modifiques código. Devuelve la lista de correcciones y las discrepancias que no puedas resolver.

---

## 7. Plan de ejecución por olas

### Reglas

- Dentro de una ola, las tareas pueden ir en paralelo; las olas son secuenciales.
- Cada tarea se hace en su propia rama y worktree, a partir del resultado integrado de la ola anterior.
- Tras integrar cada rama, ejecutar `npm test` (desde la ola 2) antes de la siguiente.
- `src/routes/auth.js` y `src/services/authService.js` concentran los conflictos: **un solo responsable por ola**, salvo la excepción coordinada de la ola 7.

### Olas

| Ola | Tareas | Modo | Punto de control |
|---|---|---|---|
| 0 | 01 | Secuencial | Publicar en producción antes de seguir |
| 1 | 02, 03, 05, 09, 10 | Paralelo (5) | `check-secrets` en el servidor y prueba de login. Integrar 09 después de 03 |
| 2 | 04 | Secuencial | `npm test` en verde |
| 3 | 06, 11, 16, 18, 23 | Paralelo (5) | Integrar 06 antes que 11; ejecutar `audit-allowed-apps` |
| 4 | 07, 14 | Paralelo (2) | Prueba de canje con cada app cliente |
| 5 | 08, 19 | Paralelo (2) | Avisar a los clientes del nuevo `app_id` |
| 6 | 13, 20 | Paralelo (2) | Confirmar `HOST` y Nginx |
| 7 | 12, 17 | Paralelo (2) | Integrar 12 antes que 17 |
| 8 | 15, 22 | Paralelo (2) | Login real en desarrollo |
| 9 | 21 | Secuencial | Pruebas de aislamiento |
| 10 | 24 | Secuencial | Guía de migración publicada |

### Mapa de archivos compartidos

| Archivo | Ola 1 | Ola 2 | Ola 3 | Ola 4 | Ola 5 | Ola 6 | Ola 7 | Ola 8 | Ola 9 |
|---|---|---|---|---|---|---|---|---|---|
| `src/routes/auth.js` | 10 | | 11 | 07 | 08 | 13 | 12, luego 17 | 15 | 21 |
| `src/services/authService.js` | | | 06 | 07 | 08 | 13 | 17 | 15 | 21 |
| `src/config/config.js` | 02 | | 16 | 14 | 08 | 20 | | | |
| `src/config/passportDynamic.js` | 05 | | 06 | 14 | | | | 15 | |
| `src/config/knexfile.js` | | | 11 | | | | | 22 | |
| `src/app.js` | | 04 | 11 | | | 20 | | 22 | |
| `src/createApp.js` | | 04 | 11 | | 19 | 20 | 12 | | |
| `src/middleware/auth.js` | | | 11 | | | 13 | | | |
| `src/middleware/validation.js` | | | 11 | | | | | 15 | |
| `src/models/Session.js` | | | | | | 13 | | | 21 |
| `src/models/AllowedApp.js` | | | 18 | | | | | 15 | |
| `src/utils/tokenGenerator.js` | | | | 07 | | 13 | | | |
| `scripts/cleanup.js` | | | | 07 | 19 | | 17 | | |
| `package.json` y lockfile | 03 | 04 | 11 | | | | 12 | | |
| `.env.example` | 02 | | 16 | | 08 | 20 | | | |

Las celdas vacías indican que nadie modifica el archivo en esa ola. En cada ola, los helpers de `test/helpers/` solo debe cambiarlos la tarea que edite `routes/auth.js`; las demás crean archivos de prueba propios.

### Migraciones

| Orden | Archivo | Tarea |
|---|---|---|
| 1 | `20261130000008_add_app_id_to_sessions.js` | SEC-01 (existente) |
| 2 | `20261226000009_harden_allowed_apps.js` | SEC-18 |
| 3 | `20261226000010_create_auth_codes_table.js` | SEC-07 |
| 4 | `20261226000011_add_previous_hash_to_sessions.js` | SEC-13 |
| 5 | `20261226000012_add_pkce.js` | SEC-15 |
| 6 | `20261226000013_create_oauth_sessions_table.js` | SEC-22 |

Si cambia el orden de las olas, renombrar las migraciones **antes** de ejecutarlas en cualquier entorno.

### Ejemplo con worktrees

```bash
REPO=/media/debian/Datos_EX4/Trabajo/Greenborn/sso_general
cd "$REPO"
for t in 02 03 05 09 10; do
  git worktree add "../sso_general-sec-$t" -b "security/sec-$t" security/base
done
# Cada subagente trabaja solo en su directorio y ejecuta allí: npm ci --ignore-scripts
# En la ola 1 el lockfile aún no está versionado (lo añade SEC-03): usar npm install --ignore-scripts --no-save
# Al terminar: integrar rama por rama en security/base, probar y retirar el worktree
```

### Cambios que rompen el contrato con las apps clientes

| Tarea | Cambio | Acción de las apps |
|---|---|---|
| 01 | Sin comodines; sesiones antiguas sin `app_id` reciben solo `id` | Registrar URLs exactas; volver a iniciar sesión |
| 02 | Rotar `JWT_SECRET` cierra todas las sesiones | Gestionar el 401 con un nuevo login |
| 07 | Token opaco y de un solo uso | No decodificarlo ni canjearlo dos veces |
| 08, fase 2 | `app_id` obligatorio en `/verify` | Enviarlo como constante del backend |
| 11 | Errores internos: 500 en lugar de 401 | No cerrar la sesión ante un 5xx |
| 12 | Más respuestas 429 | Respetar `Retry-After` |
| 13 | Reutilizar un token ya renovado revoca la sesión | Guardar siempre el token nuevo |
| 15 | PKCE obligatorio cuando se active por app | Enviar reto y verificador |
| 17 | Imagen solo con `full_info=true` | Pedirla explícitamente |

---

## 8. Checklist final de verificación global

### Código

- [ ] `npm ci --ignore-scripts` y `npm test` pasan en Node 22 y 24.
- [ ] `npm audit --omit=dev --audit-level=high` termina sin hallazgos.
- [ ] `npm ls mysql2` muestra una sola versión.
- [ ] `git ls-files` no incluye `.env`, `oauth_credentials.json` ni imágenes de `user_data/`.
- [ ] No quedan secretos por defecto en `src/config/config.js`.
- [ ] No quedan `error.message` en respuestas ni `eval` en scripts.

### Pruebas de ataque, en desarrollo

- [ ] JWT temporal falsificado → rechazado.
- [ ] Token temporal canjeado dos veces → el segundo falla.
- [ ] Token de la app A verificado como app B → 403.
- [ ] Mismo email con otro `google_id` → rechazado.
- [ ] `state` ausente, ajeno o repetido → `INVALID_STATE`.
- [ ] `unique_id` con `&token=` → un único parámetro `token`.
- [ ] Parámetros enviados como objeto → 4xx inmediato.
- [ ] Token renovado y reutilizado → sesión revocada.
- [ ] Logout con JWT vencido → sesión revocada.
- [ ] Google sin respuesta → el servicio responde dentro del límite.

### Producción, a cargo del usuario

- [ ] Commit desplegado identificado, y migraciones aplicadas en orden.
- [ ] `NODE_ENV=production` y `check-secrets` sin problemas.
- [ ] `.env` y `oauth_credentials.json` con permisos `600`.
- [ ] `check-db` revisado: `sql_mode`, zona horaria, permisos y colación.
- [ ] `oauth_sessions` vaciada tras SEC-05.
- [ ] El puerto de Node no es accesible desde fuera.
- [ ] Nginx envía `X-Forwarded-For` y `X-Forwarded-Proto`, y sus logs ocultan los parámetros sensibles.
- [ ] Despliegue con clave SSH, huella verificada y usuario sin privilegios.
- [ ] Copias cifradas y restauración probada.
- [ ] Login, verificación, renovación y logout probados con cada app cliente.
- [ ] Auditoría y respuestas 401, 403, 429 y 500 vigiladas tras cada ola.
