// La imagen base64 solo se devuelve con full_info=true.
// No usa .env, credenciales, base de datos ni red externa.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const express = require('express');

// Sustituir módulos antes de cargar el código de la aplicación
const stub = (relativePath, exports) => {
  const id = require.resolve(path.join(__dirname, '..', relativePath));
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
const pass = (req, res, next) => next();

let user;
const result = async () => ({ bearerToken: 't', expiresAt: 'x', valid: true, extended: false, user });
stub('src/middleware/auth', { isAuthenticated: pass, verifyBearerToken: pass, optionalBearerToken: pass });
stub('src/services/authService', {
  loginWithTemporalToken: result, verifyAndExtendToken: result, renewToken: result, extendSession: result
});
stub('src/models/AuditLog', {});
stub('src/config/config', { redirect: { failure: '/auth/failure', success: '/auth/success' } });
stub('src/middleware/validation', { validateOAuthParams: pass, extractRequestInfo: pass });
stub('src/middleware/rateLimiter', { authLimiter: pass, verifyLimiter: pass });
stub('src/config/passportDynamic', { passport: {}, registerGoogleStrategy: () => {}, getStrategyName: () => {} });
stub('src/models/AllowedApp', {});
stub('src/models/User', {});

let server;
let base;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/auth', require('../src/routes/auth'));
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/auth`;
});
test.after(() => server.close());

const endpoints = [['POST', '/login'], ['GET', '/verify'], ['POST', '/renew'], ['POST', '/extend']];
const call = async (method, route, query) => {
  const res = await fetch(`${base}${route}?unique_id=d${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
    body: method === 'POST' ? JSON.stringify({ token: 't', unique_id: 'd' }) : undefined
  });
  assert.strictEqual(res.status, 200, route);
  return (await res.json()).data.user;
};

test('sin full_info=true ningún endpoint incluye la imagen', async () => {
  user = { id: 1, profile_img_base64: 'abc' };
  for (const [method, route] of endpoints) {
    for (const query of ['', '&full_info=false', '&full_info=1']) {
      assert.deepStrictEqual(await call(method, route, query), { id: 1 }, route + query);
    }
  }
  assert.strictEqual(user.profile_img_base64, 'abc');
});

test('con full_info=true la incluyen si la app puede verla', async () => {
  for (const [method, route] of endpoints) {
    user = { id: 1, profile_img_base64: 'abc' };
    assert.deepStrictEqual(await call(method, route, '&full_info=true'), user, route);
    user = { id: 1 };
    assert.deepStrictEqual(await call(method, route, '&full_info=true'), user, route);
  }
});
