const db = require('../config/database');

// Margen antes de borrar un registro vencido (desfases de reloj entre instancias)
const PURGE_MARGIN_MS = 60 * 60 * 1000;

class UsedTemporalToken {
  /**
   * Registra un token temporal como usado. La clave primaria hace atómico el
   * consumo: de varios pedidos simultáneos solo uno inserta.
   * Devuelve false si ya estaba registrado
   */
  static async consume(tokenHash, expiresAt) {
    try {
      await db('used_temporal_tokens').insert({ token_hash: tokenHash, expires_at: expiresAt });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        return false;
      }
      throw error;
    }

    // Limpieza de registros de tokens ya vencidos; un fallo no afecta al login
    try {
      await db('used_temporal_tokens')
        .where('expires_at', '<', new Date(Date.now() - PURGE_MARGIN_MS))
        .delete();
    } catch (error) {
      console.error('Error limpiando tokens temporales usados:', error.code || error.name);
    }

    return true;
  }
}

module.exports = UsedTemporalToken;
