/**
 * Errores de sesión que solo se resuelven volviendo a iniciar sesión.
 * TOKEN_EXPIRED no está: se resuelve con /auth/renew.
 */
const REAUTH_ERRORS = new Set([
  'GOOGLE_SESSION_EXPIRED',
  'SESSION_EXPIRED',
  'SESSION_NOT_FOUND',
  'USER_NOT_FOUND'
]);

const requiresReauth = (code) => REAUTH_ERRORS.has(code);

module.exports = { requiresReauth };
