const dotenv = require('dotenv');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

dotenv.config();

// Entorno: si NODE_ENV no está definido se asume producción (fallar cerrado)
const VALID_ENVS = ['development', 'test', 'production'];
const nodeEnv = process.env.NODE_ENV || 'production';
if (!VALID_ENVS.includes(nodeEnv)) {
  console.error(`❌ NODE_ENV no válido. Valores aceptados: ${VALID_ENVS.join(', ')}`);
  process.exit(1);
}
// Express y otras librerías leen NODE_ENV directamente
process.env.NODE_ENV = nodeEnv;

// --- Validación de secretos ---

// SHA-256 de los valores publicados en el repositorio (HEAD e historial):
// .env.example, config.js, encryption.js, README.md e INSTALL.md
const PUBLISHED_SECRET_HASHES = new Set([
  'a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e',
  '5478ff0e280583d643a448a5436bd9d1701e084898793c4f177924d41ec7e7c5',
  '5bea29b89f2d4a1879cba7b460c739be4cdcab54af743b919f5c68c44418a49b',
  '23818b46fd0c668313687486545053da7cebb762f9b1423a60102e8f8ea53849',
  '480a0d0b177212a6a5687f2b4154da602573bc6cde062c64f5e65919a5ba18dd',
  'db34d332a8a8a896acaf485a42ce798cc9bbcd096d14bec3832482fef23f437d',
  'b586db4349d84df7ca32f86331bff54b61a9419d06deb0bd8003bd1f9eb701a8',
  'd98938c02bc37e25f6654079b358d93cc72ccdadba1b4681fe682825685e98f5',
  '1b627187685ee044cc0e4172b4ad5504be82ebc13b70fe171e05d7e7db22f10a'
]);

const SECRET_NAMES = ['JWT_SECRET', 'SESSION_SECRET', 'ENCRYPTION_KEY'];
const MIN_SECRET_LENGTH = 32;

function isPublished(value) {
  // La clave hexadecimal es equivalente en mayúsculas y minúsculas
  return [value, value.toLowerCase()].some(candidate =>
    PUBLISHED_SECRET_HASHES.has(crypto.createHash('sha256').update(candidate).digest('hex'))
  );
}

/**
 * Valida los secretos de un conjunto de variables de entorno. No incluye valores.
 * @param {object} env - Variables de entorno (ej: process.env)
 * @returns {Array<{name: string, status: string, reason: string}>} Problemas encontrados
 */
function validateSecrets(env) {
  const problems = [];
  const add = (name, status, reason) => problems.push({ name, status, reason });

  for (const name of SECRET_NAMES) {
    const value = env[name];
    if (!value) {
      add(name, 'AUSENTE', 'no está definido');
    } else if (isPublished(value)) {
      add(name, 'PUBLICADO', 'es un valor publicado en el repositorio');
    } else if (name === 'ENCRYPTION_KEY') {
      if (!/^[0-9a-f]{64}$/i.test(value)) {
        add(name, 'DÉBIL', 'debe tener exactamente 64 caracteres hexadecimales');
      }
    } else if (value.length < MIN_SECRET_LENGTH) {
      add(name, 'DÉBIL', `debe tener al menos ${MIN_SECRET_LENGTH} caracteres`);
    } else if (value === env[name === 'JWT_SECRET' ? 'SESSION_SECRET' : 'JWT_SECRET']) {
      add(name, 'DÉBIL', 'JWT_SECRET y SESSION_SECRET deben ser distintos');
    }
  }

  return problems;
}

// --- Avisos sobre el entorno y los archivos sensibles (nunca muestran valores) ---

const SENSITIVE_VARS = [...SECRET_NAMES, 'DB_PASSWORD', 'GOOGLE_CLIENT_SECRET'];

// El entorno del proceso prevalece sobre .env: avisar si difieren
function warnEnvOverrides() {
  let fileVars;
  try {
    fileVars = dotenv.parse(fs.readFileSync(path.resolve('.env')));
  } catch (err) {
    return; // Sin .env legible no hay nada que comparar
  }
  for (const name of SENSITIVE_VARS) {
    if (fileVars[name] !== undefined && fileVars[name] !== process.env[name]) {
      console.warn(`⚠️ ${name}: el valor del entorno del proceso es distinto al de .env (se usa el del entorno)`);
    }
  }
}

function warnFilePermissions(filePath) {
  try {
    if (fs.statSync(path.resolve(filePath)).mode & 0o077) {
      console.warn(`⚠️ ${path.basename(filePath)} es accesible por grupo u otros. Ejecutar: chmod 600 ${path.basename(filePath)}`);
    }
  } catch (err) {
    // El archivo no existe
  }
}

warnEnvOverrides();
warnFilePermissions('.env');
warnFilePermissions(process.env.OAUTH_CREDENTIALS_PATH || './oauth_credentials.json');

