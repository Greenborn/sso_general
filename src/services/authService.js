const User = require('../models/User');
const Session = require('../models/Session');
const AuditLog = require('../models/AuditLog');
const UsedTemporalToken = require('../models/UsedTemporalToken');
const GoogleService = require('./googleService');
const { 
  generateTemporalToken, 
  generateBearerToken, 
  verifyToken,
  verifyTokenIgnoringExpiration,
  hashToken
} = require('../utils/tokenGenerator');
const config = require('../config/config');

/**
 * Servicio de autenticación
 */
class AuthService {
  /**
   * Procesa el callback de Google OAuth
   * Crea o actualiza usuario y genera token temporal
   */
  static async handleGoogleCallback(profile, accessToken, refreshToken, uniqueId, redirectUrl, appId) {
    try {
      const email = profile.emails[0].value;
      let user = await User.findByEmail(email);

      const userData = {
        googleId: profile.id,
        email: email,
        name: profile.displayName,
        firstName: profile.name.givenName,
        lastName: profile.name.familyName,
        photo: profile.photos[0]?.value,
        accessToken: accessToken,
        refreshToken: refreshToken,
        uniqueId: uniqueId
      };
      
        // Descargar y guardar la foto del usuario en user_data
        const fs = require('fs');
        const path = require('path');
        const axios = require('axios');
        let profileImgInt = null;
        if (profile.photos && profile.photos[0] && profile.photos[0].value) {
          try {
            const imgUrl = profile.photos[0].value;
            const ext = path.extname(imgUrl).split('?')[0] || '.jpg';
            const fileName = `user_${profile.id}_${Date.now()}${ext}`;
            const dirPath = path.join(__dirname, '../../user_data');
            if (!fs.existsSync(dirPath)) {
              fs.mkdirSync(dirPath, { recursive: true });
            }
            const filePath = path.join(dirPath, fileName);
            const response = await axios.get(imgUrl, { responseType: 'arraybuffer' });
            fs.writeFileSync(filePath, response.data);
            profileImgInt = fileName;
          } catch (err) {
            console.error('Error guardando imagen de usuario:', err);
          }
        }
      
        userData.profileImgInt = profileImgInt;

      if (!user) {
        // Crear nuevo usuario
        user = await User.create(userData);
      } else {
        // Actualizar usuario existente
        user = await User.update(user.id, userData);
      }

      // Generar token temporal incluyendo la URL de redirección y la app del flujo OAuth.
      // Sin datos personales: el payload de un JWT es legible por quien lo tenga
      const temporalToken = generateTemporalToken({
        userId: user.id,
        uniqueId: uniqueId,
        redirectUrl: redirectUrl,
        appId: appId,
        type: 'temporal'
      });

      return {
        user,
        temporalToken
      };
    } catch (error) {
      console.error('Error en handleGoogleCallback:', error);
      throw error;
    }
  }

