#!/usr/bin/env node

/**
 * Script para agregar app_id a las aplicaciones existentes
 * Uso: node scripts/update-app-ids.js          (solo muestra los cambios)
 *      node scripts/update-app-ids.js --apply  (los escribe)
 */

const MAX_APP_ID = 255; // Longitud de la columna allowed_apps.app_id

// Generar app_id desde app_name (convertir a snake_case)
function generateAppId(appName) {
  return String(appName || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Eliminar acentos
    .replace(/[^a-z0-9]+/g, '_') // Reemplazar caracteres especiales con _
    .replace(/^_+|_+$/g, ''); // Eliminar _ al inicio y final
}

// Calcula y valida todos los cambios sin tocar la BD
function planAppIds(apps) {
  const changes = [];
  const unchanged = [];
  const errors = [];
  // La columna es única y la BD puede no distinguir mayúsculas
  const owners = new Map();

  for (const app of apps) {
    if (app.app_id) {
      unchanged.push(app);
      owners.set(app.app_id.toLowerCase(), app.app_name);
    }
  }

  for (const app of apps) {
    if (app.app_id) continue;

    const appId = generateAppId(app.app_name);
    if (!appId) {
      errors.push(`App "${app.app_name}" (id ${app.id}): el nombre genera un app_id vacío`);
    } else if (appId.length > MAX_APP_ID) {
      errors.push(`App "${app.app_name}" (id ${app.id}): el app_id supera ${MAX_APP_ID} caracteres`);
    } else if (owners.has(appId)) {
      errors.push(`App "${app.app_name}" (id ${app.id}): el app_id "${appId}" colisiona con el de "${owners.get(appId)}"`);
    } else {
      owners.set(appId, app.app_name);
      changes.push({ id: app.id, app_name: app.app_name, app_id: appId });
    }
  }

  return { changes, unchanged, errors };
}

// Con apply, lee y escribe en una misma transacción; ante un error no escribe nada
async function updateAppIds(db, { apply = false } = {}) {
  const run = async (conn) => {
    const query = conn('allowed_apps').select('*');
    const plan = planAppIds(await (apply ? query.forUpdate() : query));

    if (apply && plan.errors.length === 0) {
      for (const change of plan.changes) {
        await conn('allowed_apps')
          .where({ id: change.id })
          .update({ app_id: change.app_id });
      }
    }

    return plan;
  };

  return apply ? db.transaction(run) : run(db);
}

async function main(args) {
  const unknown = args.filter((arg) => arg !== '--apply');
  if (unknown.length > 0) {
    console.error(`❌ Parámetro desconocido: ${unknown.join(' ')}. Uso: node scripts/update-app-ids.js [--apply]`);
    process.exit(1);
  }
  const apply = args.includes('--apply');

  try {
    // Se carga aquí para que importar el módulo no abra la conexión
    const db = require('../src/config/database');
    const { changes, unchanged, errors } = await updateAppIds(db, { apply });

    for (const app of unchanged) {
      console.log(`ℹ️  App "${app.app_name}" ya tiene app_id: "${app.app_id}"`);
    }
    for (const change of changes) {
      console.log(`✅ App "${change.app_name}" -> app_id: "${change.app_id}"`);
    }

    if (errors.length > 0) {
      for (const error of errors) console.error(`❌ ${error}`);
      console.error('\n❌ No se modificó ninguna fila. Corrige los nombres o asigna esos app_id a mano.');
      process.exit(1);
    }

    if (changes.length > 0) {
      console.log('\n⚠️  Cada app_id debe coincidir con el que la app tiene en oauth_credentials.json.');
    }
    if (apply) {
      console.log(`\n✅ Actualización completada (${changes.length} filas)`);
    } else {
      console.log(`\nℹ️  Simulación: no se escribió nada (${changes.length} cambios pendientes). Usa --apply para escribir.`);
    }
    process.exit(0);
  } catch (error) {
    console.error('❌ Error actualizando app_ids:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  main(process.argv.slice(2));
}

module.exports = { generateAppId, planAppIds, updateAppIds };