// Validación de variables requeridas en producción
if (nodeEnv === 'production') {
  const required = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'SESSION_SECRET',
    'JWT_SECRET',
    'ENCRYPTION_KEY',
    'DB_HOST',
    'DB_NAME',
    'DB_USER',
    'DB_PASSWORD'
  ];
  
  const missing = required.filter(key => !process.env[key]);
  if (missing.length > 0) {
    console.error('❌ Variables de entorno requeridas faltantes:', missing.join(', '));
    process.exit(1);
  }
}

if (nodeEnv !== 'test') {
  const problems = validateSecrets(process.env);
  if (problems.length > 0) {
    console.error('❌ Secretos no válidos:');
    problems.forEach(({ name, reason }) => console.error(`   - ${name}: ${reason}`));
    console.error('   Generar valores nuevos con: node scripts/generate-keys.js');
    process.exit(1);
  }
}

// --- OAuth Credentials Loader ---
// Ruta al archivo de credenciales OAuth
const OAUTH_CREDENTIALS_PATH = process.env.OAUTH_CREDENTIALS_PATH || './oauth_credentials.json';

// Cargar credenciales OAuth
let oauthCredentials = {};
try {
  const credentialsPath = path.resolve(OAUTH_CREDENTIALS_PATH);
  if (fs.existsSync(credentialsPath)) {
    oauthCredentials = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
    console.log('✅ Credenciales OAuth cargadas correctamente');
  } else {
    console.warn('⚠️ Archivo oauth_credentials.json no encontrado');
  }
} catch (err) {
  // El mensaje de JSON.parse puede contener fragmentos del archivo
  console.error('❌ Error cargando oauth_credentials.json:', err.code || err.name);
}

/**
 * Obtiene las credenciales OAuth para una app y proveedor
 * @param {string} idApp - ID de la app (ej: busquedas_pet_app)
 * @param {string} provider - Proveedor (ej: google, meta)
 * @returns {object|null} Credenciales o null si no existen
 */
function getOAuthCredentials(idApp, provider) {
  if (
    oauthCredentials[idApp] &&
    oauthCredentials[idApp][provider]
  ) {
    return oauthCredentials[idApp][provider];
  }
  return null;
}

/**
 * Lee un entero positivo del entorno. Termina el proceso si el valor es inválido.
 * @param {string} name - Nombre de la variable (el error no muestra su valor)
 * @param {number} defaultValue - Valor usado si la variable falta o está vacía
 * @returns {number}
 */
function positiveInt(name, defaultValue) {
  const raw = (process.env[name] || '').trim();
  if (!raw) return defaultValue;

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value === 0) {
    console.error(`❌ ${name} no válido: debe ser un entero positivo`);
    process.exit(1);
  }
  return value;
}

// Configuración principal
const config = {
  server: {
    port: process.env.PORT || 3000,
    nodeEnv
  },
  
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    name: process.env.DB_NAME || 'sso_general',
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD
  },
  
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/auth/google/callback'
  },
  
  session: {
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: nodeEnv === 'production',
      httpOnly: true,
      // 'lax': el callback de Google es una navegación cross-site y necesita la cookie
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000 // 24 horas
    }
  },
  
  jwt: {
    secret: process.env.JWT_SECRET,
    algorithm: process.env.JWT_ALGORITHM || 'HS256'
  },
  
  tokens: {
    temporalExpiry: positiveInt('TEMPORAL_TOKEN_EXPIRY', 600), // 10 minutos
    // app_id (separados por comas, o *) obligados a enviar unique_id en /auth/login
    loginUniqueIdRequiredApps: (process.env.LOGIN_UNIQUE_ID_REQUIRED_APPS || '')
      .split(',').map(appId => appId.trim()).filter(Boolean),
    bearerExpiry: positiveInt('BEARER_TOKEN_EXPIRY', 86400), // 24 horas
    // Duración absoluta máxima de una sesión, contada desde su creación
    sessionMaxLifetime: positiveInt('SESSION_MAX_LIFETIME', 2592000) // 30 días
  },
  
  encryption: {
    key: process.env.ENCRYPTION_KEY
  },
  
  rateLimit: {
    windowMs: positiveInt('RATE_LIMIT_WINDOW_MS', 900000), // 15 minutos
    maxRequests: positiveInt('RATE_LIMIT_MAX_REQUESTS', 100)
  },
  
  redirect: {
    success: process.env.SUCCESS_REDIRECT_URL || '/auth/success',
    failure: process.env.FAILURE_REDIRECT_URL || '/auth/failure'
  },
  
  baseUrl: process.env.BASE_URL || 'http://localhost:3000'
};

module.exports = config;
module.exports.getOAuthCredentials = getOAuthCredentials;
module.exports.validateSecrets = validateSecrets;