  /**
   * Autentica con token temporal y genera bearer token
   */
  static async loginWithTemporalToken(temporalToken, ipAddress, userAgent, uniqueId) {
    try {
      // Verificar token temporal
      const decoded = verifyToken(temporalToken);
      
      if (decoded.type !== 'temporal') {
        throw new Error('INVALID_TOKEN_TYPE');
      }

      // unique_id: si se envía debe coincidir; las apps de la lista están obligadas a enviarlo
      this.assertLoginUniqueId(decoded, uniqueId);

      const user = await User.findById(decoded.userId);
      if (!user || !user.is_active) {
        throw new Error('USER_NOT_FOUND');
      }

      // Un solo uso: consumir antes de emitir el bearer
      await this.consumeTemporalToken(temporalToken, decoded);

      // Generar bearer token
      const bearerToken = generateBearerToken({
        userId: user.id,
        type: 'bearer'
      });

      // Calcular fecha de expiración
      const expiresAt = new Date(Date.now() + config.tokens.bearerExpiry * 1000);

      // Crear sesión
      const tokenHash = hashToken(bearerToken);
      const session = await Session.create({
        userId: user.id,
        bearerTokenHash: tokenHash,
        uniqueId: decoded.uniqueId,
        appId: decoded.appId,
        expiresAt: expiresAt,
        ipAddress: ipAddress,
        userAgent: userAgent
      });

      // Log de auditoría
      await AuditLog.logLogin(
        user.id, 
        decoded.uniqueId, 
        ipAddress, 
        userAgent, 
        true,
        { sessionId: session.id }
      );

      // Obtener base64 de la imagen interna si existe
      let profileImgBase64 = null;
      if (user.profile_img_int) {
        const fs = require('fs');
        const path = require('path');
        const imgPath = path.join(__dirname, '../../user_data', user.profile_img_int);
        try {
          const imgData = fs.readFileSync(imgPath);
          profileImgBase64 = imgData.toString('base64');
        } catch (err) {
          profileImgBase64 = null;
        }
      }

      // Construir datos del usuario con restricciones de privacidad
      const userData = await this.buildUserData(user, profileImgBase64, session.app_id);

      return {
        bearerToken,
        expiresAt,
        user: userData
      };
    } catch (error) {
      // Log de error
      await AuditLog.logAuthError(null, ipAddress, userAgent, {
        error: error.message,
        token: 'temporal'
      });
      
      throw error;
    }
  }

  /**
   * Lanza UNIQUE_ID_MISMATCH si el unique_id no es el del flujo OAuth, o
   * MISSING_UNIQUE_ID si falta y la app del token está obligada a enviarlo
   */
  static assertLoginUniqueId(decoded, uniqueId) {
    if (uniqueId === undefined || uniqueId === null) {
      const required = config.tokens.loginUniqueIdRequiredApps || [];
      if (required.includes('*') || required.includes(decoded.appId)) {
        throw new Error('MISSING_UNIQUE_ID');
      }
      return;
    }

    if (!decoded.uniqueId || uniqueId !== decoded.uniqueId) {
      throw new Error('UNIQUE_ID_MISMATCH');
    }
  }

  /**
   * Marca el token temporal como usado. Falla cerrado: si no se puede registrar,
   * no hay login
   */
  static async consumeTemporalToken(temporalToken, decoded) {
    // Se identifica por la parte firmada (header.payload): variar la codificación
    // de la firma no genera un token "nuevo"
    const signedPart = temporalToken.split('.').slice(0, 2).join('.');
    let consumed;

    try {
      consumed = await UsedTemporalToken.consume(hashToken(signedPart), new Date(decoded.exp * 1000));
    } catch (error) {
      // Sin el detalle de la consulta: no debe llegar al cliente
      console.error('Error registrando token temporal usado:', error.code || error.name);
      throw new Error('LOGIN_UNAVAILABLE');
    }

    if (!consumed) {
      throw new Error('TOKEN_ALREADY_USED');
    }
  }

