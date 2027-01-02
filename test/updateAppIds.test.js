// update-app-ids.js valida todos los app_id antes de escribir y solo escribe con apply.
// No usa .env, credenciales, base de datos ni red.
const test = require('node:test');
const assert = require('node:assert');

const { generateAppId, planAppIds, updateAppIds } = require('../scripts/update-app-ids');

// Doble de knex: registra las escrituras y si hubo transacción
const fakeDb = (rows) => {
  const log = { updates: [], transactions: 0, locked: false };
  const conn = () => ({
    select: () => {
      const result = Promise.resolve(rows);
      result.forUpdate = () => {
        log.locked = true;
        return Promise.resolve(rows);
      };
      return result;
    },
    where: ({ id }) => ({ update: async (data) => { log.updates.push({ id, ...data }); } })
  });
  conn.transaction = async (run) => {
    log.transactions += 1;
    return run(conn);
  };
  return { db: conn, log };
};

const app = (id, appName, appId = null) => ({ id, app_name: appName, app_id: appId });

test('genera snake_case sin acentos', () => {
  assert.strictEqual(generateAppId('  Mi Aplicación (Móvil) '), 'mi_aplicacion_movil');
});

test('detecta colisiones entre nombres parecidos', () => {
  const { errors } = planAppIds([app(1, 'Mi App'), app(2, 'mi-app')]);
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /colisiona/);
});

test('detecta colisiones con un app_id ya asignado, aunque esté después', () => {
  const { errors } = planAppIds([app(1, 'Mi App'), app(2, 'Otra', 'MI_APP')]);
  assert.strictEqual(errors.length, 1);
});

test('rechaza un app_id vacío o demasiado largo', () => {
  const { errors, changes } = planAppIds([app(1, 'Приложение'), app(2, 'a'.repeat(256))]);
  assert.strictEqual(errors.length, 2);
  assert.strictEqual(changes.length, 0);
});

test('con una colisión no se modifica ninguna fila', async () => {
  const { db, log } = fakeDb([app(1, 'Válida'), app(2, 'Mi App'), app(3, 'mi app')]);
  const { errors } = await updateAppIds(db, { apply: true });
  assert.strictEqual(errors.length, 1);
  assert.deepStrictEqual(log.updates, []);
});

test('sin apply no se escribe', async () => {
  const { db, log } = fakeDb([app(1, 'Mi App')]);
  const { changes } = await updateAppIds(db);
  assert.strictEqual(changes.length, 1);
  assert.deepStrictEqual(log.updates, []);
});

test('con apply escribe en una transacción solo las filas sin app_id', async () => {
  const { db, log } = fakeDb([app(1, 'Mi App'), app(2, 'Otra', 'otra')]);
  await updateAppIds(db, { apply: true });
  assert.strictEqual(log.transactions, 1);
  assert.strictEqual(log.locked, true);
  assert.deepStrictEqual(log.updates, [{ id: 1, app_id: 'mi_app' }]);
});
