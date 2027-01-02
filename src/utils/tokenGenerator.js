const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('../config/config');

/**
 * Genera un token JWT temporal (después de OAuth)
 * @param {Object} payload - Datos a incluir en el token
 * @param {number} expiresIn - Tiempo de expiración en segundos
 * @returns {string} Token JWT
 */
function generateTemporalToken(payload, expiresIn = config.tokens.temporalExpiry) {
  // jti: cada token temporal es distinto (son de un solo uso)
  return jwt.sign({ ...payload, jti: crypto.randomUUID() }, config.jwt.secret, {
    algorithm: config.jwt.algorithm,
    expiresIn: expiresIn
  });
}

/**
 * Genera un token Bearer de larga duración
 * @param {Object} payload - Datos a incluir en el token
 * @param {number} expiresIn - Tiempo de expiración en segundos
 * @returns {string} Token JWT
 */
function generateBearerToken(payload, expiresIn = config.tokens.bearerExpiry) {
  return jwt.sign(payload, config.jwt.secret, {
    algorithm: config.jwt.algorithm,
    expiresIn: expiresIn
  });
}

/**
 * Verifica y decodifica un token JWT
 * @param {string} token - Token a verificar
 * @returns {Object} Payload decodificado
 * @throws {Error} Si el token es inválido o expirado
 */
function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwt.secret, {
      algorithms: [config.jwt.algorithm]
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('TOKEN_EXPIRED');
    }
    if (error.name === 'JsonWebTokenError') {
      throw new Error('INVALID_TOKEN');
    }
    throw error;
  }
}

/**
 * Verifica la firma de un token ignorando únicamente su expiración
 * @param {string} token - Token a verificar
 * @returns {Object} Payload decodificado
 * @throws {Error} INVALID_TOKEN si la firma o el formato no son válidos
 */
function verifyTokenIgnoringExpiration(token) {
  try {
    return jwt.verify(token, config.jwt.secret, {
      algorithms: [config.jwt.algorithm],
      ignoreExpiration: true
    });
  } catch (error) {
    throw new Error('INVALID_TOKEN');
  }
}

/**
 * Genera un hash único para identificar tokens
 * @param {string} token - Token a hashear
 * @returns {string} Hash del token
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = {
  generateTemporalToken,
  generateBearerToken,
  verifyToken,
  verifyTokenIgnoringExpiration,
  hashToken
};
