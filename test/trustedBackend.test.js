const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');

// La conexión de prueba es local: trust proxy permite simular la IP del backend con X-Forwarded-For
process.env.TRUSTED_BACKEND_IPS = '203.0.113.10';
// Secretos de prueba: la configuración los valida al cargar
process.env.JWT_SECRET = 'j'.repeat(48);
process.env.SESSION_SECRET = 's'.repeat(48);
process.env.ENCRYPTION_KEY = 'a1'.repeat(32);
const { verifyLimiter } = require('../src/middleware/rateLimiter');

test('el límite se cuenta por usuario solo si el backend está autorizado', async (t) => {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.get('/', verifyLimiter, (req, res) => res.end());
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const restantes = (origen, cliente) => new Promise((resolve, reject) => {
    http.get({
      port: server.address().port,
      headers: { 'x-forwarded-for': origen, ...(cliente ? { 'x-client-ip': cliente } : {}) }
    }, (res) => { res.resume(); resolve(Number(res.headers['ratelimit-remaining'])); }).on('error', reject);
  });

  assert.equal(await restantes('203.0.113.10', '198.51.100.1'), 59);
  assert.equal(await restantes('203.0.113.10', '198.51.100.2'), 59);
  assert.equal(await restantes('203.0.113.10', '198.51.100.1'), 58);
  // Origen no autorizado: cambiar la cabecera no da un cupo nuevo
  assert.equal(await restantes('192.0.2.7', '198.51.100.3'), 59);
  assert.equal(await restantes('192.0.2.7', '198.51.100.4'), 58);
});
