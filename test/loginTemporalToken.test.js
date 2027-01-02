// Token temporal de un solo uso y ligado a unique_id.
// No usa .env, credenciales, base de datos ni red.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');

// Sustituir módulos antes de cargar el código de la aplicación
const stub = (relativePath, exports) => {
  const id = require.resolve(path.join(__dirname, '..', relativePath));
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

const config = {
  tokens: { temporalExpiry: 600, bearerExpiry: 60, sessionMaxLifetime: 3600, loginUniqueIdRequiredApps: [] },
  jwt: { secret: crypto.randomBytes(32).toString('hex'), algorithm: 'HS256' }
};
stub('src/config/config', config);

// Tabla en memoria con clave primaria, como la real
const used = new Set();
let dbError = null;
stub('src/config/database', (table) => {
  assert.strictEqual(table, 'used_temporal_tokens');
  return {
    insert: async ({ token_hash }) => {
      if (dbError) throw dbError;
      if (used.has(token_hash)) throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' });
      used.add(token_hash);
    },
    where: () => ({ delete: async () => 0 })
  };
});

let sessions = 0;
stub('src/models/User', { findById: async (id) => ({ id, is_active: true }) });
stub('src/models/Session', { create: async (data) => ({ id: ++sessions, app_id: data.appId }) });
stub('src/models/AuditLog', { logLogin: async () => {}, logAuthError: async () => {} });
stub('src/models/AllowedApp', { findByAppId: async () => null });
stub('src/services/googleService', {});

const AuthService = require('../src/services/authService');
const { generateTemporalToken } = require('../src/utils/tokenGenerator');

const payload = { userId: 7, uniqueId: 'dispositivo-1', appId: 'app_a', type: 'temporal' };
const login = (token, uniqueId) => AuthService.loginWithTemporalToken(token, 'ip', 'ua', uniqueId);

test.beforeEach(() => {
  config.tokens.loginUniqueIdRequiredApps = [];
  dbError = null;
  sessions = 0;
});

test('el token solo sirve una vez', async () => {
  const token = generateTemporalToken(payload);
  assert.ok((await login(token, 'dispositivo-1')).bearerToken);
  await assert.rejects(login(token, 'dispositivo-1'), /TOKEN_ALREADY_USED/);
  await assert.rejects(login(token), /TOKEN_ALREADY_USED/);
  assert.strictEqual(sessions, 1);
});

test('pedidos simultáneos: solo uno obtiene sesión', async () => {
  const token = generateTemporalToken(payload);
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => login(token, 'dispositivo-1')));
  assert.strictEqual(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.strictEqual(sessions, 1);
});

test('dos tokens del mismo flujo en el mismo segundo son independientes', async () => {
  await login(generateTemporalToken(payload));
  await login(generateTemporalToken(payload));
  assert.strictEqual(sessions, 2);
});

test('unique_id distinto se rechaza sin consumir el token', async () => {
  const token = generateTemporalToken(payload);
  for (const otro of ['otro', '', 0, ['dispositivo-1']]) {
    await assert.rejects(login(token, otro), /UNIQUE_ID_MISMATCH/);
  }
  assert.strictEqual(sessions, 0);
  assert.ok((await login(token, 'dispositivo-1')).bearerToken);
});

test('sin unique_id: se admite salvo en las apps obligadas', async () => {
  await login(generateTemporalToken(payload));
  for (const required of [['app_a'], ['*']]) {
    config.tokens.loginUniqueIdRequiredApps = required;
    await assert.rejects(login(generateTemporalToken(payload)), /MISSING_UNIQUE_ID/);
  }
  config.tokens.loginUniqueIdRequiredApps = ['app_b'];
  await login(generateTemporalToken(payload));
});

test('si no se puede registrar el consumo no hay sesión ni detalle de BD', async () => {
  dbError = Object.assign(new Error('insert into used_temporal_tokens ...'), { code: 'ER_NO_SUCH_TABLE' });
  await assert.rejects(login(generateTemporalToken(payload), 'dispositivo-1'), { message: 'LOGIN_UNAVAILABLE' });
  assert.strictEqual(sessions, 0);
});
