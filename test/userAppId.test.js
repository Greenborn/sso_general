// El `user` que entrega el SSO informa app_id para que cada backend rechace sesiones de otras apps.
// No usa .env, credenciales, base de datos ni red.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

// Sustituir módulos antes de cargar el código de la aplicación
const stub = (relativePath, exports) => {
  const id = require.resolve(path.join(__dirname, '..', relativePath));
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

stub('src/config/config', {
  tokens: { bearerExpiry: 60, sessionMaxLifetime: 3600 },
  jwt: { secret: 'prueba', algorithm: 'HS256' },
  encryption: { key: '00'.repeat(32) }
});
stub('src/config/database', () => {
  throw new Error('Las pruebas no deben consultar la BD');
});
stub('src/models/AllowedApp', {
  findByAppId: async (appId) => ({ is_active: true, privacy: appId === 'app_completa' ? 'all_info' : 'id_only' })
});

const AuthService = require('../src/services/authService');

const user = { id: 7, email: 'persona@example.com', name: 'Persona', photo_url: null };

test('id_only: solo id y app_id', async () => {
  assert.deepStrictEqual(await AuthService.buildUserData(user, null, 'app_minima'),
    { id: 7, app_id: 'app_minima' });
});

test('all_info: datos completos y app_id', async () => {
  const data = await AuthService.buildUserData(user, null, 'app_completa');
  assert.strictEqual(data.app_id, 'app_completa');
  assert.strictEqual(data.email, user.email);
});

test('sesión sin app: app_id null y sin datos personales', async () => {
  for (const appId of [null, undefined, '']) {
    assert.deepStrictEqual(await AuthService.buildUserData(user, null, appId), { id: 7, app_id: null });
  }
});
