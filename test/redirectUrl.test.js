const { test } = require('node:test');
const assert = require('node:assert');
const { buildRedirectUrl } = require('../src/utils/redirectUrl');

const simples = { token: 'abc123', unique_id: 'dispositivo-1' };
const cola = 'token=abc123&unique_id=dispositivo-1';

test('conserva el formato actual con valores simples', () => {
  const casos = [
    ['https://app/cb', `https://app/cb?${cola}`],
    ['https://app/cb?x=1', `https://app/cb?x=1&${cola}`],
    ['https://app/#/login', `https://app/#/login?${cola}`],
    ['https://app/#/login?x=1', `https://app/#/login?x=1&${cola}`],
    ['https://app/?x=1#/login', `https://app/?x=1#/login&${cola}`]
  ];

  for (const [entrada, esperado] of casos) {
    assert.strictEqual(buildRedirectUrl(entrada, simples), esperado);
  }
});

test('unique_id no puede inyectar parámetros ni fragmento', () => {
  const uniqueId = 'a&token=X#y';
  const url = new URL(buildRedirectUrl('https://app/cb', { token: 'VICTIMA', unique_id: uniqueId }));

  assert.deepStrictEqual(url.searchParams.getAll('token'), ['VICTIMA']);
  assert.strictEqual(url.searchParams.get('unique_id'), uniqueId);
  assert.strictEqual(url.hash, '');
});

test('tampoco dentro de un fragmento #/ruta', () => {
  const uniqueId = 'a&token=X#y ?=%+ñ';
  const final = buildRedirectUrl('https://app/#/login', { token: 'VICTIMA', unique_id: uniqueId });
  const params = new URLSearchParams(final.slice(final.indexOf('?') + 1));

  assert.ok(final.startsWith('https://app/#/login?token=VICTIMA&unique_id='));
  assert.strictEqual(final.split('#').length, 2);
  assert.deepStrictEqual(params.getAll('token'), ['VICTIMA']);
  assert.strictEqual(params.get('unique_id'), uniqueId);
});

test('codifica también los nombres y admite un objeto vacío', () => {
  assert.strictEqual(buildRedirectUrl('https://app/cb', { 'a&b': 'c' }), 'https://app/cb?a%26b=c');
  assert.strictEqual(buildRedirectUrl('https://app/cb', {}), 'https://app/cb');
});
