#!/usr/bin/env node

/**
 * Comprueba los secretos sin mostrar sus valores ni conectar a la base de datos
 * Uso (desde la raíz del proyecto): node scripts/check-secrets.js
 */

const crypto = require('crypto');

// En modo test la configuración se carga sin terminar el proceso ante secretos
// inválidos. dotenv no sobrescribe variables ya definidas
process.env.NODE_ENV = 'test';
const { validateSecrets } = require('../src/config/config');

const problems = validateSecrets(process.env);

console.log('\nEstado de los secretos:');
for (const name of ['JWT_SECRET', 'SESSION_SECRET', 'ENCRYPTION_KEY']) {
  const problem = problems.find(p => p.name === name);
  console.log(problem ? `  ${name}: ${problem.status} (${problem.reason})` : `  ${name}: OK`);
}

// Informativo: la contraseña de ejemplo de la BD no impide el arranque
const PUBLISHED_DB_PASSWORD_HASH = crypto.createHash('sha256').update('sso_general').digest('hex');
const dbPassword = process.env.DB_PASSWORD;
let dbStatus = 'OK';
if (!dbPassword) {
  dbStatus = 'AUSENTE';
} else if (crypto.createHash('sha256').update(dbPassword).digest('hex') === PUBLISHED_DB_PASSWORD_HASH) {
  dbStatus = 'PUBLICADO';
}
console.log(`  DB_PASSWORD: ${dbStatus}`);

process.exitCode = problems.length > 0 ? 1 : 0;
