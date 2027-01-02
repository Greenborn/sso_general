# Plan de mejoras: SSO General

- **Fecha:** 2027-01-01
- **Base auditada:** rama `main`, commit `ff12c95`, **más los cambios sin commitear** del árbol de trabajo.
- **Las referencias `archivo:línea` corresponden a ese estado.** Las líneas se moverán: buscar por nombre de función.
- **Relación con `PLAN_SEGURIDAD.md`:** ese plan sigue siendo válido para las tareas de seguridad de mayor alcance, pero su estado está desactualizado. La sección 6 indica qué está hecho y cómo se corresponde con este documento.

## 1. Resumen

Hay **58 puntos**: 0 críticos, 14 altos, 30 medios y 14 bajos. Lo más importante:

1. **El cambio pendiente está incompleto en git** (MEJ-001): el código requiere un modelo y una migración sin trackear.
2. **Los fallos de BD o auditoría llegan mal al cliente** (MEJ-007, MEJ-008): respuestas 401 con texto SQL, o peticiones sin respuesta.
3. **Cambiar `ENCRYPTION_KEY` impediría entrar a los usuarios existentes** (MEJ-015), y el propio servicio obliga a cambiarla si es una clave publicada.
4. **La cuenta se identifica por email** (MEJ-014), no por el identificador estable de Google.
5. **Las sesiones dependen demasiado de Google** (MEJ-016, MEJ-017, MEJ-018): una caída de Google o el logout en una app afectan a todas las sesiones del usuario.
6. **La instalación documentada no produce una app que funcione** (MEJ-023, MEJ-024, MEJ-051).
7. **Los ejemplos de integración fallan con el código actual** (MEJ-050).

### Tabla índice

Los puntos marcados con «U» en la última columna necesitan una decisión del usuario (sección 3).

