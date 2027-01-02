const test = require('node:test');
const assert = require('node:assert');

process.env.TRUSTED_BACKEND_IPS = '203.0.113.10';
// Secretos de prueba: la configuración los valida al cargar
process.env.JWT_SECRET = 'j'.repeat(48);
process.env.SESSION_SECRET = 's'.repeat(48);
process.env.ENCRYPTION_KEY = 'a1'.repeat(32);
// Doble del modelo: validation.js no debe abrir una conexión a la BD
const modelo = require.resolve('../src/models/AllowedApp');
require.cache[modelo] = { id: modelo, filename: modelo, loaded: true, exports: {} };
const { extractRequestInfo } = require('../src/middleware/validation');

const ipRegistrada = (ip, cliente) => {
  const req = {
    ip,
    socket: { remoteAddress: '127.0.0.1' },
    headers: cliente === undefined ? {} : { 'x-client-ip': cliente }
  };
  extractRequestInfo(req, {}, () => {});
  return req.clientIp;
};

test('con un backend autorizado se registra la IP del usuario', () => {
  assert.equal(ipRegistrada('203.0.113.10', '198.51.100.1'), '198.51.100.1');
  assert.equal(ipRegistrada('::ffff:203.0.113.10', '2001:db8::1'), '2001:db8::1');
});

test('desde cualquier otro origen se ignora la cabecera', () => {
  assert.equal(ipRegistrada('192.0.2.7', '198.51.100.1'), '192.0.2.7');
});

test('un valor no válido no sustituye la IP de origen', () => {
  for (const valor of [undefined, '', 'basura', '198.51.100.1, 198.51.100.2', `fe80::1%${'a'.repeat(60)}`]) {
    assert.equal(ipRegistrada('203.0.113.10', valor), '203.0.113.10');
  }
  assert.equal(ipRegistrada('basura'), '127.0.0.1');
});
