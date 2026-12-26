// SEC-05: la sesión web no debe persistir tokens de Google.
// No usa .env, credenciales, base de datos ni red externa.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

// Sustituir módulos antes de cargar el código de la aplicación
const stub = (relativePath, exports) => {
  const id = require.resolve(path.join(__dirname, '..', relativePath));
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

stub('src/config/config', {
  server: { nodeEnv: 'test' },
  google: { callbackUrl: 'http://localhost/auth/google/callback' },
  tokens: { bearerExpiry: 60, sessionMaxLifetime: 60 },
  jwt: { secret: 'prueba', algorithm: 'HS256' },
  encryption: { key: '00'.repeat(32) },
  rateLimit: { windowMs: 1000, maxRequests: 100 },
  redirect: { success: '/auth/success', failure: '/auth/failure' }
});
stub('src/config/database', () => {
  throw new Error('Las pruebas no deben consultar la BD');
});

const express = require('express');
const session = require('express-session');
const User = require('../src/models/User');
const AllowedApp = require('../src/models/AllowedApp');
const passportModule = require('../src/config/passportDynamic');
const authRoutes = require('../src/routes/auth');

const { passport, registerGoogleStrategy } = passportModule;

User.findByEmail = async (email) => ({ id: 7, email, name: 'Persona de Prueba' });
AllowedApp.findByAppId = async () => ({ is_active: true, privacy: 'all_info' });

const ACCESS_TOKEN = 'ya29.ACCESS-TOKEN-DE-PRUEBA';
const REFRESH_TOKEN = '1//REFRESH-TOKEN-DE-PRUEBA';
const EXPECTED = {
  id: 'google-123',
  email: 'persona@example.com',
  provider: 'google',
  appId: 'app_prueba'
};

// Estrategia real de la aplicación; solo se simulan las respuestas HTTP de Google
const strategyName = registerGoogleStrategy('app_prueba', {
  client_id: 'cliente-de-prueba',
  client_secret: 'secreto-de-prueba'
});
const strategy = passport._strategy(strategyName);
strategy._oauth2.getOAuthAccessToken = (code, params, callback) =>
  callback(null, ACCESS_TOKEN, REFRESH_TOKEN, {});
strategy._oauth2.get = (url, accessToken, callback) =>
  callback(null, JSON.stringify({
    sub: EXPECTED.id,
    email: EXPECTED.email,
    name: 'Persona de Prueba',
    given_name: 'Persona',
    family_name: 'de Prueba',
    picture: 'https://example.com/foto.jpg'
  }));

// MemoryStore guarda cada sesión como JSON, igual que express-mysql-session
const startApp = async (t) => {
  const store = new session.MemoryStore();
  const seen = {};
  const app = express();
  app.use(session({ secret: 'prueba', resave: false, saveUninitialized: false, store }));
  app.use(passport.initialize());
  app.use(passport.session());
  app.get('/callback', passport.authenticate(strategyName, { session: true }), (req, res) => {
    seen.callbackUser = req.user;
    res.end();
  });
  app.get('/probe', (req, res) => res.json({ user: req.user || null }));
  app.use('/auth', authRoutes);

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());

  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/callback?code=codigo-de-prueba`);
  assert.strictEqual(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const get = async (url) => (await fetch(base + url, { headers: { cookie } })).json();

  return { store, seen, get };
};

test('la sesión serializada no contiene tokens ni datos de perfil de Google', async (t) => {
  const { store, seen } = await startApp(t);
  const rows = Object.values(store.sessions);

  assert.strictEqual(rows.length, 1);
  t.diagnostic(`sesión serializada: ${rows[0]}`);
  for (const secret of [ACCESS_TOKEN, REFRESH_TOKEN, 'accessToken', 'refreshToken',
    'profile', 'foto.jpg', 'Persona']) {
    assert.ok(!rows[0].includes(secret), `la sesión contiene "${secret}"`);
  }
  assert.deepStrictEqual(JSON.parse(rows[0]).passport.user, EXPECTED);

  // Dentro de la petición del callback, req.user sigue completo
  assert.strictEqual(seen.callbackUser.accessToken, ACCESS_TOKEN);
  assert.strictEqual(seen.callbackUser.refreshToken, REFRESH_TOKEN);
  assert.strictEqual(seen.callbackUser.profile.id, EXPECTED.id);
});

test('una sesión antigua con tokens no los expone en req.user', async (t) => {
  const { store, get } = await startApp(t);
  const [sid] = Object.keys(store.sessions);
  const row = JSON.parse(store.sessions[sid]);
  row.passport.user = {
    ...EXPECTED,
    name: 'Persona de Prueba',
    accessToken: ACCESS_TOKEN,
    refreshToken: REFRESH_TOKEN,
    profile: { id: EXPECTED.id }
  };
  store.sessions[sid] = JSON.stringify(row);

  assert.deepStrictEqual((await get('/probe')).user, EXPECTED);
});

test('/auth/status responde igual con la sesión reducida', async (t) => {
  const { get } = await startApp(t);

  assert.deepStrictEqual(await get('/auth/status'), {
    success: true,
    authenticated: true,
    temporary: true,
    user: { email: EXPECTED.email, name: 'Persona de Prueba' }
  });
});

test('serializeUser y deserializeUser conservan solo id, email, provider y appId', () => {
  const full = {
    ...EXPECTED,
    accessToken: ACCESS_TOKEN,
    refreshToken: REFRESH_TOKEN,
    profile: {}
  };

  for (const fn of [passportModule.serializeUser, passportModule.deserializeUser]) {
    fn(full, (error, user) => {
      assert.ifError(error);
      assert.deepStrictEqual(user, EXPECTED);
    });
  }
});