  /**
   * Verifica y extiende un bearer token
   */
  static async verifyAndExtendToken(bearerToken, ipAddress, userAgent, uniqueId) {
    try {
      // Verificar token JWT
      const decoded = verifyToken(bearerToken);
      
      if (decoded.type !== 'bearer') {
        throw new Error('INVALID_TOKEN_TYPE');
      }

      // Buscar sesión en BD
      const tokenHash = hashToken(bearerToken);
      const session = await Session.findByTokenHash(tokenHash);

      if (!session) {
        throw new Error('SESSION_NOT_FOUND');
      }

      // Validar unique_id
      if (!session.unique_id || session.unique_id !== uniqueId) {
        throw new Error('UNIQUE_ID_MISMATCH');
      }

      // Verificar usuario
      const user = await User.findById(decoded.userId);
      if (!user || !user.is_active) {
        await Session.revoke(session.id);
        throw new Error('USER_NOT_FOUND');
      }

      // Rechazar sesiones que superaron la duración absoluta
      this.assertWithinMaxLifetime(session);

      // Verificar si hay sesión de Google activa
      const hasGoogleSession = await GoogleService.hasActiveGoogleSession(user.id);

      if (!hasGoogleSession) {
        // No hay sesión de Google, no extender
        await AuditLog.logAuthorization(user.id, ipAddress, userAgent, false, {
          reason: 'NO_GOOGLE_SESSION',
          sessionId: session.id
        });
        
        throw new Error('GOOGLE_SESSION_EXPIRED');
      }

      // Extender expiración de la sesión sin superar la duración absoluta
      const newExpiresAt = this.limitExpiration(session);
      await Session.extendExpiration(session.id, newExpiresAt);

      // Log de auditoría
      await AuditLog.logTokenExtension(user.id, ipAddress, userAgent, {
        sessionId: session.id,
        newExpiresAt: newExpiresAt
      });

      // Obtener base64 de la imagen interna si existe
      let profileImgBase64 = null;
      if (user.profile_img_int) {
        const fs = require('fs');
        const path = require('path');
        const imgPath = path.join(__dirname, '../../user_data', user.profile_img_int);
        try {
          const imgData = fs.readFileSync(imgPath);
          profileImgBase64 = imgData.toString('base64');
        } catch (err) {
          profileImgBase64 = null;
        }
      }

      // Construir datos del usuario con restricciones de privacidad
      const userData = await this.buildUserData(user, profileImgBase64, session.app_id);

      return {
        valid: true,
        extended: true,
        expiresAt: newExpiresAt,
        user: userData
      };
    } catch (error) {
      // Log de error
      if (error.message !== 'GOOGLE_SESSION_EXPIRED') {
        await AuditLog.logAuthError(null, ipAddress, userAgent, {
          error: error.message,
          token: 'bearer'
        });
      }
      
      throw error;
    }
  }

  /**
   * Renueva un bearer token cuyo JWT haya expirado.
   * Decodifica el token sin verificar expiración, valida la sesión en BD,
   * revoca la sesión anterior y emite una nueva.
   */
  static async renewToken(bearerToken, ipAddress, userAgent, uniqueId) {
    try {
      // Verificar la firma ignorando solo la expiración
      const decoded = verifyTokenIgnoringExpiration(bearerToken);
      if (!decoded || !decoded.userId || decoded.type !== 'bearer') {
        throw new Error('INVALID_TOKEN');
      }

      // Buscar sesión por hash (sin filtrar por expires_at en BD)
      const tokenHash = hashToken(bearerToken);
      const session = await Session.findByTokenHashAll(tokenHash);

      if (!session) {
        throw new Error('SESSION_NOT_FOUND');
      }

      // La sesión debe pertenecer al usuario del token
      if (session.user_id !== decoded.userId) {
        throw new Error('SESSION_NOT_FOUND');
      }

      // Validar que la sesión en BD no esté vencida ni supere la duración absoluta
      this.assertNotExpired(session);

      // Validar unique_id
      if (!session.unique_id || session.unique_id !== uniqueId) {
        throw new Error('UNIQUE_ID_MISMATCH');
      }

      // Verificar que el usuario esté activo
      const user = await User.findById(decoded.userId);
      if (!user || !user.is_active) {
        throw new Error('USER_NOT_FOUND');
      }

      // Verificar sesión de Google activa
      const hasGoogleSession = await GoogleService.hasActiveGoogleSession(user.id);
      if (!hasGoogleSession) {
        await AuditLog.logAuthorization(user.id, ipAddress, userAgent, false, {
          reason: 'NO_GOOGLE_SESSION',
          sessionId: session.id
        });
        throw new Error('GOOGLE_SESSION_EXPIRED');
      }

      // Generar nuevo bearer token
      const newBearerToken = generateBearerToken({
        userId: user.id,
        type: 'bearer'
      });

      // La nueva expiración no supera la duración absoluta (created_at se conserva)
      const expiresAt = this.limitExpiration(session);

      // Actualizar la misma sesión con nuevo hash y expiración (evita INSERT duplicado)
      const newTokenHash = hashToken(newBearerToken);
      const renewedSession = await Session.renew(session.id, newTokenHash, expiresAt, ipAddress, userAgent);

      // Log de auditoría
      await AuditLog.logTokenExtension(user.id, ipAddress, userAgent, {
        sessionId: renewedSession.id,
        oldSessionId: session.id,
        renewed: true,
        newExpiresAt: expiresAt
      });

      // Imagen base64 si existe
      let profileImgBase64 = null;
      if (user.profile_img_int) {
        const fs = require('fs');
        const path = require('path');
        const imgPath = path.join(__dirname, '../../user_data', user.profile_img_int);
        try {
          const imgData = fs.readFileSync(imgPath);
          profileImgBase64 = imgData.toString('base64');
        } catch (err) {
          profileImgBase64 = null;
        }
      }

      return {
        bearerToken: newBearerToken,
        expiresAt: expiresAt,
        user: await this.buildUserData(user, profileImgBase64, session.app_id)
      };
    } catch (error) {
      if (error.message !== 'GOOGLE_SESSION_EXPIRED') {
        await AuditLog.logAuthError(null, ipAddress, userAgent, {
          error: error.message,
          token: 'bearer/renew'
        });
      }
      throw error;
    }
  }

