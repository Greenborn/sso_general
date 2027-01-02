const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');
const session = require('express-session');

// Secretos de prueba: la configuración los valida al cargar
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'j'.repeat(48);
process.env.SESSION_SECRET = 's'.repeat(48);
process.env.ENCRYPTION_KEY = 'a1'.repeat(32);

// Dobles: cargar src/app.js no debe conectar a la BD ni abrir su puerto
const stub = (id, exports) => {
  const filename = require.resolve(id);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
};
stub('../src/config/database', {});
stub('express-mysql-session', () => session.MemoryStore);

const listen = express.application.listen;
express.application.listen = () => {};
const app = require('../src/app');
express.application.listen = listen;
const authRoutes = require('../src/routes/auth');
const { version } = require('../package.json');

test('GET / publica la versión de package.json y rutas existentes', async (t) => {
  const server = listen.call(app, 0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const body = await new Promise((resolve, reject) => {
    http.get({ port: server.address().port, path: '/' }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });

  assert.equal(body.version, version);

  const listed = Object.keys(body.endpoints.authentication)
    .map((k) => k.split('?')[0]).sort();
  const existing = authRoutes.stack.filter((l) => l.route)
    .map((l) => `${Object.keys(l.route.methods)[0].toUpperCase()} /auth${l.route.path}`).sort();
  assert.deepStrictEqual(listed, existing);
});
