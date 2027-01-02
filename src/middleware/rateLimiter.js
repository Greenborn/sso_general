const { isIP } = require('net');
const rateLimit = require('express-rate-limit');
const config = require('../config/config');

const isLoopbackIp = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

const normalizarIp = (ip) => String(ip || '').trim().toLowerCase().replace(/^::ffff:/, '');

// Backends propios que consultan en nombre de sus usuarios (IPs separadas por comas)
const trustedBackends = new Set(
  String(process.env.TRUSTED_BACKEND_IPS || '').split(',').map(normalizarIp).filter(Boolean)
);

// IP del usuario, para el límite y la auditoría. X-Client-IP solo vale si lo envía un backend autorizado:
// de cualquier otro origen es falsificable
const limitIp = (req) => {
  const origin = req.ip || req.socket?.remoteAddress;
  const forwarded = req.headers?.['x-client-ip'];
  // Sin zona IPv6 ('%...'): su longitud es libre y no cabe en las columnas ip_address
  if (forwarded && isIP(forwarded) && !forwarded.includes('%') && trustedBackends.has(normalizarIp(origin))) return forwarded;
  return origin;
};

// Con 'trust proxy' = 'loopback', req.ip solo sale de X-Forwarded-For si la conexión es local
const isLocalhost = (req) => isLoopbackIp(limitIp(req));

// ipKeyGenerator (express-rate-limit 8) agrupa las IPv6 por subred
const keyGenerator = (req) => {
  const ip = limitIp(req) || 'unknown';
  return rateLimit.ipKeyGenerator ? rateLimit.ipKeyGenerator(ip) : ip;
};

let missingForwardedForWarned = false;

/**
 * Avisa (una sola vez) si llega una petición que parece pasar por un proxy local sin
 * X-Forwarded-For: en ese caso el tráfico externo se ve como 127.0.0.1 y queda exento
 * de los límites. No bloquea la petición, para no compartir un único límite entre todos.
 */
const warnMissingForwardedFor = (req, res, next) => {
  const { headers } = req;

  if (!missingForwardedForWarned &&
      isLoopbackIp(req.socket?.remoteAddress) &&
      !headers['x-forwarded-for']) {
    // Indicios de proxy: sus cabeceras, "Connection: upgrade" sin Upgrade o un Host no local
    const looksProxied = Boolean(headers['x-real-ip'] || headers['x-forwarded-proto']) ||
      (headers.connection?.toLowerCase() === 'upgrade' && !headers.upgrade) ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(headers.host || 'localhost');

    if (looksProxied) {
      missingForwardedForWarned = true;
      console.warn('⚠️  Advertencia: petición vía proxy local sin X-Forwarded-For.');
      console.warn('    Los clientes externos se ven como 127.0.0.1 y no se les aplica rate limiting.');
      console.warn('    Agrega "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;" en Nginx (ver INSTALL.md)');
    }
  }

  next();
};

const skipRateLimit = (req) => {
  return isLocalhost(req) || (config.server.nodeEnv === 'development' && process.env.DISABLE_RATE_LIMIT === 'true');
};

/**
 * Rate limiter general para todas las rutas
 */
const generalLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxRequests,
  message: {
    success: false,
    message: 'Demasiadas peticiones, por favor intente más tarde',
    error: 'RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator,
  skip: skipRateLimit
});

/**
 * Rate limiter estricto para endpoints de autenticación
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 10, // 10 intentos
  message: {
    success: false,
    message: 'Demasiados intentos de autenticación, por favor intente más tarde',
    error: 'AUTH_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator,
  skip: skipRateLimit
});

/**
 * Rate limiter para verificación de tokens
 */
const verifyLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minuto
  max: 60, // 60 peticiones por minuto
  message: {
    success: false,
    message: 'Demasiadas verificaciones de token',
    error: 'VERIFY_RATE_LIMIT_EXCEEDED'
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator,
  skip: skipRateLimit
});

module.exports = {
  generalLimiter,
  authLimiter,
  verifyLimiter,
  warnMissingForwardedFor,
  limitIp
};