  /**
   * Extiende la fecha de expiración de una sesión sin renovar el token JWT.
   * Mantiene el mismo bearer token, solo actualiza expires_at en BD.
   */
  static async extendSession(bearerToken, ipAddress, userAgent, uniqueId, requestedExpiresAt) {
    try {
      // Verificar la firma ignorando solo la expiración
      const decoded = verifyTokenIgnoringExpiration(bearerToken);
      if (!decoded || !decoded.userId || decoded.type !== 'bearer') {
        throw new Error('INVALID_TOKEN');
      }

      const tokenHash = hashToken(bearerToken);
      const session = await Session.findByTokenHashAll(tokenHash);

      if (!session) {
        throw new Error('SESSION_NOT_FOUND');
      }

      // La sesión debe pertenecer al usuario del token
      if (session.user_id !== decoded.userId) {
        throw new Error('SESSION_NOT_FOUND');
      }

      // Una sesión vencida no puede revivirse
      this.assertNotExpired(session);

      if (!session.unique_id || session.unique_id !== uniqueId) {
        throw new Error('UNIQUE_ID_MISMATCH');
      }

      const user = await User.findById(decoded.userId);
      if (!user || !user.is_active) {
        throw new Error('USER_NOT_FOUND');
      }

      const hasGoogleSession = await GoogleService.hasActiveGoogleSession(user.id);
      if (!hasGoogleSession) {
        await AuditLog.logAuthorization(user.id, ipAddress, userAgent, false, {
          reason: 'NO_GOOGLE_SESSION',
          sessionId: session.id
        });
        throw new Error('GOOGLE_SESSION_EXPIRED');
      }

      // Recortar la fecha pedida a los máximos permitidos
      const newExpiresAt = this.limitExpiration(session, requestedExpiresAt);
      await Session.extendExpiration(session.id, newExpiresAt, ipAddress, userAgent);

      await AuditLog.logTokenExtension(user.id, ipAddress, userAgent, {
        sessionId: session.id,
        extendedOnly: true,
        newExpiresAt
      });

      let profileImgBase64 = null;
      if (user.profile_img_int) {
        const fs = require('fs');
        const path = require('path');
        const imgPath = path.join(__dirname, '../../user_data', user.profile_img_int);
        try {
          const imgData = fs.readFileSync(imgPath);
          profileImgBase64 = imgData.toString('base64');
        } catch (err) {
          profileImgBase64 = null;
        }
      }

      return {
        bearerToken,
        expiresAt: newExpiresAt,
        user: await this.buildUserData(user, profileImgBase64, session.app_id)
      };
    } catch (error) {
      if (error.message !== 'GOOGLE_SESSION_EXPIRED') {
        await AuditLog.logAuthError(null, ipAddress, userAgent, {
          error: error.message,
          token: 'bearer/extend'
        });
      }
      throw error;
    }
  }

  /**
   * Instante (ms) en que la sesión alcanza su duración absoluta máxima
   */
  static getMaxLifetimeDeadline(session) {
    return new Date(session.created_at).getTime() + config.tokens.sessionMaxLifetime * 1000;
  }

