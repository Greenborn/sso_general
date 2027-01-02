// require_reauth en los errores de sesión.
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

let failure;
const fail = async () => { throw new Error(failure); };
let user;
let session;
stub('src/utils/tokenGenerator', {
  hashToken: (t) => t,
  verifyToken: (t) => {
    if (t === 'expirado') throw new Error('TOKEN_EXPIRED');
    if (t === 'invalido') throw new Error('INVALID_TOKEN');
    return { type: t === 'temporal' ? 'temporal' : 'bearer', userId: 1 };
  }
});
stub('src/models/Session', { findByTokenHash: async () => session });
stub('src/services/authService', { verifyAndExtendToken: fail, renewToken: fail, extendSession: fail });
stub('src/models/AuditLog', { logAuthError: async () => {} });
stub('src/config/config', { redirect: { failure: '/auth/failure', success: '/auth/success' } });
stub('src/middleware/validation', { validateOAuthParams: pass, extractRequestInfo: pass });
stub('src/middleware/rateLimiter', { authLimiter: pass, verifyLimiter: pass });
stub('src/config/passportDynamic', { passport: {}, registerGoogleStrategy: () => {}, getStrategyName: () => {} });
stub('src/models/AllowedApp', {});
stub('src/models/User', {});
stub('src/models/User', { findById: async () => user });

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

test.beforeEach(() => {
  user = { id: 1, is_active: true };
  session = { user_id: 1 };
});

const call = async (method, route, token) => {
  const res = await fetch(`${base}${route}?unique_id=d`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: method === 'POST' ? JSON.stringify({ unique_id: 'd' }) : undefined
  });
  return res.json();
};

const table = {
  GOOGLE_SESSION_EXPIRED: true,
  SESSION_EXPIRED: true,
  SESSION_NOT_FOUND: true,
  USER_NOT_FOUND: true,
  TOKEN_EXPIRED: false,
  INVALID_TOKEN: false,
  UNIQUE_ID_MISMATCH: false
};

test('/verify, /renew y /extend', async () => {
  for (const [method, route] of [['GET', '/verify'], ['POST', '/renew'], ['POST', '/extend']]) {
    for (const [code, expected] of Object.entries(table)) {
      failure = code;
      const body = await call(method, route, 'valido');
      assert.strictEqual(body.error, code, route);
      assert.strictEqual(body.require_reauth, expected, `${route} ${code}`);
    }
  }
});

test('middleware de bearer token', async () => {
  const check = async (token, code, expected) => {
    const body = await call('GET', '/verify', token);
    assert.strictEqual(body.error, code);
    assert.strictEqual(body.require_reauth, expected, code);
  };
  await check(null, 'MISSING_TOKEN', false);
  await check('temporal', 'INVALID_TOKEN_TYPE', false);
  await check('expirado', 'TOKEN_EXPIRED', false);
  await check('invalido', 'INVALID_TOKEN', false);
  session = null;
  await check('valido', 'SESSION_NOT_FOUND', true);
  user = null;
  await check('valido', 'USER_NOT_FOUND', true);
});
