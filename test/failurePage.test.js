// Validación del código de error en /auth/failure.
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

stub('src/middleware/auth', { isAuthenticated: pass, verifyBearerToken: pass, optionalBearerToken: pass });
stub('src/services/authService', {});
stub('src/models/AuditLog', {});
stub('src/config/config', { redirect: { failure: '/auth/failure', success: '/auth/success' } });
stub('src/middleware/validation', { validateOAuthParams: pass, extractRequestInfo: pass });
stub('src/middleware/rateLimiter', { authLimiter: pass, verifyLimiter: pass });
stub('src/config/passportDynamic', { passport: {}, registerGoogleStrategy: () => {}, getStrategyName: () => {} });
stub('src/models/AllowedApp', {});
stub('src/models/User', {});

const { FAILURE_MESSAGES, DEFAULT_FAILURE, escapeHtml } = require('../src/utils/errorPage');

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

const get = async (query) => {
  const res = await fetch(`${base}/failure${query}`);
  return { status: res.status, html: await res.text() };
};

test('objeto, propiedades heredadas, texto libre y ausencia muestran UNKNOWN_ERROR', async () => {
  const queries = ['', '?error[toString]=1', '?error=constructor', '?error=__proto__',
    '?error=Llame%20al%20555', '?error=AUTH_ERROR&error=AUTH_ERROR', '?error=MISSING_PARAMS'];
  for (const query of queries) {
    const { status, html } = await get(query);
    assert.strictEqual(status, 401, query);
    assert.ok(html.includes('UNKNOWN_ERROR'), query);
    assert.ok(html.includes(escapeHtml(DEFAULT_FAILURE.title)), query);
    assert.ok(!/Llame|constructor|undefined|MISSING_PARAMS/.test(html), query);
  }
});

test('los códigos conocidos se muestran con su mensaje', async () => {
  for (const [code, info] of Object.entries(FAILURE_MESSAGES)) {
    const { status, html } = await get(`?error=${code}`);
    assert.strictEqual(status, 401);
    assert.ok(html.includes(code), code);
    assert.ok(html.includes(escapeHtml(info.title)), code);
    assert.ok(html.includes(escapeHtml(info.message)), code);
  }
});