  /**
   * Lanza SESSION_EXPIRED si la sesión superó la duración absoluta máxima
   */
  static assertWithinMaxLifetime(session) {
    // Comparación negada: una fecha inválida también se rechaza
    if (!(this.getMaxLifetimeDeadline(session) > Date.now())) {
      throw new Error('SESSION_EXPIRED');
    }
  }

  /**
   * Lanza SESSION_EXPIRED si la sesión está vencida o superó la duración absoluta
   */
  static assertNotExpired(session) {
    if (!(new Date(session.expires_at).getTime() > Date.now())) {
      throw new Error('SESSION_EXPIRED');
    }
    this.assertWithinMaxLifetime(session);
  }

  /**
   * Calcula la nueva expiración: la pedida (opcional), recortada a
   * ahora + bearerExpiry y al límite absoluto de la sesión
   */
  static limitExpiration(session, requestedExpiresAt = null) {
    const maxFromNow = Date.now() + config.tokens.bearerExpiry * 1000;
    const requested = requestedExpiresAt ? requestedExpiresAt.getTime() : maxFromNow;

    return new Date(Math.min(requested, maxFromNow, this.getMaxLifetimeDeadline(session)));
  }

  /**
   * Cierra sesión del usuario
   */
  static async logout(bearerToken, ipAddress, userAgent) {
    try {
      const decoded = verifyToken(bearerToken);
      const user = await User.findById(decoded.userId);

      if (!user) {
        throw new Error('USER_NOT_FOUND');
      }

      // Revocar sesión actual
      const tokenHash = hashToken(bearerToken);
      await Session.revokeByTokenHash(tokenHash);

      // Revocar tokens de Google
      await GoogleService.revokeUserTokens(user.id);

      // Log de auditoría
      await AuditLog.logLogout(user.id, null, ipAddress, userAgent, {
        method: 'manual'
      });

      return true;
    } catch (error) {
      console.error('Error en logout:', error);
      throw error;
    }
  }

  /**
   * Obtiene las sesiones activas visibles desde la sesión actual.
   * Si la app actual no puede ver datos del usuario, solo se listan las sesiones
   * de esa misma app (o solo la actual si no tiene app_id), sin IP ni user agent
   */
  static async getActiveSessions(userId, currentSession) {
    const sessions = await Session.findActiveByUserId(userId);

    if (await this.canSeeUserData(currentSession.app_id)) {
      return sessions;
    }

    return sessions
      .filter(s => s.id === currentSession.id ||
        (currentSession.app_id && s.app_id === currentSession.app_id))
      .map(({ ip_address, user_agent, ...rest }) => rest);
  }

  /**
   * Indica si una app puede recibir los datos personales del usuario.
   * Falla cerrado: sin app_id, app inexistente o inactiva, valor de privacidad
   * desconocido o error de consulta => false
   */
  static async canSeeUserData(appId) {
    if (!appId) {
      return false;
    }

    try {
      const AllowedApp = require('../models/AllowedApp');
      const app = await AllowedApp.findByAppId(appId);

      // privacy vacío (null o '') o 'all_info' = todos los datos
      return Boolean(app && app.is_active &&
        [null, '', 'all_info'].includes(app.privacy));
    } catch (error) {
      console.error('Error consultando privacidad de la app:', error);
      return false;
    }
  }

  /**
   * Construye los datos del usuario considerando restricciones de privacidad
   * Solo devuelve todos los datos si la app lo permite; en otro caso, solo el id.
   * Siempre incluye app_id (la app que originó la sesión; no es un dato personal) para que
   * cada backend pueda rechazar sesiones de otras apps
   */
  static async buildUserData(user, profileImgBase64, appId) {
    if (!(await this.canSeeUserData(appId))) {
      return {
        id: user.id,
        app_id: appId || null
      };
    }

    return {
      id: user.id,
      app_id: appId || null,
      email: user.email,
      name: user.name,
      photo: user.photo_url,
      profile_img_base64: profileImgBase64
    };
  }
}

module.exports = AuthService;
