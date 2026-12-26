const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'src/config/config.js');

// Directorio vacío: las pruebas no leen el .env del proyecto
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sso-config-'));
process.chdir(tmp);
process.env.NODE_ENV = 'test';
const { validateSecrets } = require(CONFIG);
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const random = () => crypto.randomBytes(32).toString('hex');
const validEnv = () => ({ JWT_SECRET: random(), SESSION_SECRET: random(), ENCRYPTION_KEY: random() });
const baseEnv = () => ({
  PATH: process.env.PATH,
  DB_HOST: 'h', DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p',
  GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x'
});
const load = (env, cwd = tmp) =>
  spawnSync(process.execPath, ['-e', `require(${JSON.stringify(CONFIG)})`], { cwd, env, encoding: 'utf8' });

// Valor publicado, tomado del propio historial de ejemplos
const PUBLISHED_KEY = '0123456789abcdef'.repeat(4);

test('validateSecrets acepta secretos generados', () => {
  assert.deepStrictEqual(validateSecrets(validEnv()), []);
});

test('validateSecrets detecta ausentes, débiles, publicados e iguales', () => {
  const status = env => validateSecrets(env).map(p => `${p.name}:${p.status}`);

  assert.deepStrictEqual(status({}), ['JWT_SECRET:AUSENTE', 'SESSION_SECRET:AUSENTE', 'ENCRYPTION_KEY:AUSENTE']);
  assert.deepStrictEqual(status({ ...validEnv(), JWT_SECRET: 'corto' }), ['JWT_SECRET:DÉBIL']);
  assert.deepStrictEqual(status({ ...validEnv(), ENCRYPTION_KEY: 'z'.repeat(64) }), ['ENCRYPTION_KEY:DÉBIL']);
  assert.deepStrictEqual(status({ ...validEnv(), ENCRYPTION_KEY: PUBLISHED_KEY.toUpperCase() }), ['ENCRYPTION_KEY:PUBLICADO']);
  assert.deepStrictEqual(
    status({ ...validEnv(), JWT_SECRET: 'your_jwt_secret_key_here_at_least_32_characters' }),
    ['JWT_SECRET:PUBLICADO']
  );
  const same = random();
  assert.deepStrictEqual(
    status({ ...validEnv(), JWT_SECRET: same, SESSION_SECRET: same }),
    ['JWT_SECRET:DÉBIL', 'SESSION_SECRET:DÉBIL']
  );
});

test('los problemas no contienen valores', () => {
  const env = { JWT_SECRET: 'valor-corto-secreto', SESSION_SECRET: PUBLISHED_KEY, ENCRYPTION_KEY: 'no-hex-secreto' };
  const output = JSON.stringify(validateSecrets(env));
  Object.values(env).forEach(value => assert.ok(!output.includes(value)));
});

test('sin NODE_ENV y sin secretos la carga falla', () => {
  assert.notStrictEqual(load({ PATH: process.env.PATH }).status, 0);
});

test('NODE_ENV desconocido falla', () => {
  assert.notStrictEqual(load({ ...baseEnv(), ...validEnv(), NODE_ENV: 'staging' }).status, 0);
});

test('development rechaza valores publicados sin mostrarlos', () => {
  const result = load({ ...baseEnv(), ...validEnv(), NODE_ENV: 'development', ENCRYPTION_KEY: PUBLISHED_KEY });
  assert.strictEqual(result.status, 1);
  assert.ok(!(result.stdout + result.stderr).includes(PUBLISHED_KEY));
});

test('con secretos generados carga sin mostrar valores', () => {
  for (const NODE_ENV of ['development', 'production']) {
    const secrets = validEnv();
    const result = load({ ...baseEnv(), ...secrets, NODE_ENV });
    assert.strictEqual(result.status, 0, result.stderr);
    Object.values(secrets).forEach(value => assert.ok(!(result.stdout + result.stderr).includes(value)));
  }
});

test('avisa si el entorno difiere de .env y si los permisos son amplios', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'env-'));
  const fileValue = random();
  const secrets = validEnv();
  fs.writeFileSync(path.join(dir, '.env'), `JWT_SECRET=${fileValue}\n`);
  fs.chmodSync(path.join(dir, '.env'), 0o644);

  const result = load({ ...baseEnv(), ...secrets, NODE_ENV: 'development' }, dir);
  const output = result.stdout + result.stderr;

  assert.strictEqual(result.status, 0, result.stderr);
  assert.match(output, /JWT_SECRET: el valor del entorno/);
  assert.match(output, /\.env es accesible/);
  assert.ok(!output.includes(fileValue) && !output.includes(secrets.JWT_SECRET));
});