| ID | Título | Severidad | Archivos | Depende de | Oleada | Decisión |
|---|---|---|---|---|---|---|
| [MEJ-001](#mej-001) | Commitear los cambios pendientes como unidad | Alta | (solo git, 11 archivos) | ninguna | 0 | U1 |
| [MEJ-002](#mej-002) | Hacer que `npm test` ejecute las pruebas existentes | Media | `package.json`, `test/trustedBackend.test.js` | MEJ-001 | 1 | — |
| [MEJ-003](#mej-003) | Separar la creación de la app del arranque | Media | `src/app.js`, `src/createApp.js` | MEJ-002 | 3 | — |
| [MEJ-004](#mej-004) | Evitar peticiones colgadas con parámetros que no son cadenas | Media | `src/middleware/validation.js` | MEJ-002 | 2 | — |
| [MEJ-005](#mej-005) | Aceptar URLs registradas que contienen caracteres codificados | Media | `src/middleware/validation.js` | MEJ-004 | 3 | — |
| [MEJ-006](#mej-006) | Validar el código de error en `/auth/failure` | Baja | `src/routes/auth.js`, `src/utils/errorPage.js` | MEJ-002 | 4 | — |
| [MEJ-007](#mej-007) | No exponer errores internos ni devolverlos como 401 | Alta | `src/routes/auth.js`, `src/middleware/auth.js`, `src/app.js`, `src/utils/errors.js` | MEJ-002 | 2 | — |
| [MEJ-008](#mej-008) | Impedir que un fallo de auditoría bloquee o altere las respuestas | Alta | `src/models/AuditLog.js` | MEJ-002 | 2 | — |
| [MEJ-009](#mej-009) | Mostrar una página útil cuando Google devuelve un error | Media | `src/routes/auth.js`, `src/utils/errorPage.js` | MEJ-006 | 5 | — |
| [MEJ-010](#mej-010) | Admitir perfiles de Google sin foto o sin nombre | Media | `src/config/passportDynamic.js`, `src/services/authService.js` | MEJ-002 | 2 | — |
| [MEJ-011](#mej-011) | Generar un bearer token distinto en cada emisión | Media | `src/utils/tokenGenerator.js` | MEJ-002 | 2 | — |
| [MEJ-012](#mej-012) | Hacer atómica la renovación del bearer token | Media | `src/models/Session.js`, `src/services/authService.js` | MEJ-011 | 6 | — |
| [MEJ-013](#mej-013) | Permitir cerrar sesión con el JWT vencido | Media | `src/routes/auth.js`, `src/services/authService.js` | MEJ-007 | 7 | — |
| [MEJ-014](#mej-014) | Identificar cuentas por `google_id` y exigir email verificado | Alta | `src/services/authService.js`, `src/models/User.js` | MEJ-010 | 3 | U2 |
| [MEJ-015](#mej-015) | Tolerar tokens de Google que no se pueden descifrar | Alta | `src/models/User.js` | MEJ-002 | 2 | — |
| [MEJ-016](#mej-016) | Distinguir una caída de Google de una sesión vencida | Alta | `src/services/googleService.js` | MEJ-002 | 2 | — |
| [MEJ-017](#mej-017) | Evitar que el logout de una app cierre las demás | Alta | `src/services/authService.js` | MEJ-008, MEJ-016 | 4 | — |
| [MEJ-018](#mej-018) | Decidir si la sesión depende del token de Google | Alta | `src/services/authService.js`, `src/services/googleService.js`, `src/config/config.js`, `.env.example` | MEJ-017 | 5 | U3 |
| [MEJ-019](#mej-019) | Informar cuándo vence realmente el bearer token | Media | `src/routes/auth.js`, `src/services/authService.js` | MEJ-007 | 8 | — |
| [MEJ-020](#mej-020) | Unificar `require_reauth` en los errores de sesión | Baja | `src/routes/auth.js`, `src/middleware/auth.js`, `src/utils/errors.js` | MEJ-007 | 6 | U4 |
| [MEJ-021](#mej-021) | Decidir qué hacer con las sesiones de apps desactivadas | Media | `src/services/authService.js`, `src/utils/errors.js` | MEJ-007 | 9 | U5 |
| [MEJ-022](#mej-022) | Aislar las filas de `allowed_apps` con JSON inválido | Media | `src/models/AllowedApp.js` | MEJ-002 | 2 | — |
| [MEJ-023](#mej-023) | Crear apps utilizables desde `add-allowed-app.js` | Alta | `src/models/AllowedApp.js`, `scripts/add-allowed-app.js` | MEJ-022 | 3 | U6 |
| [MEJ-024](#mej-024) | Cargar el `.env` correcto en `knexfile.js` y admitir `test` | Alta | `src/config/knexfile.js` | MEJ-002 | 2 | — |
| [MEJ-025](#mej-025) | Hacer seguro y utilizable el seed | Media | `src/database/seeds/001_allowed_apps.js`, `src/config/knexfile.js` | MEJ-024 | 3 | — |
| [MEJ-026](#mej-026) | Detectar colisiones en `update-app-ids.js` | Baja | `scripts/update-app-ids.js` | MEJ-024 | 3 | — |
| [MEJ-027](#mej-027) | Impedir que `X-Client-IP` active la exención de localhost | Media | `src/middleware/rateLimiter.js` | MEJ-001 | 1 | — |
| [MEJ-028](#mej-028) | Mover `TRUSTED_BACKEND_IPS` a la configuración y validarla | Baja | `src/middleware/rateLimiter.js`, `src/config/config.js`, `.env.example` | MEJ-027 | 2 | — |
| [MEJ-029](#mej-029) | Aplicar límites efectivos y antes de consultar la BD | Media | `src/middleware/rateLimiter.js`, `src/routes/auth.js` | MEJ-007, MEJ-027 | 3 | U7 |
| [MEJ-030](#mej-030) | Hacer alcanzable el límite de `/auth/verify` | Media | `src/middleware/rateLimiter.js`, `src/createApp.js` | MEJ-003, MEJ-029 | 4 | U7 |
| [MEJ-031](#mej-031) | Registrar la IP del usuario cuando llama un backend autorizado | Baja | `src/middleware/validation.js`, `src/middleware/rateLimiter.js` | MEJ-005, MEJ-028 | 5 | U8 |
| [MEJ-032](#mej-032) | Terminar el proceso si no puede abrir el puerto | Media | `src/app.js` | MEJ-003 | 4 | U9 (solo la segunda parte) |
| [MEJ-033](#mej-033) | Comprobar la base de datos en la verificación de salud | Media | `src/createApp.js` | MEJ-003 | 5 | — |
| [MEJ-034](#mej-034) | Separar los orígenes CORS de `BASE_URL` | Media | `src/createApp.js`, `src/app.js`, `src/config/config.js`, `.env.example` | MEJ-003 | 6 | — |
| [MEJ-035](#mej-035) | Actualizar la información que publica `GET /` | Baja | `src/createApp.js` | MEJ-003 | 8 | — |
| [MEJ-036](#mej-036) | Ocultar datos sensibles en el log de accesos | Media | `src/createApp.js` | MEJ-003 | 7 | — |
| [MEJ-037](#mej-037) | Dejar de exigir credenciales globales que no se usan | Media | `src/config/config.js`, `src/app.js`, `.env.example`, `test/config.test.js` | MEJ-034 | 7 | — |
| [MEJ-038](#mej-038) | Validar las variables numéricas de configuración | Baja | `src/config/config.js` | MEJ-037 | 8 | — |
| [MEJ-039](#mej-039) | Corregir variables y comentarios de `.env.example` | Baja | `.env.example` | MEJ-028, MEJ-037 | 8 | — |
| [MEJ-040](#mej-040) | Limitar la descarga y el almacenamiento de fotos de perfil | Media | `src/services/authService.js`, `src/utils/profileImage.js` | MEJ-014 | 10 | — |
| [MEJ-041](#mej-041) | Devolver la imagen base64 solo cuando se pide | Baja | `src/routes/auth.js` | MEJ-040 | 11 | U10 |
| [MEJ-042](#mej-042) | Unificar la forma de `user` en `/auth/status` | Baja | `src/routes/auth.js`, `test/passportSerialize.test.js` | MEJ-007 | 9 | — |
| [MEJ-043](#mej-043) | Validar `--days` e incluir los tokens usados en `cleanup.js` | Media | `scripts/cleanup.js`, `src/models/UsedTemporalToken.js` | MEJ-001 | 1 | — |
| [MEJ-044](#mej-044) | Resolver la contradicción sobre la autenticación SSH | Alta | `scripts/deploy_update.sh`, `scripts/deploy.config.example.json` | ninguna | 0 | U11 |
| [MEJ-045](#mej-045) | Avisar de cambios locales que no se desplegarán | Media | `scripts/deploy_update.sh` | MEJ-002, MEJ-044 | 2 | — |
| [MEJ-046](#mej-046) | Describir correctamente cómo se trata el árbol del servidor | Baja | `scripts/deploy_update.sh` | MEJ-045 | 3 | — |
| [MEJ-047](#mej-047) | Eliminar archivos temporales y copias antiguas del despliegue | Baja | `scripts/deploy_update.sh` | MEJ-046 | 4 | U12 (solo la retención) |
| [MEJ-048](#mej-048) | Retirar código, dependencias y archivos sin uso | Baja | `src/config/passport.js`, `src/utils/tokenGenerator.js`, `src/config/passportDynamic.js`, `src/middleware/auth.js`, `src/routes/auth.js`, `src/services/authService.js`, `src/config/config.js`, `package.json`, `package-lock.json` | MEJ-004, MEJ-018, MEJ-021, MEJ-038, MEJ-039, MEJ-041 | 12 | — |
| [MEJ-049](#mej-049) | Documentar el contrato actual en `DOCUMENTATION.md` | Alta | `DOCUMENTATION.md` | MEJ-001 | 1 | — |
| [MEJ-050](#mej-050) | Corregir los ejemplos de integración | Alta | `INTEGRATION_EXAMPLES.md` | MEJ-001 | 1 | — |
| [MEJ-051](#mej-051) | Corregir la guía de instalación | Alta | `INSTALL.md` | MEJ-001 | 1 | — |
| [MEJ-052](#mej-052) | Actualizar `README.md` | Media | `README.md` | MEJ-001 | 1 | — |
| [MEJ-053](#mej-053) | Corregir `PRIVACY_FEATURE.md` | Media | `PRIVACY_FEATURE.md` | MEJ-001 | 1 | — |
| [MEJ-054](#mej-054) | Corregir las guías de credenciales OAuth | Media | `OAUTH_QUICKSTART.md`, `OAUTH_MULTIPLE_CREDENTIALS.md` | MEJ-001 | 1 | — |
| [MEJ-055](#mej-055) | Corregir el flujo inseguro de `ROADMAP_FACEBOOK.md` | Media | `ROADMAP_FACEBOOK.md` | ninguna | 0 | — |
| [MEJ-056](#mej-056) | Marcar como históricos los resúmenes obsoletos | Baja | `CHECKLIST.md`, `COMPLETED_OAUTH_IMPLEMENTATION.md`, `IMPLEMENTATION_OAUTH_MULTI.md`, `IMPLEMENTATION_SUMMARY.md` | ninguna | 0 | — |
| [MEJ-057](#mej-057) | Actualizar el estado de `PLAN_SEGURIDAD.md` | Media | `PLAN_SEGURIDAD.md` | MEJ-001 | 1 | — |
| [MEJ-058](#mej-058) | Sincronizar la documentación con los cambios de contrato | Media | `DOCUMENTATION.md`, `README.md`, `INSTALL.md`, `INTEGRATION_EXAMPLES.md`, `PRIVACY_FEATURE.md` | MEJ-009, MEJ-013, MEJ-019, MEJ-020, MEJ-023, MEJ-025, MEJ-026, MEJ-030, MEJ-031, MEJ-032, MEJ-033, MEJ-042, MEJ-043, MEJ-048, MEJ-049, MEJ-050, MEJ-051, MEJ-052, MEJ-053 | 13 | — |

## 2. Reglas para los agentes

**Contexto.** Servicio SSO en Node.js (CommonJS, Express 4, Knex, MariaDB). Una app envía al usuario a `GET /auth/google`; tras el login con Google, el SSO lo redirige a la app con un token temporal; la app lo canjea en `POST /auth/login` por un bearer token (un JWT cuyo hash se guarda en `sessions`) y lo comprueba con `GET /auth/verify`.

1. Resolver un solo punto por encargo y modificar solo los archivos indicados, más los de prueba que el punto mencione. Si hace falta otro archivo, detenerse e informar.
2. Comprobar que la evidencia sigue existiendo antes de editar. Si ya no existe, informar.
3. No matar procesos (`kill`, `pkill`, `killall`...) sin permiso del usuario.
4. No ejecutar migraciones, seeds ni scripts que escriban en una BD, salvo que se confirme que es local y desechable. No arrancar `src/app.js` contra otra BD: puede crear tablas.
5. No conectarse a producción ni a Google. `deploy_update.sh` solo con `--dry-run` y el host `ejemplo.invalid`.
6. No mostrar ni copiar valores de `.env`, `oauth_credentials.json` ni `scripts/deploy.config.json`.
7. Hacer commit solo si el encargo lo autoriza. No hacer push ni desplegar.
8. Mantener el estilo: CommonJS, español y respuestas `{ success, message, error }`.
9. Las pruebas nuevas usan `node:test` y dobles de los modelos; `test/loginTemporalToken.test.js` sirve de modelo.
10. Los puntos de código **no editan archivos `.md`**: informan de los cambios de contrato para MEJ-058.
11. Tras MEJ-003, el código de `src/app.js` que citan los puntos posteriores (CORS, logs, `/`, `/health` y límites) estará en `src/createApp.js`.
12. Al terminar, informar de los archivos cambiados, el resultado literal de las pruebas y lo que quede pendiente.

## 3. Decisiones que requieren al usuario

No empezar un punto bloqueado sin la respuesta. Cuando se indica, la decisión afecta solo a una parte.

| Nº | Decisión | Recomendación | Puntos |
|---|---|---|---|
| U1 | ¿Commitear los cambios pendientes? | Sí, en una rama y tras revisar el diff | MEJ-001 |
| U2 | Mismo email con otro `google_id`: ¿rechazar o vincular? | Rechazar y resolver manualmente | MEJ-014 |
| U3 | ¿Debe depender la sesión del token de Google? | No; que la controle el SSO. Contrapartida: revocar el acceso en Google no cierra la sesión del SSO | MEJ-018 |
| U4 | ¿`require_reauth: true` en todos los errores que exigen un login nuevo? | Sí, tras avisar a las apps clientes | MEJ-020 |
| U5 | ¿Cerrar las sesiones existentes al desactivar una app? | Sí | MEJ-021 |
| U6 | `privacy` por defecto en apps nuevas | `id_only` | MEJ-023 |
| U7 | Límites por endpoint y backends que llaman al SSO | Inicio OAuth: 30 cada 15 min; renovar, extender y logout: 30 por minuto; `/verify`: 60 por minuto. Ajustar al tráfico real | MEJ-029, MEJ-030 |
| U8 | ¿Guardar la IP del usuario que informa un backend autorizado? | Sí, si la política de privacidad lo permite | MEJ-031 |
| U9 | ¿Terminar el proceso ante `uncaughtException`? | Sí, con PM2 reiniciando; revisar antes los logs | MEJ-032 |
| U10 | ¿Quitar la imagen base64 de `/login`, `/renew` y `/extend` salvo con `full_info=true`? | Sí, tras comprobar qué apps la usan | MEJ-041 |
| U11 | ¿Eliminar el acceso SSH con contraseña? | Sí: clave SSH y usuario dedicado, no `root` | MEJ-044 |
| U12 | Retención de copias de `.env` y de la BD | Las 5 últimas de `.env` y 30 días de BD | MEJ-047 |

### Acciones operativas a cargo del usuario

- **Secretos locales:** `check-secrets.js`, ejecutado sin variables heredadas del terminal, indica que `JWT_SECRET`, `SESSION_SECRET`, `ENCRYPTION_KEY` y `DB_PASSWORD` del `.env` local son valores publicados en el repositorio. Con ellos, el servicio no arranca. Generar otros con `node scripts/generate-keys.js`.
- **Variables heredadas:** el terminal usado en la auditoría define `SESSION_SECRET` y `ENCRYPTION_KEY` de otro programa, y tienen prioridad sobre `.env`. Comprobarlo antes de ejecutar el servicio en local.
- **Secretos de producción:** ejecutar `check-secrets.js` en el servidor. Si hay que cambiar `ENCRYPTION_KEY`, desplegar antes MEJ-015.
- **Permisos:** `chmod 600 .env oauth_credentials.json`; hoy ambos tienen 644.
- **Activar `LOGIN_UNIQUE_ID_REQUIRED_APPS`:** añadir cada app cuando su frontend ya envíe `unique_id` en `/auth/login`.
- **Avisar a las apps** antes de desplegar los cambios pendientes: el token temporal pasa a ser de un solo uso.

## 4. Oleadas y conflictos

- Los puntos de una misma oleada **pueden hacerse en paralelo**: no comparten archivos ni dependen entre sí.
- Las oleadas son secuenciales. Integrar y ejecutar `npm test` antes de pasar a la siguiente.
- Si una decisión bloquea un punto, también quedan bloqueados los que dependen de él; el resto de la oleada puede seguir. Si el usuario descarta un punto, retirarlo de las dependencias.
- Usar una rama o worktree por punto. Un worktree no contiene `.env` ni `node_modules`: ejecutar allí `npm ci --ignore-scripts`.

| Oleada | Puntos en paralelo |
|---|---|
| 0 | MEJ-001 (U), MEJ-044 (U), MEJ-055, MEJ-056 |
| 1 | MEJ-002, MEJ-027, MEJ-043, MEJ-049, MEJ-050, MEJ-051, MEJ-052, MEJ-053, MEJ-054, MEJ-057 |
| 2 | MEJ-004, MEJ-007, MEJ-008, MEJ-010, MEJ-011, MEJ-015, MEJ-016, MEJ-022, MEJ-024, MEJ-028, MEJ-045 |
| 3 | MEJ-003, MEJ-005, MEJ-014 (U), MEJ-023 (U), MEJ-025, MEJ-026, MEJ-029 (U), MEJ-046 |
| 4 | MEJ-006, MEJ-017, MEJ-030 (U), MEJ-032 (U), MEJ-047 (U) |
| 5 | MEJ-009, MEJ-018 (U), MEJ-031 (U), MEJ-033 |
| 6 | MEJ-012, MEJ-020 (U), MEJ-034 |
| 7 | MEJ-013, MEJ-036, MEJ-037 |
| 8 | MEJ-019, MEJ-035, MEJ-038, MEJ-039 |
| 9 | MEJ-021 (U), MEJ-042 |
| 10 | MEJ-040 |
| 11 | MEJ-041 (U) |
| 12 | MEJ-048 |
| 13 | MEJ-058 |

«(U)»: requiere una decisión del usuario, total o parcial.

### Archivos que tocan varios puntos

Estos puntos **no deben hacerse a la vez**. Entre paréntesis, la oleada.

| Archivo | Puntos, en orden |
|---|---|
| `src/routes/auth.js` | MEJ-007 (2), MEJ-029 (3), MEJ-006 (4), MEJ-009 (5), MEJ-020 (6), MEJ-013 (7), MEJ-019 (8), MEJ-042 (9), MEJ-041 (11), MEJ-048 (12) |
| `src/services/authService.js` | MEJ-010 (2), MEJ-014 (3), MEJ-017 (4), MEJ-018 (5), MEJ-012 (6), MEJ-013 (7), MEJ-019 (8), MEJ-021 (9), MEJ-040 (10), MEJ-048 (12) |
| `src/createApp.js` | MEJ-003 (3), MEJ-030 (4), MEJ-033 (5), MEJ-034 (6), MEJ-036 (7), MEJ-035 (8) |
| `src/config/config.js` | MEJ-028 (2), MEJ-018 (5), MEJ-034 (6), MEJ-037 (7), MEJ-038 (8), MEJ-048 (12) |
| `src/app.js` | MEJ-007 (2), MEJ-003 (3), MEJ-032 (4), MEJ-034 (6), MEJ-037 (7) |
| `.env.example` | MEJ-028 (2), MEJ-018 (5), MEJ-034 (6), MEJ-037 (7), MEJ-039 (8) |
| `src/middleware/rateLimiter.js` | MEJ-027 (1), MEJ-028 (2), MEJ-029 (3), MEJ-030 (4), MEJ-031 (5) |
| `scripts/deploy_update.sh` | MEJ-044 (0), MEJ-045 (2), MEJ-046 (3), MEJ-047 (4) |
| `src/middleware/validation.js` | MEJ-004 (2), MEJ-005 (3), MEJ-031 (5) |
| `src/middleware/auth.js` | MEJ-007 (2), MEJ-020 (6), MEJ-048 (12) |
| `src/utils/errors.js` | MEJ-007 (2), MEJ-020 (6), MEJ-021 (9) |
| `package.json` | MEJ-002 (1), MEJ-048 (12) |
| `src/utils/errorPage.js` | MEJ-006 (4), MEJ-009 (5) |
| `src/config/passportDynamic.js` | MEJ-010 (2), MEJ-048 (12) |
| `src/utils/tokenGenerator.js` | MEJ-011 (2), MEJ-048 (12) |
| `src/models/User.js` | MEJ-015 (2), MEJ-014 (3) |
| `src/services/googleService.js` | MEJ-016 (2), MEJ-018 (5) |
| `src/models/AllowedApp.js` | MEJ-022 (2), MEJ-023 (3) |
| `src/config/knexfile.js` | MEJ-024 (2), MEJ-025 (3) |
| `DOCUMENTATION.md` | MEJ-049 (1), MEJ-058 (13) |
| `INTEGRATION_EXAMPLES.md` | MEJ-050 (1), MEJ-058 (13) |
| `INSTALL.md` | MEJ-051 (1), MEJ-058 (13) |
| `README.md` | MEJ-052 (1), MEJ-058 (13) |
| `PRIVACY_FEATURE.md` | MEJ-053 (1), MEJ-058 (13) |

Algunos puntos amplían un archivo de prueba creado por otro del que dependen. Si dos puntos en paralelo necesitan el mismo archivo de prueba, cada uno debe crear el suyo.

## 5. Puntos

**Estado de la evidencia.** «Verificado» significa que se leyó el código; «reproducido», que además se ejecutó con dobles, sin BD ni red. Las sospechas se marcan como tales.

<a id="mej-001"></a>
### MEJ-001 · Commitear los cambios pendientes como unidad

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** (solo git, 11 archivos)
- **Dependencias:** ninguna · **Oleada:** 0
- **Requiere decisión del usuario:** U1
- **Relacionado:** SEC-01 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `git status` muestra 6 archivos modificados y 5 sin trackear: la migración `20261228000009_create_used_temporal_tokens_table.js`, `src/models/UsedTemporalToken.js` y 3 pruebas.
- `src/services/authService.js:4` ya requiere `UsedTemporalToken`. Si se commitean solo los archivos trackeados, el servicio no arranca (`MODULE_NOT_FOUND`); si falta la migración, todo `POST /auth/login` responde 503.
- `scripts/deploy_update.sh` despliega `origin/<rama>`: hoy estos cambios no llegarían al servidor y el script no avisa (ver MEJ-045).

**Cambio propuesto**

1. Pedir autorización al usuario para commitear. Crear una rama si se está en `main`.
2. Añadir por nombre los 11 archivos; no usar `git add -A`. No incluir `.env`, `oauth_credentials.json` ni `scripts/deploy.config.json`.
3. No hacer push ni desplegar.

**Criterios de aceptación**

- [ ] `git status --short` no muestra ninguno de los 11 archivos.
- [ ] `git show --stat HEAD` incluye la migración 000009 y el modelo.

**Cómo verificarlo:** `node --test` (26 pruebas correctas en la auditoría).

---

<a id="mej-002"></a>
### MEJ-002 · Hacer que `npm test` ejecute las pruebas existentes

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `package.json`, `test/trustedBackend.test.js`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-04 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `package.json`, script `test`: imprime «no test specified» y termina con 1, aunque hay 6 archivos de prueba que pasan con `node --test`.
- `node --test test/` **falla** en Node 24 (`Cannot find module .../test`); hay que usar `node --test` sin ruta.
- `test/trustedBackend.test.js:7-12` carga la configuración real sin fijar `NODE_ENV`. Ejecutada en un directorio sin `.env`, termina con «Variables de entorno requeridas faltantes»: depende del `.env` local.

**Cambio propuesto**

1. Cambiar el script a `node --test`.
2. En `trustedBackend.test.js`, fijar `process.env.NODE_ENV = 'test'` antes del primer `require` del proyecto.

**Criterios de aceptación**

- [ ] `npm test` termina con 0.
- [ ] Las pruebas pasan en un entorno sin `.env` y sin variables del proyecto.

**Cómo verificarlo:** `npm test`; después, desde un directorio vacío: `env -u NODE_ENV node --test <repo>/test/*.test.js`.

---

<a id="mej-003"></a>
### MEJ-003 · Separar la creación de la app del arranque

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/app.js`, `src/createApp.js` (nuevo)
- **Dependencias:** MEJ-002 · **Oleada:** 3
- **Relacionado:** SEC-04 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:11,80-91,181`: importar el módulo conecta a la BD, puede crear `oauth_sessions` y abre el puerto. El orden de middlewares, CORS, 404 y errores no se puede probar.

**Cambio propuesto**

1. Mover la construcción de Express a `createApp({ sessionStore })`, que no conecta ni escucha.
2. Dejar en `app.js` la conexión, el almacén MySQL, los manejadores de proceso y `listen`.
3. Conservar exactamente el orden de middlewares. Añadir `test/createApp.test.js` con `MemoryStore`, usando los dobles de `test/passportSerialize.test.js` como modelo.

**Criterios de aceptación**

- [ ] `require('../src/createApp')` no abre conexiones ni puertos.
- [ ] Las pruebas cubren `/health`, 404 y un origen CORS rechazado.

**Cómo verificarlo:** `npm test && node --check src/app.js`. No arrancar `src/app.js` contra una BD que no sea local y desechable.

---

<a id="mej-004"></a>
### MEJ-004 · Evitar peticiones colgadas con parámetros que no son cadenas

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/middleware/validation.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-11 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/middleware/validation.js:57,63`: `GET /auth/google?unique_id=x&url_redireccion_app[toString]=1` **no recibe respuesta** (reproducido). `decodeURIComponent` falla, y el `catch` vuelve a fallar al mostrar `detail`. Express 4 no captura el rechazo del middleware asíncrono.
- No requiere autenticación: cada petición retiene una conexión hasta el timeout del proxy.

**Cambio propuesto**

1. Exigir que `url_redireccion_app` sea una cadena de hasta 2048 caracteres antes de usarla; si no, responder 400 `INVALID_REDIRECT_URL` sin `detail`.
2. Envolver el cuerpo de `validateOAuthParams` para derivar cualquier excepción a `next(error)`.
3. Quitar el `require('validator')` de la línea 2 y la variable `urlWithoutFragment` (línea 71), que no se usan. La dependencia se retira en MEJ-048.

**Criterios de aceptación**

- [ ] Las variantes objeto y arreglo reciben 400 de inmediato.
- [ ] Una URL registrada sigue iniciando el flujo.

**Cómo verificarlo:** Prueba nueva `test/validation.test.js` con dobles de `AllowedApp`; `npm test`.

---

<a id="mej-005"></a>
### MEJ-005 · Aceptar URLs registradas que contienen caracteres codificados

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/middleware/validation.js`
- **Dependencias:** MEJ-004 · **Oleada:** 3

**Evidencia**

- `src/middleware/validation.js:57`: Express ya decodifica la query y aquí se decodifica otra vez.
- Reproducido: con `https://app/cb?next=%2Fhome` registrada, un cliente que usa `encodeURIComponent` una vez, como recomienda `DOCUMENTATION.md:188`, recibe 403. Solo funciona si codifica dos veces.

**Cambio propuesto**

1. Comparar primero el valor recibido tal cual; solo si no está permitido, probar el valor decodificado. Así se conservan los clientes que codifican dos veces.
2. Guardar en `req.session.oauth_redirect_url` la variante que coincidió.
3. Un `%` mal formado solo es error si el valor literal tampoco está permitido.

**Criterios de aceptación**

- [ ] Con la URL anterior registrada, codificar una o dos veces funciona.
- [ ] Las URLs no registradas siguen dando 403.

**Cómo verificarlo:** Ampliar `test/validation.test.js`; `npm test`.

---

<a id="mej-006"></a>
### MEJ-006 · Validar el código de error en `/auth/failure`

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `src/utils/errorPage.js`
- **Dependencias:** MEJ-002 · **Oleada:** 4
- **Relacionado:** SEC-11 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/routes/auth.js:734`: `?error[toString]=1` produce un 500 con el mensaje interno (reproducido).
- `src/routes/auth.js:735`: `FAILURE_MESSAGES[error]` también encuentra propiedades heredadas, como `constructor`, y muestra un título vacío o `undefined`.
- El texto recibido se muestra como código aunque sea desconocido. Está escapado (no es XSS), pero permite insertar mensajes falsos.
- `src/utils/errorPage.js:197`: `MISSING_PARAMS` no lo emite ninguna ruta.

**Cambio propuesto**

1. Aceptar solo cadenas que sean propiedad propia de `FAILURE_MESSAGES` (`Object.hasOwn`); en otro caso, usar `UNKNOWN_ERROR`.
2. Eliminar `MISSING_PARAMS`.

**Criterios de aceptación**

- [ ] Objeto, `constructor` y texto libre muestran `UNKNOWN_ERROR` con estado 401.
- [ ] Los códigos conocidos no cambian.

**Cómo verificarlo:** Prueba nueva `test/failurePage.test.js`; `npm test`.

---

<a id="mej-007"></a>
### MEJ-007 · No exponer errores internos ni devolverlos como 401

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `src/middleware/auth.js`, `src/app.js`, `src/utils/errors.js` (nuevo)
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-11 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/routes/auth.js:251-252,333-334,410-411,509-510,590,628,725` y `src/middleware/auth.js:114` devuelven `error.message`.
- Knex antepone la consulta **con sus valores** al mensaje. Reproducido con dobles: un fallo de BD en `POST /auth/login` respondió 401 con el `INSERT` en el campo `error`.
- `src/app.js:174`: el manejador global también devuelve `error.message` en los 500.
- Al llegar como 401, un fallo temporal de la BD hace que los clientes cierren la sesión del usuario.

**Cambio propuesto**

1. Definir en `errors.js` los códigos públicos con su estado y mensaje, respetando los actuales (incluidos `LOGIN_UNAVAILABLE` 503 y `MISSING_UNIQUE_ID` 400).
2. Convertir todo error no listado en 500 `INTERNAL_ERROR`, con un identificador aleatorio que también se registre en el log.
3. Sustituir las cadenas `if/else` de mensajes. En `app.js`, no devolver el mensaje cuando el estado sea 500 o superior.

**Criterios de aceptación**

- [ ] Un error con texto SQL no aparece en ninguna respuesta y el estado es 500.
- [ ] Los códigos documentados en `DOCUMENTATION.md` conservan estado y `require_reauth`.

**Cómo verificarlo:** Prueba nueva `test/errors.test.js`; `grep -nE "error: (error\.message|errorCode)" src/routes/auth.js src/middleware/auth.js` sin resultados.

---

<a id="mej-008"></a>
### MEJ-008 · Impedir que un fallo de auditoría bloquee o altere las respuestas

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/models/AuditLog.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-11 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/routes/auth.js:193`: si falla `AuditLog.logAuthError` dentro del `catch` del callback, la petición **queda sin respuesta** (reproducido).
- `src/services/authService.js:172`: en el `catch` del login, el fallo de auditoría reemplaza el error original. Reproducido: con la BD caída al consumir el token, el cliente recibe 401 con SQL en lugar del 503 `LOGIN_UNAVAILABLE` previsto.
- `src/services/authService.js:139`: un fallo al auditar un login correcto deja el token temporal consumido y la sesión creada, pero el usuario recibe un error.

**Cambio propuesto**

1. En `AuditLog.create`, capturar el error, registrar solo `error.code || error.name` y devolver `null`.

**Criterios de aceptación**

- [ ] Con la auditoría caída, el login correcto responde 200 y el callback redirige.
- [ ] Si falla el registro del token usado, el cliente recibe 503 `LOGIN_UNAVAILABLE`.

**Cómo verificarlo:** Prueba nueva `test/auditFailure.test.js`; `npm test`.

---

<a id="mej-009"></a>
### MEJ-009 · Mostrar una página útil cuando Google devuelve un error

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `src/utils/errorPage.js`
- **Dependencias:** MEJ-006 · **Oleada:** 5

**Evidencia**

- `src/routes/auth.js:139-142`: los errores de la estrategia pasan a `next(err)`, no al `catch`. Reproducido: `?error=server_error` muestra al usuario un JSON 500 con el texto recibido.
- Cancelar el consentimiento (`access_denied`) redirige a `/auth/failure` **sin código**, así que se muestra `UNKNOWN_ERROR`.
- `OAUTH_CALLBACK_ERROR`, definido para este caso en `errorPage.js`, casi nunca llega a usarse.

**Cambio propuesto**

1. Usar el callback propio de `passport.authenticate`: error → `OAUTH_CALLBACK_ERROR`; sin usuario → `ACCESS_DENIED` (código nuevo) o `AUTH_ERROR`; con usuario → `req.logIn` y continuar.
2. Mantener la regeneración de sesión y `req.oauthFlow`.
3. Añadir `ACCESS_DENIED` a `FAILURE_MESSAGES`.

**Criterios de aceptación**

- [ ] Ambos casos terminan en la página HTML con su código.
- [ ] El login correcto y la validación de `state` no cambian.

**Cómo verificarlo:** Prueba nueva `test/callbackErrors.test.js`, simulando Google como en `test/passportSerialize.test.js`.

---

<a id="mej-010"></a>
### MEJ-010 · Admitir perfiles de Google sin foto o sin nombre

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/config/passportDynamic.js`, `src/services/authService.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-06 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/config/passportDynamic.js:36`: `profile.photos[0].value` lanza una excepción si no hay foto. Reproducido: el callback responde 500.
- `src/services/authService.js:35`: `profile.photos[0]?.value` falla igual cuando `photos` no existe; las líneas 33-34 suponen que existe `profile.name`.
- `users.name` es `NOT NULL` (`20251008000001_create_users_table.js:9`): un perfil sin nombre haría fallar el `INSERT`.

**Cambio propuesto**

1. Usar acceso opcional (`profile.photos?.[0]?.value`, `profile.name?.givenName`) y el email como nombre de respaldo.
2. Si no hay email, terminar con un error controlado.

**Criterios de aceptación**

- [ ] Un perfil sin foto ni nombre completa el login.
- [ ] Un perfil completo guarda los mismos datos que hoy.

**Cómo verificarlo:** Prueba nueva `test/minimalProfile.test.js`; `npm test`.

---

<a id="mej-011"></a>
### MEJ-011 · Generar un bearer token distinto en cada emisión

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/utils/tokenGenerator.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-13 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/utils/tokenGenerator.js:25-30`: el cambio pendiente añadió `jti` al token temporal, pero no al bearer.
- Reproducido: dos logins del mismo usuario en el mismo segundo generan el mismo JWT. El segundo choca con el índice único `bearer_token_hash`, responde 401 y además **pierde su token temporal**, que ya es de un solo uso.
- `/auth/renew` en el mismo segundo que el login devuelve un token idéntico al anterior.

**Cambio propuesto**

1. Añadir `jti: crypto.randomUUID()` en `generateBearerToken`.

**Criterios de aceptación**

- [ ] Dos emisiones seguidas con el mismo payload son distintas.
- [ ] Los tokens sin `jti` ya emitidos siguen siendo válidos.

**Cómo verificarlo:** Prueba nueva `test/bearerToken.test.js`; `npm test`.

---

<a id="mej-012"></a>
### MEJ-012 · Hacer atómica la renovación del bearer token

- **Severidad:** Media
- **Estado:** Verificado en el código; la concurrencia no se ejecutó
- **Archivos:** `src/models/Session.js`, `src/services/authService.js`
- **Dependencias:** MEJ-011 · **Oleada:** 6
- **Relacionado:** SEC-13 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/models/Session.js:97-99`: `renew` actualiza filtrando solo por `id`. Dos renovaciones simultáneas con el mismo token pueden responder 200, y solo sirve el último token.
- El mismo `UPDATE` no comprueba `revoked`: una renovación concurrente con un logout responde 200 con un token inservible.

**Cambio propuesto**

1. Filtrar por `id`, hash anterior y `revoked = false`; devolver `null` si no se actualizó ninguna fila.
2. En `renewToken`, responder `SESSION_NOT_FOUND` en ese caso. Pasar el hash anterior desde `authService.js:377`.
3. Quitar `oldSessionId` de la auditoría (línea 382): siempre es igual a `sessionId`.

**Criterios de aceptación**

- [ ] De dos renovaciones simultáneas, solo una responde 200.
- [ ] Una sesión revocada no se renueva.

**Cómo verificarlo:** Prueba nueva `test/renewConcurrency.test.js` con un doble en memoria. La atomicidad real requiere una MariaDB local y desechable.

---

<a id="mej-013"></a>
### MEJ-013 · Permitir cerrar sesión con el JWT vencido

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `src/services/authService.js`
- **Dependencias:** MEJ-007 · **Oleada:** 7
- **Relacionado:** SEC-13 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/routes/auth.js:544`: `/auth/logout` usa `verifyBearerToken`, que rechaza un JWT vencido. En cambio, `/auth/renew` lo acepta (`authService.js:324`).
- Resultado: un usuario no puede cerrar una sesión que todavía se puede renovar.
- `src/routes/auth.js:547`: `unique_id` solo se acepta en la query, mientras que `/renew` y `/extend` lo reciben en el cuerpo.

**Cambio propuesto**

1. Verificar la firma ignorando la expiración, buscar la sesión con `Session.findByTokenHashAll` y comprobar usuario y `unique_id`.
2. Aceptar `unique_id` en el cuerpo y mantener la query por compatibilidad.

**Criterios de aceptación**

- [ ] JWT vencido con firma válida → 200 y sesión revocada.
- [ ] Firma inválida → 401; `unique_id` distinto → 401 sin revocar.

**Cómo verificarlo:** Prueba nueva `test/logout.test.js`; `npm test`.

---

<a id="mej-014"></a>
### MEJ-014 · Identificar cuentas por `google_id` y exigir email verificado

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/services/authService.js`, `src/models/User.js`
- **Dependencias:** MEJ-010 · **Oleada:** 3
- **Requiere decisión del usuario:** U2
- **Relacionado:** SEC-06 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/authService.js:26-27`: la cuenta se busca por email, sin comprobar `google_id` ni `emails[0].verified`.
- `src/models/User.js:85-94`: `update` no compara ni actualiza `google_id`, así que la discrepancia no se detecta. `findByGoogleId` (línea 44) existe y no se usa.
- Impacto: si un email cambia de dueño, el nuevo titular entra en la cuenta anterior. Si el usuario cambia su email en Google, el `INSERT` choca con `google_id` único y pierde el acceso.
- No se comprueba `is_active` en el callback: un usuario inactivo recibe un token temporal y queda un `LOGIN` correcto en la auditoría.

**Cambio propuesto**

1. Buscar por `google_id`. Si el email cambió y está libre, actualizarlo.
2. Si el email pertenece a otro `google_id`, aplicar la decisión U2.
3. Rechazar emails no verificados y usuarios inactivos **antes** de escribir en la BD o descargar la foto.

**Criterios de aceptación**

- [ ] Mismo `google_id` con email nuevo conserva `users.id`.
- [ ] Mismo email con otro `google_id` no modifica `users`.
- [ ] Email no verificado o usuario inactivo: sin escrituras ni token.

**Cómo verificarlo:** Prueba nueva `test/identity.test.js`; `npm test`.

---

<a id="mej-015"></a>
### MEJ-015 · Tolerar tokens de Google que no se pueden descifrar

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/models/User.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-16 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/models/User.js:13-18,31-36,49-54`: cada lectura de usuario descifra sus tokens y la excepción se propaga. Reproducido: con otra clave, `findByEmail` lanza `ERR_OSSL_BAD_DECRYPT`.
- `src/config/config.js:127-135` y `scripts/check-secrets.js` obligan a cambiar una `ENCRYPTION_KEY` publicada. Al cambiarla, los usuarios con tokens guardados **no podrían iniciar sesión**, ni siquiera pasando de nuevo por Google.

**Cambio propuesto**

1. Reunir el descifrado repetido en una función. Ante un fallo, registrar solo el `id` y el código, y devolver `null` en ese campo.
2. No cambiar el algoritmo ni el formato en este punto.

**Criterios de aceptación**

- [ ] Un usuario con tokens ilegibles puede volver a iniciar sesión y sus tokens se reemplazan.
- [ ] Con la clave correcta, el resultado no cambia.

**Cómo verificarlo:** Prueba nueva `test/userDecrypt.test.js` con dos claves generadas en la prueba.

---

<a id="mej-016"></a>
### MEJ-016 · Distinguir una caída de Google de una sesión vencida

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/services/googleService.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-14 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/googleService.js:17,80`: las llamadas de `axios` no tienen `timeout`; `/verify`, `/renew`, `/extend` y `/logout` esperan a Google.
- `src/services/googleService.js:87-90`: cualquier fallo de red, 429 o 5xx devuelve `false`, y el usuario recibe `GOOGLE_SESSION_EXPIRED` con `require_reauth: true`.

**Cambio propuesto**

1. Aplicar `timeout` de 3 s a ambas llamadas.
2. Tratar como sesión vencida solo un 4xx distinto de 429.
3. Ante un resultado indeterminado, aceptar la última validación correcta en memoria si tiene menos de 10 minutos; sin ella, conservar el código actual y registrar el motivo real. Limitar el tamaño de esa caché.

**Criterios de aceptación**

- [ ] Con Google sin responder, la comprobación termina en menos de 4 s.
- [ ] Un 503 con validación reciente no expulsa al usuario; un 400 sí.

**Cómo verificarlo:** Prueba nueva `test/googleService.test.js` con `axios` simulado; nunca llamar a Google.

---

<a id="mej-017"></a>
### MEJ-017 · Evitar que el logout de una app cierre las demás

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/services/authService.js`
- **Dependencias:** MEJ-008, MEJ-016 · **Oleada:** 4
- **Relacionado:** SEC-14 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/authService.js:556`: el logout revoca los tokens de Google del usuario, que son únicos para todas sus apps (`src/models/User.js:99-104`).
- Después, `/verify`, `/renew` y `/extend` de sus otras sesiones responden `GOOGLE_SESSION_EXPIRED` (`authService.js:258-268`).

**Cambio propuesto**

1. Tras revocar la sesión actual, llamar a `GoogleService.revokeUserTokens` solo si `Session.countActiveByUserId(user.id)` es 0.
2. Convertir el recuento con `Number()`.
3. Registrar en la auditoría el `unique_id` de la sesión: `logLogout` recibe hoy `null` (línea 559).

**Criterios de aceptación**

- [ ] Con otra sesión activa no se llama a Google.
- [ ] Al cerrar la última sesión sí se revocan los tokens.

**Cómo verificarlo:** Prueba nueva `test/logoutGoogle.test.js`; `npm test`.

---

<a id="mej-018"></a>
### MEJ-018 · Decidir si la sesión depende del token de Google

- **Severidad:** Alta
- **Estado:** Dependencia verificada; efecto real sin confirmar
- **Archivos:** `src/services/authService.js`, `src/services/googleService.js`, `src/config/config.js`, `.env.example`
- **Dependencias:** MEJ-017 · **Oleada:** 5
- **Requiere decisión del usuario:** U3
- **Relacionado:** SEC-14 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/authService.js:258,357,453`: cada verificación, renovación o extensión exige un token de acceso de Google vigente.
- El token de refresco se pide y se guarda (`passportDynamic.js:25`), pero ningún código lo usa.
- **Sospecha:** los tokens de acceso de Google suelen durar cerca de una hora, por lo que las sesiones fallarían mucho antes de las 24 horas de `BEARER_TOKEN_EXPIRY` y de los 30 días de `SESSION_MAX_LIFETIME`. Confirmar con los registros `AUTHORIZE` con `NO_GOOGLE_SESSION` en `audit_logs`.

**Cambio propuesto**

1. No empezar sin la decisión U3.
2. **Opción A (recomendada):** variable `REQUIRE_GOOGLE_SESSION`; con `false`, la sesión depende solo del SSO.
3. **Opción B:** implementar el refresco. Exige guardar qué `client_id` emitió el token, con una migración; dividirlo en puntos nuevos.

**Criterios de aceptación**

- [ ] Opción A: con `false`, `/verify` no llama a Google y respeta los límites del SSO; con `true`, el comportamiento no cambia.

**Cómo verificarlo:** Prueba nueva `test/googleSessionPolicy.test.js`; `npm test`.

---

<a id="mej-019"></a>
### MEJ-019 · Informar cuándo vence realmente el bearer token

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `src/services/authService.js`
- **Dependencias:** MEJ-007 · **Oleada:** 8
- **Relacionado:** SEC-13 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/authService.js:271-272,297-302`: `/verify` extiende `sessions.expires_at` y lo devuelve con `extended: true`, pero el `exp` del JWT no cambia.
- El token deja de funcionar a las 24 horas de emitido aunque la respuesta anuncie una fecha posterior; desde entonces solo sirve `/renew`. `/extend` tiene el mismo efecto.

**Cambio propuesto**

1. Añadir `token_expires_at`, tomado del `exp` del JWT, a las respuestas de `/login`, `/verify`, `/renew` y `/extend`.
2. Conservar `expires_at` sin cambios de significado.

**Criterios de aceptación**

- [ ] En `/verify`, `token_expires_at` coincide con el `exp` del token enviado.
- [ ] Ningún campo existente cambia.

**Cómo verificarlo:** Prueba nueva `test/tokenExpiry.test.js`; `npm test`.

---

<a id="mej-020"></a>
### MEJ-020 · Unificar `require_reauth` en los errores de sesión

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `src/middleware/auth.js`, `src/utils/errors.js`
- **Dependencias:** MEJ-007 · **Oleada:** 6
- **Requiere decisión del usuario:** U4

**Evidencia**

- `src/routes/auth.js:354,432,531`: `require_reauth` solo es `true` con `GOOGLE_SESSION_EXPIRED`.
- `SESSION_EXPIRED` dice «debe autenticarse nuevamente» pero envía `require_reauth: false`. Los clientes que siguen `INTEGRATION_EXAMPLES.md:94,250` no fuerzan el login.
- En `src/middleware/auth.js`, unos errores incluyen el campo y otros no.

**Cambio propuesto**

1. Según la decisión U4, devolver `true` en `SESSION_EXPIRED`, `SESSION_NOT_FOUND` y `USER_NOT_FOUND`.
2. Mantener `false` en `TOKEN_EXPIRED`, que se resuelve con `/renew`.

**Criterios de aceptación**

- [ ] Una tabla de pruebas cubre cada código y su `require_reauth`.

**Cómo verificarlo:** Prueba nueva `test/requireReauth.test.js`; `npm test`.

---

<a id="mej-021"></a>
### MEJ-021 · Decidir qué hacer con las sesiones de apps desactivadas

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/services/authService.js`, `src/utils/errors.js`
- **Dependencias:** MEJ-007 · **Oleada:** 9
- **Requiere decisión del usuario:** U5
- **Relacionado:** SEC-08 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/authService.js:225-302`: `/verify` no comprueba si la app de la sesión sigue activa. Desactivarla (`is_active = 0`) impide logins nuevos, pero las sesiones existentes siguen siendo válidas y renovables; solo se reducen los datos devueltos (línea 603).

**Cambio propuesto**

1. Según la decisión U5, rechazar con 401 `APP_INACTIVE` en `/verify`, `/renew` y `/extend` si la app existe y está inactiva. Añadir el código en `src/utils/errors.js`.
2. No rechazar sesiones antiguas sin `app_id`. No tratar un error de consulta como app inactiva.

**Criterios de aceptación**

- [ ] App activa → 200; inactiva → `APP_INACTIVE` sin extender la sesión; sin `app_id` → igual que hoy.

**Cómo verificarlo:** Prueba nueva `test/inactiveApp.test.js`; `npm test`.

---

<a id="mej-022"></a>
### MEJ-022 · Aislar las filas de `allowed_apps` con JSON inválido

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/models/AllowedApp.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2
- **Relacionado:** SEC-18 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/models/AllowedApp.js:13-24,36-47`: el `try` envuelve todo el recorrido. Reproducido: una fila con JSON inválido situada antes que la correcta hace que una URL válida se rechace. Un solo error de carga manual puede impedir el login en otras apps.

**Cambio propuesto**

1. Interpretar el JSON por fila: registrar el `id` de la fila inválida y seguir con las demás.
2. Usar la misma función en `findByName`, `findAllActive`, `findById` y `findByAppId`.

**Criterios de aceptación**

- [ ] Con una fila inválida en cualquier posición, las demás apps funcionan.
- [ ] Un error de consulta sigue denegando el acceso.

**Cómo verificarlo:** Prueba nueva `test/allowedAppRows.test.js`; `npm test`.

---

<a id="mej-023"></a>
### MEJ-023 · Crear apps utilizables desde `add-allowed-app.js`

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/models/AllowedApp.js`, `scripts/add-allowed-app.js`
- **Dependencias:** MEJ-022 · **Oleada:** 3
- **Requiere decisión del usuario:** U6
- **Relacionado:** SEC-18 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/models/AllowedApp.js:110-114` y `scripts/add-allowed-app.js:58-61`: se crea la app sin `app_id` ni `privacy`, y el modelo descarta esos campos aunque se le pasen (reproducido).
- Sin `app_id`, `/auth/google` termina en `APP_ID_NOT_FOUND`: la instalación con el script (`INSTALL.md:108`) no funciona.
- `privacy` nulo entrega **todos** los datos del usuario (`authService.js:603`), sin que el script lo advierta.

**Cambio propuesto**

1. Exigir `--app-id` (`/^[a-z0-9_]{3,64}$/`) y aceptar `--privacy=all_info|id_only`; si se omite, aplicar la decisión U6.
2. Guardar ambos campos en `AllowedApp.create` y rechazar otros valores de `privacy`.
3. Recordar al final que hay que añadir las credenciales de ese `app_id` en `oauth_credentials.json` y reiniciar.

**Criterios de aceptación**

- [ ] Una app creada con el script tiene `app_id` y `privacy` explícito.
- [ ] Sin `--app-id`, el script falla sin escribir.

**Cómo verificarlo:** Prueba nueva `test/addAllowedApp.test.js` sobre el modelo con dobles. No ejecutar el script contra una BD real.

---

<a id="mej-024"></a>
### MEJ-024 · Cargar el `.env` correcto en `knexfile.js` y admitir `test`

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `src/config/knexfile.js`
- **Dependencias:** MEJ-002 · **Oleada:** 2

**Evidencia**

- `src/config/knexfile.js:1`: la ruta `../../.env` es relativa al directorio de trabajo. Funciona con la CLI de Knex, que cambia de directorio, pero desde la raíz apunta a **dos niveles por encima del repositorio** y podría cargar un `.env` ajeno.
- `src/config/database.js:2-3` carga `knexfile` antes que `config`. Reproducido: al requerir `knexfile` desde la raíz sin otra carga previa, la conexión queda con usuario `root` y contraseña vacía; en producción, con el usuario sin definir.
- Por eso `scripts/update-app-ids.js`, que no carga `dotenv` antes, no usa las credenciales del proyecto. `app.js` no se ve afectado porque carga `config` primero.
- `config.js:9` acepta `NODE_ENV=test`, pero `knexfile.js` no define ese entorno: `knex(undefined)` falla (reproducido).

**Cambio propuesto**

1. Usar `path.resolve(__dirname, '../../.env')`.
2. Añadir la configuración `test`, sin reutilizar los datos de conexión de desarrollo ni de producción.

**Criterios de aceptación**

- [ ] Requerir `knexfile` desde cualquier directorio obtiene los mismos valores.
- [ ] `migrate:latest` resuelve la misma configuración que antes (comprobar sin conectar).

**Cómo verificarlo:** Prueba nueva `test/knexfile.test.js` en un proceso hijo, sin imprimir valores ni conectar.

---

<a id="mej-025"></a>
### MEJ-025 · Hacer seguro y utilizable el seed

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/database/seeds/001_allowed_apps.js`, `src/config/knexfile.js`
- **Dependencias:** MEJ-024 · **Oleada:** 3
- **Relacionado:** SEC-18 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/database/seeds/001_allowed_apps.js:7`: borra **todas** las apps, sin comprobar el entorno.
- Las líneas 11-22 insertan una app sin `app_id`, que no puede iniciar sesión, y sus URLs no coinciden con las de la documentación (`/#/login-redirect`).
- `knexfile.js` no define `seeds.directory`: Knex buscaría en `src/config/seeds`, que no existe. Hoy no se ejecuta por accidente, pero tampoco sirve.

**Cambio propuesto**

1. Rechazar la ejecución con `NODE_ENV=production`.
2. Sustituir el borrado por una inserción solo si no existe ese `app_id`.
3. Añadir `app_id`, `privacy` y las URLs documentadas. Definir `seeds.directory` solo en `development`.

**Criterios de aceptación**

- [ ] En producción falla sin consultar la BD.
- [ ] Ejecutarlo dos veces no duplica ni borra filas.

**Cómo verificarlo:** Prueba nueva `test/seed.test.js` con un doble de Knex. No ejecutar contra una BD real.

---

<a id="mej-026"></a>
### MEJ-026 · Detectar colisiones en `update-app-ids.js`

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `scripts/update-app-ids.js`
- **Dependencias:** MEJ-024 · **Oleada:** 3
- **Relacionado:** SEC-18 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `scripts/update-app-ids.js:19-30`: dos nombres parecidos generan el mismo `app_id`. La columna es única, así que el script se detiene a mitad, con parte de las filas ya actualizadas.
- Un nombre sin letras latinas ni números genera un `app_id` vacío.
- El nombre `MisMascotas` genera `mismascotas`, pero la documentación usa `busquedas_pet_app`: las credenciales no coincidirían.

**Cambio propuesto**

1. Calcular y validar todos los valores antes de escribir; aplicar los cambios en una transacción.
2. Mostrar los cambios por defecto y escribir solo con `--apply`. Advertir de que el `app_id` debe coincidir con `oauth_credentials.json`.

**Criterios de aceptación**

- [ ] Con una colisión no se modifica ninguna fila.
- [ ] Sin `--apply` no se escribe.

**Cómo verificarlo:** Separar el cálculo en una función y probarla en `test/updateAppIds.test.js`.

---

<a id="mej-027"></a>
### MEJ-027 · Impedir que `X-Client-IP` active la exención de localhost

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/middleware/rateLimiter.js`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-12 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/middleware/rateLimiter.js:24`, cambio pendiente: la exención se evalúa sobre `limitIp(req)`, que puede venir de `X-Client-IP`.
- Reproducido: con un backend autorizado que envía `X-Client-IP: 127.0.0.1` o `::1`, la petición **no tiene límite**. Si ese backend reenvía una cabecera que controla el usuario, este puede evitar el límite.

**Cambio propuesto**

1. Evaluar `isLocalhost` sobre la IP de origen (`req.ip || req.socket.remoteAddress`).
2. Ignorar `X-Client-IP` si es loopback, normalizar `::ffff:` y contar por la IP de origen en ese caso.

**Criterios de aceptación**

- [ ] Un backend autorizado que envía una IP loopback consume cupo.
- [ ] Las llamadas internas directas siguen exentas, y el conteo por usuario no cambia.

**Cómo verificarlo:** Prueba nueva `test/clientIpLoopback.test.js`; `npm test`.

---

<a id="mej-028"></a>
### MEJ-028 · Mover `TRUSTED_BACKEND_IPS` a la configuración y validarla

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/middleware/rateLimiter.js`, `src/config/config.js`, `.env.example`
- **Dependencias:** MEJ-027 · **Oleada:** 2
- **Relacionado:** SEC-12 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/middleware/rateLimiter.js:10-12` lee `process.env` directamente; el resto de límites está en `config.rateLimit`.
- Un valor mal escrito o en formato CIDR se acepta en silencio y nunca coincide.
- `.env.example:111-113`: la variable quedó al final, dentro de «NOTAS IMPORTANTES», y no en la sección de rate limiting.

**Cambio propuesto**

1. Crear `config.rateLimit.trustedBackendIps`, validar cada valor con `net.isIP` y avisar de los inválidos.
2. Mover la variable a su sección en `.env.example`, con un ejemplo e indicando que no admite CIDR.

**Criterios de aceptación**

- [ ] Un valor inválido genera un aviso y se ignora.
- [ ] `test/trustedBackend.test.js` sigue pasando.

**Cómo verificarlo:** `npm test`.

---

<a id="mej-029"></a>
### MEJ-029 · Aplicar límites efectivos y antes de consultar la BD

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/middleware/rateLimiter.js`, `src/routes/auth.js`
- **Dependencias:** MEJ-007, MEJ-027 · **Oleada:** 3
- **Requiere decisión del usuario:** U7
- **Relacionado:** SEC-12 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/middleware/rateLimiter.js:95`: `skipSuccessfulRequests` descuenta toda respuesta menor que 400. Reproducido: tras 12 peticiones a `/auth/google`, que responden 302, quedaban 9 de 10 intentos. Cada una crea una sesión en la BD.
- `src/routes/auth.js:42-43,291-292`: `authLimiter` y `verifyLimiter` actúan después de consultar la BD.
- `/renew`, `/extend`, `/logout` y `/sessions` solo tienen el límite general.

**Cambio propuesto**

1. Crear un limitador para el inicio OAuth que cuente todas las respuestas y otro para renovación, extensión y logout.
2. Colocar cada limitador antes de cualquier acceso a la BD.
3. Usar los valores de la decisión U7 y conservar los códigos de error actuales.

**Criterios de aceptación**

- [ ] Repetir `/auth/google` termina en 429.
- [ ] Con el límite superado no se llama a ningún modelo.

**Cómo verificarlo:** Prueba nueva `test/rateLimits.test.js`; `npm test`.

---

<a id="mej-030"></a>
### MEJ-030 · Hacer alcanzable el límite de `/auth/verify`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/middleware/rateLimiter.js`, `src/createApp.js`
- **Dependencias:** MEJ-003, MEJ-029 · **Oleada:** 4
- **Requiere decisión del usuario:** U7
- **Relacionado:** SEC-12 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:98-100`: el límite general, de 100 peticiones cada 15 minutos por IP, también cuenta `/auth/verify`.
- El límite propio de 60 por minuto (`rateLimiter.js:103-105`), documentado en `INSTALL.md:221`, es inalcanzable de forma sostenida. Un backend no incluido en `TRUSTED_BACKEND_IPS` puede agotar el cupo de todos sus usuarios.
- `ENABLE_RATE_LIMIT` y `DISABLE_RATE_LIMIT` se solapan: en desarrollo, `DISABLE_RATE_LIMIT=false` no activa el límite general.

**Cambio propuesto**

1. Excluir `/auth/verify` del límite general.
2. Usar solo `DISABLE_RATE_LIMIT`, con efecto únicamente en desarrollo, y retirar `ENABLE_RATE_LIMIT`.
3. Aplicar el límite general antes de cargar la sesión.

**Criterios de aceptación**

- [ ] 101 verificaciones repartidas en 15 minutos no producen `RATE_LIMIT_EXCEEDED`.
- [ ] Más de 60 en un minuto producen `VERIFY_RATE_LIMIT_EXCEEDED`.

**Cómo verificarlo:** Ampliar `test/rateLimits.test.js`; `npm test`.

---

<a id="mej-031"></a>
### MEJ-031 · Registrar la IP del usuario cuando llama un backend autorizado

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/middleware/validation.js`, `src/middleware/rateLimiter.js`
- **Dependencias:** MEJ-005, MEJ-028 · **Oleada:** 5
- **Requiere decisión del usuario:** U8

**Evidencia**

- `src/middleware/validation.js:113`: `req.clientIp` ignora `X-Client-IP`. El límite se cuenta por usuario, pero `sessions.ip_address` y `audit_logs` guardan la IP del backend.
- `/extend` y `/renew` también sobrescriben con ella la IP original de la sesión (`authService.js:377,464`).

**Cambio propuesto**

1. Según la decisión U8, compartir la función que obtiene la IP y usarla en `extractRequestInfo`.

**Criterios de aceptación**

- [ ] Con un backend autorizado se guarda la IP del usuario; con cualquier otro origen se ignora la cabecera.

**Cómo verificarlo:** Prueba nueva `test/clientIpAudit.test.js`; `npm test`.

---

<a id="mej-032"></a>
### MEJ-032 · Terminar el proceso si no puede abrir el puerto

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/app.js`
- **Dependencias:** MEJ-003 · **Oleada:** 4
- **Requiere decisión del usuario:** U9 (solo la segunda parte)
- **Relacionado:** SEC-11 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:18-20,181`: `listen` no trata el evento `error` y `uncaughtException` mantiene vivo el proceso. Simulado: con `EADDRINUSE`, el proceso continúa **sin atender peticiones**, y PM2 lo mostraría como activo.
- Tras cualquier otra excepción no capturada, el servicio sigue en un estado indefinido.

**Cambio propuesto**

1. Registrar el error de `listen` y salir con código 1, en todos los casos.
2. Solo si se aprueba la decisión U9: ante `uncaughtException`, dejar de aceptar conexiones y salir con 1 tras un plazo corto. Hacerlo en un commit separado.

**Criterios de aceptación**

- [ ] Con el puerto ocupado, el proceso termina con código 1.

**Cómo verificarlo:** Prueba con un proceso hijo y un puerto ocupado por la propia prueba. Cerrar solo los procesos que cree la prueba, por su referencia.

---

<a id="mej-033"></a>
### MEJ-033 · Comprobar la base de datos en la verificación de salud

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/createApp.js`
- **Dependencias:** MEJ-003 · **Oleada:** 5
- **Relacionado:** SEC-20 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:149-157`: `/health` responde 200 sin consultar la BD.
- `scripts/deploy_update.sh:343-355` da por bueno el despliegue con esa respuesta. Una BD caída después del arranque no se detecta.
- También publica el entorno y el tiempo de actividad.

**Cambio propuesto**

1. Mantener `/health` como comprobación de proceso y añadir `/health/ready`, con `SELECT 1` y un límite de 2 s; responder 503 si falla.
2. No incluir detalles del error.

**Criterios de aceptación**

- [ ] BD correcta → 200; caída o lenta → 503 en menos de 3 s.
- [ ] `/health` conserva su formato.

**Cómo verificarlo:** Prueba nueva `test/health.test.js` con un doble de la BD.

---

<a id="mej-034"></a>
### MEJ-034 · Separar los orígenes CORS de `BASE_URL`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/createApp.js`, `src/app.js`, `src/config/config.js`, `.env.example`
- **Dependencias:** MEJ-003 · **Oleada:** 6
- **Relacionado:** SEC-20 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:54-58`: `BASE_URL` es a la vez la URL del servicio y la lista de orígenes CORS. `.env.example:91` incluye varias, pero `INSTALL.md:58` solo una.
- Siguiendo `INSTALL.md`, un frontend en otro dominio no puede llamar a `/auth/login`, aunque su URL esté en `allowed_apps`.
- `src/app.js:62`: un origen no permitido responde 500 y deja una traza en el log.
- `src/app.js:184-185`: con varias URLs, el log de arranque muestra una dirección inválida.

**Cambio propuesto**

1. Crear `CORS_ORIGINS`, con `BASE_URL` como respaldo y un aviso durante la transición.
2. Responder 403 `CORS_NOT_ALLOWED` a los orígenes no permitidos.
3. Usar solo la primera URL en los mensajes de arranque.

**Criterios de aceptación**

- [ ] Un origen permitido recibe `Access-Control-Allow-Origin`; otro recibe 403.
- [ ] Sin `CORS_ORIGINS`, el comportamiento actual se conserva.

**Cómo verificarlo:** Ampliar `test/createApp.test.js`; `npm test`.

---

<a id="mej-035"></a>
### MEJ-035 · Actualizar la información que publica `GET /`

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/createApp.js`
- **Dependencias:** MEJ-003 · **Oleada:** 8
- **Relacionado:** SEC-20 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:116`: versión fija `2.0.0`; `package.json` indica `1.7.6`.
- Líneas 119-131: falta `/auth/extend`, no se menciona `unique_id` en `/login`, `/verify` ni `/logout`, y `/auth/success` aparece como «legacy» aunque es parte obligatoria del flujo.
- `src/app.js:103-106`: middleware de depuración vacío.

**Cambio propuesto**

1. Leer la versión de `package.json` y corregir la lista.
2. Eliminar el middleware vacío.

**Criterios de aceptación**

- [ ] La versión coincide con `package.json`.
- [ ] Cada ruta listada existe en `src/routes/auth.js` y muestra sus parámetros obligatorios.

**Cómo verificarlo:** Ampliar `test/createApp.test.js`; `npm test`.

---

<a id="mej-036"></a>
### MEJ-036 · Ocultar datos sensibles en el log de accesos

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/createApp.js`
- **Dependencias:** MEJ-003 · **Oleada:** 7
- **Relacionado:** SEC-19 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/app.js:72`: `morgan('combined')` registra la URL completa: `code` y `state` del callback, y el `unique_id` que `/verify`, `/renew` y `/logout` usan como comprobación. También registra el `Referer`.

**Cambio propuesto**

1. Definir un formato que sustituya por `[REDACTADO]` los valores de `code`, `state`, `token` y `unique_id`, y que reduzca el `Referer` a su origen.

**Criterios de aceptación**

- [ ] Una petición con `code=AAA&state=BBB&unique_id=CCC` no deja esos valores en el log.
- [ ] Se conservan método, ruta, estado e IP.

**Cómo verificarlo:** Prueba nueva `test/accessLog.test.js`; `npm test`.

---

<a id="mej-037"></a>
### MEJ-037 · Dejar de exigir credenciales globales que no se usan

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/config/config.js`, `src/app.js`, `.env.example`, `test/config.test.js`
- **Dependencias:** MEJ-034 · **Oleada:** 7

**Evidencia**

- `src/config/config.js:109-110` termina el proceso en producción si faltan `GOOGLE_CLIENT_ID` o `GOOGLE_CLIENT_SECRET`.
- El login solo usa `oauth_credentials.json` (`src/routes/auth.js:55`); las globales solo sirven para un aviso en `src/app.js:188`.
- `DOCUMENTATION.md:81-83` las presenta como opcionales y comentadas: seguirla impide arrancar en producción.
- Si falta `oauth_credentials.json`, que sí es necesario, solo hay un aviso (`config.js:149`).

**Cambio propuesto**

1. Quitar ambas variables de las obligatorias y de `config.google`. Conservar `GOOGLE_CALLBACK_URL`.
2. En producción, fallar si `oauth_credentials.json` falta, no se puede leer o no tiene ninguna app con credenciales de Google completas. No mostrar valores.
3. Documentar `OAUTH_CREDENTIALS_PATH` en `.env.example`, donde falta, y adaptar `test/config.test.js`.

**Criterios de aceptación**

- [ ] Arranca sin las globales y con un archivo de credenciales válido.
- [ ] Sin archivo válido falla en producción con un mensaje claro.

**Cómo verificarlo:** `npm test` (la prueba carga la configuración en procesos hijos sin conectar).

---

<a id="mej-038"></a>
### MEJ-038 · Validar las variables numéricas de configuración

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/config/config.js`
- **Dependencias:** MEJ-037 · **Oleada:** 8

**Evidencia**

- `src/config/config.js:212-228`: `parseInt(valor) || defecto` acepta `24h` como 24 segundos, sustituye en silencio `0` y textos inválidos, y admite negativos.

**Cambio propuesto**

1. Crear una función que exija un entero positivo. Si la variable falta, usar el valor por defecto; si es inválida, terminar indicando solo su nombre.

**Criterios de aceptación**

- [ ] `BEARER_TOKEN_EXPIRY=24h`, `0` y `-1` impiden arrancar.
- [ ] Sin la variable se usa el valor actual.

**Cómo verificarlo:** Ampliar `test/config.test.js`; `npm test`.

---

<a id="mej-039"></a>
### MEJ-039 · Corregir variables y comentarios de `.env.example`

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `.env.example`
- **Dependencias:** MEJ-028, MEJ-037 · **Oleada:** 8

**Evidencia**

- `.env.example:57-59`: dice que `TOKEN_RENEWAL_THRESHOLD` decide cuándo se extiende la sesión. Solo la usa `isNearExpiration` (`tokenGenerator.js:97`), que nadie llama: `/verify` extiende siempre.
- `.env.example:94`: afirma que Google redirige a `SUCCESS_REDIRECT_URL`; en realidad redirige a `GOOGLE_CALLBACK_URL`.
- `.env.example:9,25,96,99`: combina `NODE_ENV=development` con URLs de producción, así que el flujo local termina en producción.

**Cambio propuesto**

1. Eliminar `TOKEN_RENEWAL_THRESHOLD`; su código se retira en MEJ-048.
2. Corregir el comentario y usar URLs de `localhost` en el ejemplo, con las de producción comentadas.

**Criterios de aceptación**

- [ ] Toda variable del ejemplo se usa en `src/` o `scripts/`, y toda variable leída allí aparece en el ejemplo.

**Cómo verificarlo:** Comparar `grep -rhoE 'process\.env\.[A-Z_]+' src scripts` con las claves de `.env.example`.

---

<a id="mej-040"></a>
### MEJ-040 · Limitar la descarga y el almacenamiento de fotos de perfil

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `src/services/authService.js`, `src/utils/profileImage.js` (nuevo)
- **Dependencias:** MEJ-014 · **Oleada:** 10
- **Relacionado:** SEC-17 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/services/authService.js:56`: descarga sin límite de tiempo ni de tamaño, y sin comprobar el tipo. Google lento bloquea el login.
- Líneas 50-57: cada login crea un archivo nuevo y no borra el anterior; `user_data/` crece sin límite.
- Líneas 149-160, 281-292, 388-399 y 472-483: bloque repetido cuatro veces, con lectura síncrona aunque la app no pueda ver la imagen.

**Cambio propuesto**

1. Extraer la descarga y la lectura a `profileImage.js`.
2. Descargar por `https` desde `googleusercontent.com`, con 5 s, 2 MB y tipos JPEG, PNG o WebP. Un fallo no impide el login.
3. Borrar la imagen anterior solo después de actualizar la BD. Leer de forma asíncrona y solo si `canSeeUserData` lo permite.

**Criterios de aceptación**

- [ ] Dos logins dejan un solo archivo por usuario.
- [ ] Con `id_only` no se lee el disco.
- [ ] No queda `readFileSync` en `authService.js`.

**Cómo verificarlo:** Prueba nueva `test/profileImage.test.js` en un directorio temporal; no tocar `user_data/`.

---

<a id="mej-041"></a>
### MEJ-041 · Devolver la imagen base64 solo cuando se pide

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`
- **Dependencias:** MEJ-040 · **Oleada:** 11
- **Requiere decisión del usuario:** U10
- **Relacionado:** SEC-17 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/routes/auth.js:311-318` aplica `full_info` solo en `/verify`. `/login`, `/renew` y `/extend` devuelven siempre `profile_img_base64`, aunque `PRIVACY_FEATURE.md:63` y los ejemplos de `DOCUMENTATION.md` indican lo contrario.

**Cambio propuesto**

1. Según la decisión U10, aplicar la misma regla de `full_info=true` en los cuatro endpoints, con una sola función.

**Criterios de aceptación**

- [ ] Sin `full_info=true`, ningún endpoint incluye la imagen; con el parámetro, todos la incluyen si la app puede verla.

**Cómo verificarlo:** Prueba nueva `test/fullInfo.test.js`; `npm test`.

---

<a id="mej-042"></a>
### MEJ-042 · Unificar la forma de `user` en `/auth/status`

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/routes/auth.js`, `test/passportSerialize.test.js`
- **Dependencias:** MEJ-007 · **Oleada:** 9

**Evidencia**

- `src/routes/auth.js:658-661`: con la sesión temporal y `all_info` devuelve `{ email, name }`, sin `id` ni `app_id`; con `id_only` devuelve `{ id, app_id }`.
- Contradice el comentario de `authService.js:614`, añadido en los cambios pendientes: «siempre incluye app_id».
- `test/passportSerialize.test.js:130-135` fija la forma actual.

**Cambio propuesto**

1. Devolver el resultado de `buildUserData` sin `profile_img_base64`, igual que en la rama del bearer. Solo se añaden campos.
2. Actualizar la prueba.

**Criterios de aceptación**

- [ ] Ambas ramas devuelven `id` y `app_id`; `email` y `name` se mantienen cuando la privacidad lo permite.

**Cómo verificarlo:** `npm test`.

---

<a id="mej-043"></a>
### MEJ-043 · Validar `--days` e incluir los tokens usados en `cleanup.js`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `scripts/cleanup.js`, `src/models/UsedTemporalToken.js`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-19 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `scripts/cleanup.js:13-15`: comprobado el cálculo de fechas, `--days=-1` da una fecha futura y **borraría toda la auditoría**; `--days=0` borraría todo lo anterior al momento actual; `--days=abc` da una fecha inválida. Las sesiones se limpian antes de detectar el problema.
- `used_temporal_tokens` solo se purga al iniciar sesión (`src/models/UsedTemporalToken.js:22-29`).

**Cambio propuesto**

1. Exigir un entero mayor o igual que 1 antes de tocar la BD.
2. Extraer la purga a `UsedTemporalToken.cleanExpired()`, conservar el margen de una hora y llamarla también desde el script.

**Criterios de aceptación**

- [ ] `abc`, `0`, `-1` y vacío terminan con código 1 sin consultas.
- [ ] El script informa de los tokens purgados y `test/loginTemporalToken.test.js` sigue pasando.

**Cómo verificarlo:** Prueba nueva `test/cleanup.test.js` con dobles. No ejecutar el script contra una BD real.

---

<a id="mej-044"></a>
### MEJ-044 · Resolver la contradicción sobre la autenticación SSH

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `scripts/deploy_update.sh`, `scripts/deploy.config.example.json`
- **Dependencias:** ninguna · **Oleada:** 0
- **Requiere decisión del usuario:** U11
- **Relacionado:** SEC-09 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `scripts/deploy_update.sh:72` afirma que la autenticación por contraseña «se eliminó», pero las líneas 127-128, 150-152 y 210-217 la admiten mediante `auth` y `password` en el JSON.
- `deploy.config.example.json` no documenta esas claves.
- Líneas 110-112: el encabezado exige permisos 600 o 400, pero un archivo con 644 solo produce un aviso, aunque contenga la contraseña.
- La configuración local usa `auth=password` con el usuario `root` (comprobado sin leer los valores secretos): si se filtra, entrega el control completo del servidor.

**Cambio propuesto**

1. Según la decisión U11. Si se elimina: borrar esa rama y rechazar `auth=password` con instrucciones para usar una clave.
2. Si se mantiene temporalmente: corregir el mensaje y el encabezado, y abortar si el archivo no tiene permisos 600 o 400.

**Criterios de aceptación**

- [ ] El encabezado, los mensajes, la plantilla y el comportamiento coinciden.
- [ ] Un archivo con contraseña y permisos 644 se rechaza.

**Cómo verificarlo:** `bash -n scripts/deploy_update.sh` y `--dry-run` con una configuración temporal y el host `ejemplo.invalid`. No conectar.

---

<a id="mej-045"></a>
### MEJ-045 · Avisar de cambios locales que no se desplegarán

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `scripts/deploy_update.sh`
- **Dependencias:** MEJ-002, MEJ-044 · **Oleada:** 2

**Evidencia**

- `scripts/deploy_update.sh:437-445` solo comprueba el índice y los dos `package*.json`. Cambios en `src/` o migraciones sin trackear pasan inadvertidos, como ocurre hoy, y se publica una versión nueva sin ellos.
- El script no ejecuta las pruebas antes de publicar.

**Cambio propuesto**

1. Con `local_problem`, detenerse si `git status --porcelain` no está vacío.
2. Ejecutar `npm test` antes del cambio de versión. En `--dry-run`, solo anunciarlo.

**Criterios de aceptación**

- [ ] Un archivo modificado o sin trackear detiene el despliegue real y genera un aviso en `--dry-run`.
- [ ] Una prueba fallida impide el commit de versión y el push.

**Cómo verificarlo:** `bash -n`; `--dry-run` con `ejemplo.invalid`, con y sin un archivo temporal sin trackear.

---

<a id="mej-046"></a>
### MEJ-046 · Describir correctamente cómo se trata el árbol del servidor

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `scripts/deploy_update.sh`
- **Dependencias:** MEJ-045 · **Oleada:** 3
- **Relacionado:** SEC-09 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `scripts/deploy_update.sh:26` y `:482` dicen que el servidor necesita un «árbol limpio».
- El comportamiento real es otro: las líneas 332-336 solo avisan y las 380-383 descartan los cambios con `checkout -f`, `reset --hard` y `clean -fd`. El historial reciente indica que es intencionado.

**Cambio propuesto**

1. Corregir ambos textos para indicar que los cambios del servidor **se descartan**.
2. Guardar antes un parche de los cambios trackeados, con permisos 600, en `$HOME/sso_backups`, y mostrar su ruta.

**Criterios de aceptación**

- [ ] Los textos describen los comandos ejecutados.
- [ ] Si había cambios trackeados, existe el parche antes del `reset`.

**Cómo verificarlo:** `bash -n`; revisar la salida de `--dry-run`; probar la función del parche en un repositorio temporal.

---

<a id="mej-047"></a>
### MEJ-047 · Eliminar archivos temporales y copias antiguas del despliegue

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `scripts/deploy_update.sh`
- **Dependencias:** MEJ-046 · **Oleada:** 4
- **Requiere decisión del usuario:** U12 (solo la retención)

**Evidencia**

- `scripts/deploy_update.sh:213`: el archivo de `SSH_ASKPASS` se crea antes de instalar el `trap` (línea 506). Reproducido: `--dry-run` con `auth=password` deja el archivo en el directorio temporal. No contiene la contraseña, pero contradice «no se modifica nada».
- Líneas 373-375: cada despliegue deja una copia de `.env` en el directorio superior, por defecto `/var/www`, y nunca se borra.
- Líneas 307-319: los volcados de la BD se acumulan sin cifrar ni límite de antigüedad.

**Cambio propuesto**

1. Instalar el `trap` antes de crear temporales.
2. Guardar las copias de `.env` en `$HOME/sso_backups` (700) y quitar la comprobación de escritura del directorio superior (línea 338).
3. Aplicar la retención de la decisión U12, solo sobre archivos con los nombres que genera el script.

**Criterios de aceptación**

- [ ] `--dry-run` no deja archivos.
- [ ] Solo se conservan las copias acordadas.

**Cómo verificarlo:** Ejecutar `--dry-run` con `TMPDIR` en un directorio vacío y comprobar que sigue vacío. Probar la retención con archivos ficticios.

---

<a id="mej-048"></a>
### MEJ-048 · Retirar código, dependencias y archivos sin uso

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `src/config/passport.js`, `src/utils/tokenGenerator.js`, `src/config/passportDynamic.js`, `src/middleware/auth.js`, `src/routes/auth.js`, `src/services/authService.js`, `src/config/config.js`, `package.json`, `package-lock.json`
- **Dependencias:** MEJ-004, MEJ-018, MEJ-021, MEJ-038, MEJ-039, MEJ-041 · **Oleada:** 12
- **Relacionado:** SEC-13 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `src/config/passport.js`: archivo vacío.
- `validator`: solo se importa en `validation.js:2`, sin usarse.
- Sin llamadas: `decodeToken`, que no verifica la firma; `isNearExpiration`; `getTimeUntilExpiration`, importada sin usarse en `authService.js:12`; `renewalThreshold`; `isStrategyRegistered`; `isNotAuthenticated`.
- `src/routes/auth.js:4,13`: imports sin uso de `isAuthenticated` y `getStrategyName`; la línea 285 menciona `/auth/authorize`, que no existe.

**Cambio propuesto**

1. Confirmar con `grep` que cada elemento sigue sin uso antes de borrarlo.
2. Quitar `validator` con `npm uninstall validator --ignore-scripts`.
3. Conservar los métodos de modelos sin uso que otras tareas de `PLAN_SEGURIDAD.md` prevén utilizar, como `revokeAllByUserId` y `deactivate`.

**Criterios de aceptación**

- [ ] Las búsquedas no devuelven referencias.
- [ ] `npm ci --ignore-scripts` y `npm test` funcionan.

**Cómo verificarlo:** `npm test`; `find src scripts -name '*.js' -print0 | xargs -0 -n1 node --check`.

---

<a id="mej-049"></a>
### MEJ-049 · Documentar el contrato actual en `DOCUMENTATION.md`

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `DOCUMENTATION.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `:204-210,301-327`: `/auth/login` no menciona `unique_id`, que el token es de un solo uso ni los códigos `TOKEN_ALREADY_USED`, `MISSING_UNIQUE_ID`, `UNIQUE_ID_MISMATCH` y `LOGIN_UNAVAILABLE` (503). Un cliente que reintente el canje empezará a fallar.
- `:343`: dice que `user` contiene solo `id`; con los cambios pendientes también incluye `app_id`.
- `:238-246`: la respuesta de `/renew` omite `data`. `:596-609`: `/auth/failure` devuelve HTML, no JSON, y nunca emite `MISSING_PARAMS` ni `INVALID_UNIQUE_ID`.
- `:471`: afirma que tras `/extend` el token «sigue siendo válido», pero vence con su `exp`. Falta `TOKEN_EXPIRED` en `/verify`.
- `:87-89`: `$(openssl ...)` no se ejecuta dentro de `.env`; `dotenv` guarda el texto literal y el servicio rechaza el secreto.
- `:611-654`: faltan `used_temporal_tokens`, `oauth_sessions` y columnas como `app_id` y `privacy`. Los ejemplos de `INSERT` de `:693` omiten `app_id`.

**Cambio propuesto**

1. Corregir cada apartado según el código actual.
2. Documentar `LOGIN_UNIQUE_ID_REQUIRED_APPS`, `TRUSTED_BACKEND_IPS` y `X-Client-IP`.
3. Explicar que cada backend debe comparar `user.app_id` con una constante propia.

**Criterios de aceptación**

- [ ] Los campos, códigos y estados coinciden con `src/routes/auth.js`.
- [ ] Los ejemplos de alta de apps incluyen `app_id` y `privacy`.

**Cómo verificarlo:** Comparar los códigos documentados con `grep -rnoE "'[A-Z]+_[A-Z_]+'" src/routes src/middleware src/services`.

---

<a id="mej-050"></a>
### MEJ-050 · Corregir los ejemplos de integración

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `INTEGRATION_EXAMPLES.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `:85,242,485,561`: llaman a `/auth/verify` sin `unique_id`, que es obligatorio: reciben 400. `:141,315,566`: lo mismo con `/auth/logout`, y la sesión queda abierta sin que el ejemplo lo detecte.
- `:59,290,550`: canjean el token sin `unique_id`, que fallará en las apps incluidas en `LOGIN_UNIQUE_ID_REQUIRED_APPS`.
- `:398-414`: con React `StrictMode`, el efecto se ejecuta dos veces en desarrollo. Con el token de un solo uso, el segundo canje falla y redirige al error.
- `:172,267`: `unique_id` predecible (`Date.now()` y `Math.random()`). `:39`: no lee los parámetros cuando la URL usa `#/ruta`.
- `:589-611`: muestran JSON para errores que se responden en HTML.

**Cambio propuesto**

1. Enviar `unique_id` en `/login`, `/verify` y `/logout`, y conservarlo después del login.
2. Generarlo con `crypto.randomUUID()`, evitar el canje doble y leer los parámetros también desde el fragmento.
3. En el backend, comprobar `user.app_id`. Explicar el riesgo de guardar el bearer en `localStorage` y retirar el token de la URL con `history.replaceState`.

**Criterios de aceptación**

- [ ] Ninguna llamada omite parámetros obligatorios.
- [ ] No queda `Math.random`.

**Cómo verificarlo:** `grep -nE 'Math\.random|auth/(verify|logout|login)' INTEGRATION_EXAMPLES.md` y revisar cada resultado.

---

<a id="mej-051"></a>
### MEJ-051 · Corregir la guía de instalación

- **Severidad:** Alta
- **Estado:** Verificado
- **Archivos:** `INSTALL.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- No menciona `oauth_credentials.json`: seguirla termina en `OAUTH_CREDENTIALS_NOT_FOUND`.
- `:108,118-123,286,301`: las apps se crean sin `app_id` y terminan en `APP_ID_NOT_FOUND`.
- `:96`: anuncia 4 migraciones; hay 9.
- `:175`: el proceso PM2 se llama `sso-auth`, pero el despliegue busca `sso-google-auth` (`deploy_update.sh:136`) y se detiene.
- `:58`: con un único `BASE_URL`, los frontends de otros dominios quedan bloqueados por CORS.
- `:221`: no menciona `TRUSTED_BACKEND_IPS`, y el límite general impide alcanzar los 60 por minuto indicados.
- `:44,258,272`: usuario `root`, contraseña en la línea de comandos y permisos totales.

**Cambio propuesto**

1. Añadir el paso de `oauth_credentials.json` con permisos 600.
2. Dar `app_id` y `privacy` en los `INSERT` y unificar el nombre PM2 en `sso-google-auth`.
3. Usar un usuario de BD propio con permisos mínimos y `--defaults-extra-file` en las copias.
4. Describir los límites y CORS tal como funcionan hoy.

**Criterios de aceptación**

- [ ] Una instalación que siga la guía llega a la redirección a Google.
- [ ] No hay contraseñas en comandos.

**Cómo verificarlo:** Revisar paso a paso contra `config.js`, `AllowedApp.js` y `deploy_update.sh`; `grep -n 'sso-auth\|-pPASSWORD' INSTALL.md` sin resultados.

---

<a id="mej-052"></a>
### MEJ-052 · Actualizar `README.md`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `README.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `:187`: documenta `GET /auth/logout`, que no existe. Falta `POST /auth/extend`.
- `:228`: indica `development` como valor por defecto de `NODE_ENV`; es `production` (`config.js:10`).
- `:225-235`: faltan variables obligatorias (`JWT_SECRET`, `ENCRYPTION_KEY`, `DB_*`) y opcionales.
- `:239-256`: la respuesta de ejemplo incluye `accessToken` y `refreshToken` de Google, que no se devuelven.
- `:69-71`: usa `$(...)` en `.env`, que no se interpreta. `:3,8`: anuncia soporte de Facebook, que no está implementado.
- `:211-221`: estructura incompleta, con `passport.js` como configuración vigente.

**Cambio propuesto**

1. Corregir cada apartado y enlazar a `DOCUMENTATION.md` en lugar de duplicar el contrato.
2. Presentar Facebook como planificado.

**Criterios de aceptación**

- [ ] Los endpoints y variables coinciden con el código.

**Cómo verificarlo:** Comparar con `grep -nE 'router\.(get|post)' src/routes/auth.js` y con las variables de `config.js`.

---

<a id="mej-053"></a>
### MEJ-053 · Corregir `PRIVACY_FEATURE.md`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `PRIVACY_FEATURE.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `:120-144`: documenta `/admin/apps`, que no existe, y sin autenticación.
- `:23-43,83-92`: respuestas `id_only` sin `app_id`, que ahora se incluye.
- `:11-48`: falta el valor `all_info`. No aclara que un valor desconocido, como los propuestos en `:158-162`, equivale a `id_only`.
- `:150-152`: afirma que `privacy` se valida al guardar y que se audita el nivel usado; no ocurre ninguna de las dos cosas.

**Cambio propuesto**

1. Sustituir `/admin/apps` por SQL o por los scripts existentes, y corregir valores, respuestas y afirmaciones.

**Criterios de aceptación**

- [ ] No queda `/admin/apps` y los valores coinciden con `canSeeUserData` (`authService.js:593`).

**Cómo verificarlo:** `grep -n '/admin' PRIVACY_FEATURE.md` sin resultados.

---

<a id="mej-054"></a>
### MEJ-054 · Corregir las guías de credenciales OAuth

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `OAUTH_QUICKSTART.md`, `OAUTH_MULTIPLE_CREDENTIALS.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `OAUTH_MULTIPLE_CREDENTIALS.md:265`: promete usar las credenciales de `.env` para apps sin `app_id`; el código redirige con `APP_ID_NOT_FOUND` (`routes/auth.js:49-52`).
- `OAUTH_QUICKSTART.md:65,114` y `OAUTH_MULTIPLE_CREDENTIALS.md:138`: `npm restart` no reinicia el proceso de PM2.
- `OAUTH_QUICKSTART.md:86` y `OAUTH_MULTIPLE_CREDENTIALS.md:205`: el comando de comprobación imprime el `client_secret`.
- `OAUTH_MULTIPLE_CREDENTIALS.md:170-187`: la ruta de Facebook de ejemplo no valida `state`.

**Cambio propuesto**

1. Eliminar la promesa de respaldo y usar `pm2 restart sso-google-auth`.
2. Cambiar el comando para que muestre solo si las credenciales existen.
3. Indicar que Facebook no está implementado y debe usar el mismo `state` que Google. Añadir `chmod 600` para el archivo.

**Criterios de aceptación**

- [ ] Ningún comando imprime secretos.
- [ ] No se promete un respaldo inexistente.

**Cómo verificarlo:** `grep -n 'npm restart\|fallback\|console.log(c' OAUTH_*.md` y revisar los resultados.

---

<a id="mej-055"></a>
### MEJ-055 · Corregir el flujo inseguro de `ROADMAP_FACEBOOK.md`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `ROADMAP_FACEBOOK.md`
- **Dependencias:** ninguna · **Oleada:** 0

**Evidencia**

- `:156-166,186-229`: propone un `state` en Base64 sin firmar del que se leen la URL de destino, el `unique_id`, el `app_id` y la estrategia. Es la vulnerabilidad que ya se corrigió para Google (`routes/auth.js:65-73,101-118`) y permitiría enviar el token a otro destino.

**Cambio propuesto**

1. Sustituir el ejemplo por el modelo actual: nonce aleatorio, datos en la sesión del servidor, un solo uso y nueva validación de la URL.

**Criterios de aceptación**

- [ ] El ejemplo no lee datos del flujo desde `req.query.state`.

**Cómo verificarlo:** `grep -n 'base64\|stateData' ROADMAP_FACEBOOK.md` y revisar los resultados.

---

<a id="mej-056"></a>
### MEJ-056 · Marcar como históricos los resúmenes obsoletos

- **Severidad:** Baja
- **Estado:** Verificado
- **Archivos:** `CHECKLIST.md`, `COMPLETED_OAUTH_IMPLEMENTATION.md`, `IMPLEMENTATION_OAUTH_MULTI.md`, `IMPLEMENTATION_SUMMARY.md`
- **Dependencias:** ninguna · **Oleada:** 0
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- `IMPLEMENTATION_SUMMARY.md:29,35`: dice que los JWT incluyen el email; `:90`: `sameSite: 'strict'`, cuando es `lax`; `:239`: 4 tablas; `:267`: dependencia `uuid`, ya retirada.
- `COMPLETED_OAUTH_IMPLEMENTATION.md:153`: auditoría con `app_id`, que no se guarda.
- `CHECKLIST.md:52-58`: faltan tablas. `:84,166`: comandos que imprimen el `client_secret`. `:126,150`: puerto 3455 frente al 3000 por defecto.

**Cambio propuesto**

1. Añadir al inicio de cada archivo un aviso con su fecha, que indique que no refleja el código actual y enlace a `DOCUMENTATION.md`.
2. Cambiar los comandos que imprimen secretos. No borrar los archivos.

**Criterios de aceptación**

- [ ] Los cuatro archivos muestran el aviso.
- [ ] Ningún comando imprime credenciales.

**Cómo verificarlo:** Revisión manual.

---

<a id="mej-057"></a>
### MEJ-057 · Actualizar el estado de `PLAN_SEGURIDAD.md`

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `PLAN_SEGURIDAD.md`
- **Dependencias:** MEJ-001 · **Oleada:** 1

**Evidencia**

- El plan, del 2026-12-25, presenta como pendientes tareas ya aplicadas (ver la sección 6 de este documento).
- SEC-07 pide un código opaco en `auth_codes` y responder `INVALID_TOKEN` al reutilizarlo. Los cambios pendientes usan un JWT de un solo uso, la tabla `used_temporal_tokens` y `TOKEN_ALREADY_USED`.
- Su tabla de migraciones reserva nombres `20261226000009` a `000013`, anteriores a la nueva `20261228000009`. Knex las aplicaría, pero el orden de los archivos no reflejaría el orden real.

**Cambio propuesto**

1. Añadir una columna de estado al índice y una nota en SEC-07 con la solución adoptada.
2. Renombrar las migraciones previstas con fechas posteriores a `20261228000009`.
3. Enlazar a este plan para las tareas que se solapan.

**Criterios de aceptación**

- [ ] Cada SEC tiene un estado comprobable en el código.
- [ ] Ninguna migración prevista es anterior a la última existente.

**Cómo verificarlo:** Contrastar cada estado con el código y `ls src/database/migrations`.

---

<a id="mej-058"></a>
### MEJ-058 · Sincronizar la documentación con los cambios de contrato

- **Severidad:** Media
- **Estado:** Verificado
- **Archivos:** `DOCUMENTATION.md`, `README.md`, `INSTALL.md`, `INTEGRATION_EXAMPLES.md`, `PRIVACY_FEATURE.md`
- **Dependencias:** MEJ-009, MEJ-013, MEJ-019, MEJ-020, MEJ-023, MEJ-025, MEJ-026, MEJ-030, MEJ-031, MEJ-032, MEJ-033, MEJ-042, MEJ-043, MEJ-048, MEJ-049, MEJ-050, MEJ-051, MEJ-052, MEJ-053 · **Oleada:** 13
- **Relacionado:** SEC-24 de `PLAN_SEGURIDAD.md`

**Evidencia**

- Varios puntos cambian respuestas, códigos, variables o scripts y tienen prohibido editar archivos `.md`, para evitar conflictos.

**Cambio propuesto**

1. Revisar los commits de los puntos aplicados y actualizar la documentación.
2. Añadir en `DOCUMENTATION.md` una guía de migración para las apps clientes: códigos nuevos, 500 en lugar de 401, 429, `token_expires_at`, `require_reauth` y variables nuevas.
3. Omitir los puntos descartados por el usuario.

**Criterios de aceptación**

- [ ] Cada cambio de contrato aplicado figura en la guía.
- [ ] Los endpoints, códigos y variables coinciden con el código final.

**Cómo verificarlo:** Repetir las comprobaciones de los puntos de documentación anteriores.

---

## 6. Estado de `PLAN_SEGURIDAD.md`

Comprobado en el código actual, no en producción.

| Tarea | Estado | Puntos de este plan |
|---|---|---|
| SEC-01 | Hecha para los cambios de entonces; hay cambios nuevos sin commitear | MEJ-001 |
| SEC-02 | Hecha en el código; faltan las acciones operativas | Sección 3 |
| SEC-03 | Hecha: lockfile versionado, una sola copia de `mysql2` y 0 vulnerabilidades en `npm audit --omit=dev` | MEJ-048 |
| SEC-04 | Parcial: hay pruebas, pero `npm test` no las ejecuta y falta `createApp` | MEJ-002, MEJ-003 |
| SEC-05 | Hecha, con pruebas | — |
| SEC-06 | Pendiente | MEJ-010, MEJ-014 |
| SEC-07 | Cubierta en parte por los cambios pendientes, con un diseño distinto | MEJ-001, MEJ-057 |
| SEC-08 | Parcial: `user.app_id` en los cambios pendientes; falta el rechazo por `app_id` | MEJ-021, MEJ-049 |
| SEC-09 | Parcial: se reintrodujo la contraseña SSH y no se exige un árbol limpio | MEJ-044, MEJ-045, MEJ-046, MEJ-047 |
| SEC-10 | Hecha, con pruebas | — |
| SEC-11 | Pendiente | MEJ-004, MEJ-006, MEJ-007, MEJ-008, MEJ-032 |
| SEC-12 | Parcial: `X-Client-IP` en los cambios pendientes | MEJ-027, MEJ-028, MEJ-029, MEJ-030 |
| SEC-13 | Pendiente | MEJ-011, MEJ-012, MEJ-013, MEJ-019, MEJ-048; la detección de reutilización sigue en SEC-13 |
| SEC-14 | Pendiente | MEJ-016, MEJ-017, MEJ-018 |
| SEC-15 | Pendiente | Usar SEC-15 |
| SEC-16 | Pendiente | MEJ-015; el cifrado autenticado sigue en SEC-16 |
| SEC-17 | Pendiente | MEJ-040, MEJ-041 |
| SEC-18 | Pendiente, salvo el rechazo de comodines | MEJ-022, MEJ-023, MEJ-025, MEJ-026; las URLs inseguras o duplicadas siguen en SEC-18 |
| SEC-19 | Pendiente | MEJ-036, MEJ-043; la retención de IP sigue en SEC-19 |
| SEC-20 | Pendiente | MEJ-034, MEJ-035, MEJ-033; `HOST` y la cookie siguen en SEC-20 |
| SEC-21, SEC-22, SEC-23 | Pendientes | Usar sus fichas |
| SEC-24 | Pendiente | MEJ-049 a MEJ-056 y MEJ-058 |

## 7. Alcance de la verificación

**Comprobado**

- Lectura completa del código propio, las migraciones, los scripts, las pruebas y el diff pendiente. `ROADMAP_FACEBOOK.md` se revisó solo en lo relativo al flujo OAuth.
- `node --test`: 26 pruebas correctas. Se confirmó antes que no usan la BD.
- Casos «reproducidos» con dobles de los modelos, en procesos locales fuera del repositorio.
- `node --check` en los archivos JavaScript, `bash -n` y `--dry-run` del despliegue con una configuración ficticia.

**No comprobado**

- Producción: commit desplegado, secretos, `NODE_ENV`, Nginx, PM2 y migraciones aplicadas.
- El contenido y la configuración de la BD: URLs, `privacy`, `sql_mode`, zona horaria y permisos.
- Las migraciones y la concurrencia en una MariaDB real. No se ejecutó ninguna.
- El flujo con Google real, incluida la duración de sus tokens.
- El comportamiento de las apps clientes ante los cambios de contrato.
- `shellcheck` no está instalado en este equipo.

**Sospechas sin convertir en puntos**

- `users.photo_url` admite 500 caracteres: una URL más larga haría fallar el login si la BD usa modo estricto.
- Dos logins simultáneos en pestañas del mismo navegador comparten `oauth_flow`; el primero terminaría en `INVALID_STATE`.
- `sessions.expires_at` podría tener `ON UPDATE CURRENT_TIMESTAMP` según la versión de MariaDB (ver SEC-22).
- Las columnas únicas de `users`, `sessions` y `allowed_apps` tienen además un índice normal, probablemente redundante.
