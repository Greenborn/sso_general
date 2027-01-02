const crypto = require('crypto');
const express = require('express');
const config = require('../config/config');
const { verifyBearerToken, optionalBearerToken } = require('../middleware/auth');
const { validateOAuthParams, extractRequestInfo } = require('../middleware/validation');
const { authLimiter, verifyLimiter } = require('../middleware/rateLimiter');
const AuthService = require('../services/authService');
const AuditLog = require('../models/AuditLog');
const AllowedApp = require('../models/AllowedApp');
const User = require('../models/User');
const { renderErrorPage, FAILURE_MESSAGES, DEFAULT_FAILURE } = require('../utils/errorPage');
const { buildRedirectUrl } = require('../utils/redirectUrl');
const { requiresReauth } = require('../utils/errors');
const { passport, registerGoogleStrategy } = require('../config/passportDynamic');

const router = express.Router();

// Las respuestas de /auth/* llevan tokens o datos del usuario: nunca se cachean
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/**
 * Compara el state recibido con el guardado en sesión en tiempo constante
 */
const isValidState = (received, expected) => {
  if (typeof received !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * La imagen base64 solo se devuelve si se pide con ?full_info=true
 */
const filterUserData = (req, user) => {
  const userData = { ...user };
  if (req.query.full_info !== 'true') {
    delete userData.profile_img_base64;
  }
  return userData;
};

/**
 * GET /auth/google
 * Inicia la autenticación con Google
 * Requiere: url_redireccion_app, unique_id
 */
router.get('/google', 
  extractRequestInfo,
  validateOAuthParams,
  authLimiter,
  async (req, res, next) => {
    try {
      // Obtener el app_id desde la URL de redirección
      const appId = await AllowedApp.getAppIdByUrl(req.session.oauth_redirect_url);
      
      if (!appId) {
        console.error('No se encontró app_id para la URL:', req.session.oauth_redirect_url);
        return res.redirect(`${config.redirect.failure}?error=APP_ID_NOT_FOUND`);
      }

      // Obtener credenciales OAuth para esta app
      const credentials = config.getOAuthCredentials(appId, 'google');
      
      if (!credentials || !credentials.client_id || !credentials.client_secret) {
        console.error(`No hay credenciales OAuth configuradas para app_id: ${appId}`);
        return res.redirect(`${config.redirect.failure}?error=OAUTH_CREDENTIALS_NOT_FOUND`);
      }

      // Registrar la estrategia de Google para esta app
      const strategyName = registerGoogleStrategy(appId, credentials);

      // El state es solo un nonce aleatorio de un solo uso.
      // Los datos del flujo quedan en la sesión del servidor y nunca viajan por el cliente.
      const state = crypto.randomBytes(32).toString('base64url');
      req.session.oauth_flow = {
        state,
        redirectUrl: req.session.oauth_redirect_url,
        uniqueId: req.session.oauth_unique_id,
        appId
      };
      delete req.session.oauth_redirect_url;
      delete req.session.oauth_unique_id;

      passport.authenticate(strategyName, {
        scope: ['profile', 'email'],
        accessType: 'offline',
        prompt: 'select_account',
        state: state
      })(req, res, next);
    } catch (error) {
      console.error('Error en /auth/google:', error);
      return res.redirect(`${config.redirect.failure}?error=OAUTH_INIT_ERROR`);
    }
  }
);

/**
 * GET /auth/google/callback
 * Callback de Google OAuth
 * Procesa la autenticación y redirige a la app con token temporal
 */
router.get('/google/callback',
  extractRequestInfo,
  async (req, res, next) => {
    try {
      const flow = req.session.oauth_flow;

      // Verificar que el state corresponda al flujo iniciado en esta sesión
      if (!flow || !isValidState(req.query.state, flow.state)) {
        console.error('State de OAuth ausente o inválido en el callback');
        return res.redirect(`${config.redirect.failure}?error=INVALID_STATE`);
      }

      // Consumir el state (un solo uso) y persistirlo antes de continuar
      delete req.session.oauth_flow;
      await new Promise((resolve, reject) => {
        req.session.save(err => (err ? reject(err) : resolve()));
      });

      // Revalidar la URL contra la lista blanca (pudo cambiar desde el inicio del flujo)
      const allowedAppId = await AllowedApp.getAppIdByUrl(flow.redirectUrl);
      if (!allowedAppId || allowedAppId !== flow.appId) {
        console.error('URL de redirección no autorizada en el callback:', flow.redirectUrl);
        return res.redirect(`${config.redirect.failure}?error=UNAUTHORIZED_REDIRECT_URL`);
      }

      // La estrategia se deriva siempre en el servidor a partir del app_id y se registra
      // de nuevo si hace falta (reinicio del proceso entre /google y el callback)
      const credentials = config.getOAuthCredentials(allowedAppId, 'google');
      if (!credentials || !credentials.client_id || !credentials.client_secret) {
        console.error(`No hay credenciales OAuth configuradas para app_id: ${allowedAppId}`);
        return res.redirect(`${config.redirect.failure}?error=OAUTH_CREDENTIALS_NOT_FOUND`);
      }
      const strategyName = registerGoogleStrategy(allowedAppId, credentials);

      // Guardar en req: passport regenera la sesión al hacer login
      req.oauthFlow = flow;

      // Descartar cualquier usuario de un login anterior: solo vale el que entregue Google ahora
      delete req.user;
      delete req.session.passport;

      console.log(`Usando estrategia: ${strategyName} para app_id: ${allowedAppId}`);

      // Autenticar con la estrategia correcta
      passport.authenticate(strategyName, { 
        failureRedirect: config.redirect.failure,
        session: true
      })(req, res, next);
    } catch (error) {
      console.error('Error en /auth/google/callback:', error);
      return res.redirect(`${config.redirect.failure}?error=OAUTH_CALLBACK_ERROR`);
    }
  },
  async (req, res) => {
    // Datos del flujo leídos de la sesión en el middleware anterior
    const { redirectUrl, uniqueId, appId } = req.oauthFlow;

    try {
      // El usuario debe provenir de la estrategia de Google de esta misma app
      if (!req.user || req.user.provider !== 'google' || req.user.appId !== appId) {
        throw new Error('INVALID_AUTH_USER');
      }

      // Procesar callback y generar token temporal
      const result = await AuthService.handleGoogleCallback(
        req.user.profile,
        req.user.accessToken,
        req.user.refreshToken,
        uniqueId,
        redirectUrl,
        appId
      );

      // Log de auditoría
      await AuditLog.logLogin(
        result.user.id,
        uniqueId,
        req.clientIp,
        req.userAgent,
        true,
        { 
          step: 'google_callback',
          redirectUrl: redirectUrl
        }
      );

      // Guardar el token temporal y su destino juntos para usarlos en /auth/success
      req.session.oauth_result = {
        temporalToken: result.temporalToken,
        redirectUrl,
        uniqueId
      };

      // Redirigir a SUCCESS_REDIRECT_URL (endpoint del servicio SSO)
      res.redirect(config.redirect.success);
    } catch (error) {
      console.error('Error en callback de Google:', error);
      
      await AuditLog.logAuthError(
        uniqueId || null,
        req.clientIp,
        req.userAgent,
        {
          error: error.message,
          step: 'google_callback'
        }
      );

      res.redirect(`${config.redirect.failure}?error=AUTH_ERROR`);
    }
  }
);

/**
 * POST /auth/login
 * Autentica con token temporal y genera bearer token
 * El token temporal es de un solo uso.
 * Body: { token: "temporal_token", unique_id: "..." }
 * unique_id debe coincidir con el del flujo OAuth (obligatorio para las apps
 * de LOGIN_UNIQUE_ID_REQUIRED_APPS)
 */
router.post('/login',
  extractRequestInfo,
  authLimiter,
  async (req, res) => {
    try {
      const { token, unique_id } = req.body;

      if (!token) {
        return res.status(400).json({
          success: false,
          message: 'Token temporal no proporcionado',
          error: 'MISSING_TOKEN'
        });
      }

      // Autenticar con token temporal
      const result = await AuthService.loginWithTemporalToken(
        token,
        req.clientIp,
        req.userAgent,
        unique_id
      );

      res.json({
        success: true,
        message: 'Autenticación exitosa',
        data: {
          bearer_token: result.bearerToken,
          expires_at: result.expiresAt,
          user: filterUserData(req, result.user)
        }
      });
    } catch (error) {
      console.error('Error en login:', error);

      let statusCode = 401;
      let errorCode = error.message;
      let message = 'Error en la autenticación';

      if (error.message === 'TOKEN_EXPIRED') {
        message = 'El token temporal ha expirado';
      } else if (error.message === 'INVALID_TOKEN') {
        message = 'Token inválido';
      } else if (error.message === 'INVALID_TOKEN_TYPE') {
        message = 'Tipo de token inválido';
      } else if (error.message === 'USER_NOT_FOUND') {
        message = 'Usuario no encontrado';
      } else if (error.message === 'TOKEN_ALREADY_USED') {
        message = 'El token temporal ya fue utilizado';
      } else if (error.message === 'MISSING_UNIQUE_ID') {
        statusCode = 400;
        message = 'unique_id es requerido en el body';
      } else if (error.message === 'UNIQUE_ID_MISMATCH') {
        message = 'unique_id no coincide con el inicio de sesión';
      } else if (error.message === 'LOGIN_UNAVAILABLE') {
        statusCode = 503;
        message = 'No se pudo completar el inicio de sesión';
      }

      res.status(statusCode).json({
        success: false,
        message: message,
        error: errorCode
      });
    }
  }
);

/**
 * GET /auth/verify
 * Verifica y extiende bearer token si hay sesión de Google activa
 * Headers: Authorization: Bearer {token}
 */
router.get('/verify',
  extractRequestInfo,
  verifyBearerToken,
  verifyLimiter,
  async (req, res) => {
    try {
      const uniqueId = req.query.unique_id;
      if (!uniqueId || typeof uniqueId !== 'string' || uniqueId.length < 1 || uniqueId.length > 255) {
        return res.status(400).json({
          success: false,
          message: 'unique_id es requerido como query param y debe ser una cadena de 1-255 caracteres',
          error: 'MISSING_UNIQUE_ID'
        });
      }
      // Verificar y extender token
      const result = await AuthService.verifyAndExtendToken(
        req.token,
        req.clientIp,
        req.userAgent,
        uniqueId
      );

      res.json({
        success: true,
        message: 'Token válido',
        data: {
          valid: result.valid,
          extended: result.extended,
          expires_at: result.expiresAt,
          user: filterUserData(req, result.user)
        }
      });
    } catch (error) {
      console.error('Error en verify:', error);

      let statusCode = 401;
      let errorCode = error.message;
      let message = 'Error al verificar token';

      if (error.message === 'GOOGLE_SESSION_EXPIRED') {
        statusCode = 401;
        message = 'Sesión de Google expirada, se requiere re-autenticación';
      } else if (error.message === 'SESSION_NOT_FOUND') {
        message = 'Sesión no encontrada';
      } else if (error.message === 'SESSION_EXPIRED') {
        message = 'La sesión ha expirado, debe autenticarse nuevamente';
      } else if (error.message === 'USER_NOT_FOUND') {
        message = 'Usuario no encontrado';
      } else if (error.message === 'UNIQUE_ID_MISMATCH') {
        message = 'unique_id no coincide con la sesión';
      }

      res.status(statusCode).json({
        success: false,
        message: message,
        error: errorCode,
        require_reauth: requiresReauth(error.message)
      });
    }
  }
);

/**
 * POST /auth/renew
 * Renueva un bearer token cuyo JWT haya expirado.
 * No usa verifyBearerToken middleware porque el token puede estar expirado.
 * Headers: Authorization: Bearer {token}
 * Body: { unique_id: "..." }
 */
router.post('/renew',
  extractRequestInfo,
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Token de autorización no proporcionado',
          error: 'MISSING_TOKEN'
        });
      }

      const token = authHeader.substring(7);

      const { unique_id } = req.body;
      if (!unique_id || typeof unique_id !== 'string' || unique_id.length < 1 || unique_id.length > 255) {
        return res.status(400).json({
          success: false,
          message: 'unique_id es requerido en el body y debe ser una cadena de 1-255 caracteres',
          error: 'MISSING_UNIQUE_ID'
        });
      }

      const result = await AuthService.renewToken(
        token,
        req.clientIp,
        req.userAgent,
        unique_id
      );

      res.json({
        success: true,
        message: 'Token renovado exitosamente',
        data: {
          bearer_token: result.bearerToken,
          expires_at: result.expiresAt,
          user: filterUserData(req, result.user)
        }
      });
    } catch (error) {
      console.error('Error en renew:', error);

      let statusCode = 401;
      let errorCode = error.message;
      let message = 'Error al renovar token';

      if (error.message === 'SESSION_NOT_FOUND') {
        message = 'Sesión no encontrada o ya fue renovada';
      } else if (error.message === 'SESSION_EXPIRED') {
        message = 'La sesión ha expirado, debe autenticarse nuevamente';
      } else if (error.message === 'USER_NOT_FOUND') {
        message = 'Usuario no encontrado o inactivo';
      } else if (error.message === 'UNIQUE_ID_MISMATCH') {
        message = 'unique_id no coincide con la sesión';
      } else if (error.message === 'GOOGLE_SESSION_EXPIRED') {
        message = 'Sesión de Google expirada, se requiere re-autenticación';
      } else if (error.message === 'INVALID_TOKEN') {
        message = 'Token inválido';
      }

      res.status(statusCode).json({
        success: false,
        message: message,
        error: errorCode,
        require_reauth: requiresReauth(error.message)
      });
    }
  }
);

/**
 * POST /auth/extend
 * Extiende la fecha de expiración de una sesión sin renovar el token JWT.
 * No usa verifyBearerToken middleware porque el token puede estar expirado.
 * Headers: Authorization: Bearer {token}
 * Body: { unique_id: "...", expires_at?: "ISO date string" }
 */
router.post('/extend',
  extractRequestInfo,
  async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          success: false,
          message: 'Token de autorización no proporcionado',
          error: 'MISSING_TOKEN'
        });
      }

      const token = authHeader.substring(7);

      const { unique_id, expires_at } = req.body;
      if (!unique_id || typeof unique_id !== 'string' || unique_id.length < 1 || unique_id.length > 255) {
        return res.status(400).json({
          success: false,
          message: 'unique_id es requerido en el body y debe ser una cadena de 1-255 caracteres',
          error: 'MISSING_UNIQUE_ID'
        });
      }

      let newExpiresAt;
      if (expires_at) {
        const parsed = new Date(expires_at);
        if (isNaN(parsed.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'expires_at debe ser una fecha ISO válida',
            error: 'INVALID_EXPIRES_AT'
          });
        }
        if (parsed.getTime() <= Date.now()) {
          return res.status(400).json({
            success: false,
            message: 'expires_at debe ser una fecha futura',
            error: 'INVALID_EXPIRES_AT'
          });
        }
        newExpiresAt = parsed;
      }

      const result = await AuthService.extendSession(
        token,
        req.clientIp,
        req.userAgent,
        unique_id,
        newExpiresAt
      );

      res.json({
        success: true,
        message: 'Sesión extendida exitosamente',
        data: {
          bearer_token: result.bearerToken,
          expires_at: result.expiresAt,
          user: filterUserData(req, result.user)
        }
      });
    } catch (error) {
      console.error('Error en extend:', error);

      let statusCode = 401;
      let errorCode = error.message;
      let message = 'Error al extender sesión';

      if (error.message === 'SESSION_NOT_FOUND') {
        message = 'Sesión no encontrada';
      } else if (error.message === 'SESSION_EXPIRED') {
        message = 'La sesión ha expirado, debe autenticarse nuevamente';
      } else if (error.message === 'USER_NOT_FOUND') {
        message = 'Usuario no encontrado o inactivo';
      } else if (error.message === 'UNIQUE_ID_MISMATCH') {
        message = 'unique_id no coincide con la sesión';
      } else if (error.message === 'GOOGLE_SESSION_EXPIRED') {
        message = 'Sesión de Google expirada, se requiere re-autenticación';
      } else if (error.message === 'INVALID_TOKEN') {
        message = 'Token inválido';
      }

      res.status(statusCode).json({
        success: false,
        message: message,
        error: errorCode,
        require_reauth: requiresReauth(error.message)
      });
    }
  }
);

/**
 * POST /auth/logout
 * Cierra sesión del usuario
 * Headers: Authorization: Bearer {token}
 */
router.post('/logout',
  extractRequestInfo,
  verifyBearerToken,
  async (req, res) => {
    try {
      const uniqueId = req.query.unique_id;
      if (!uniqueId || typeof uniqueId !== 'string' || uniqueId.length < 1 || uniqueId.length > 255) {
        return res.status(400).json({
          success: false,
          message: 'unique_id es requerido como query param y debe ser una cadena de 1-255 caracteres',
          error: 'MISSING_UNIQUE_ID'
        });
      }

      // Verificar que el unique_id coincida con el de la sesión de este token
      if (req.authSession.unique_id !== uniqueId) {
        return res.status(401).json({
          success: false,
          message: 'unique_id no coincide con la sesión',
          error: 'UNIQUE_ID_MISMATCH'
        });
      }

      await AuthService.logout(
        req.token,
        req.clientIp,
        req.userAgent
      );

      // Cerrar sesión destruyendo la sesión completa (incluye el usuario Passport).
      // No usar req.logout() junto con req.session.destroy(): la carrera entre ambos
      // provoca "Cannot read properties of undefined (reading 'regenerate')" y mata el proceso.
      req.session.destroy((err) => {
        if (err) console.error('Error destruyendo sesión:', err);
      });

      res.clearCookie('connect.sid');

      res.json({
        success: true,
        message: 'Sesión cerrada exitosamente'
      });
    } catch (error) {
      console.error('Error en logout:', error);

      res.status(500).json({
        success: false,
        message: 'Error al cerrar sesión',
        error: error.message
      });
    }
  }
);

/**
 * GET /auth/sessions
 * Lista las sesiones activas del usuario
 * Headers: Authorization: Bearer {token}
 */
router.get('/sessions',
  extractRequestInfo,
  verifyBearerToken,
  async (req, res) => {
    try {
      const sessions = await AuthService.getActiveSessions(req.user.id, req.authSession);

      res.json({
        success: true,
        data: {
          sessions: sessions.map(s => ({
            id: s.id,
            unique_id: s.unique_id,
            ip_address: s.ip_address,
            user_agent: s.user_agent,
            expires_at: s.expires_at,
            created_at: s.created_at
          })),
          total: sessions.length
        }
      });
    } catch (error) {
      console.error('Error obteniendo sesiones:', error);

      res.status(500).json({
        success: false,
        message: 'Error al obtener sesiones',
        error: error.message
      });
    }
  }
);

/**
 * GET /auth/status (legacy endpoint)
 * Verifica el estado de autenticación
 */
router.get('/status',
  optionalBearerToken,
  async (req, res) => {
    try {
      // Passport también llena req.user: solo authSession indica un bearer válido
      if (req.authSession) {
        const user = await AuthService.buildUserData(req.user, null, req.authSession.app_id);
        delete user.profile_img_base64;

        res.json({
          success: true,
          authenticated: true,
          user
        });
      } else if (req.isAuthenticated()) {
        // Sesión de Passport (después de Google OAuth, antes de login).
        // req.user.id es el id de Google: el id del SSO se busca por email
        const dbUser = await User.findByEmail(req.user.email);
        let user = null;
        if (dbUser) {
          const data = await AuthService.buildUserData(dbUser, null, req.user.appId);
          user = data.email
            ? { email: data.email, name: data.name }
            : data;
        }

        res.json({
          success: true,
          authenticated: true,
          temporary: true,
          user
        });
      } else {
        res.json({
          success: true,
          authenticated: false,
          user: null
        });
      }
    } catch (error) {
      console.error('Error en /auth/status:', error);

      res.status(500).json({
        success: false,
        message: 'Error al verificar el estado de autenticación',
        error: 'STATUS_ERROR'
      });
    }
  }
);

/**
 * GET /auth/success
 * Punto intermedio después de autenticación exitosa
 * Recibe los datos de sesión y redirige a la app cliente con el token
 */
router.get('/success', async (req, res) => {
  try {
    // Obtener datos de la sesión
    const { redirectUrl, uniqueId, temporalToken } = req.session.oauth_result || {};

    // Validar que existan los datos necesarios
    if (!redirectUrl || !uniqueId || !temporalToken) {
      return res.status(400).json({
        success: false,
        message: 'Faltan datos de autenticación en la sesión',
        error: 'MISSING_SESSION_DATA'
      });
    }

    // Limpiar datos de la sesión
    delete req.session.oauth_result;

    // Construir URL de redirección con token (parámetros codificados)
    const finalUrl = buildRedirectUrl(redirectUrl, {
      token: temporalToken,
      unique_id: uniqueId
    });

    // Redirigir a la app cliente
    res.redirect(finalUrl);
  } catch (error) {
    console.error('Error en /auth/success:', error);
    
    res.status(500).json({
      success: false,
      message: 'Error al procesar redirección',
      error: error.message
    });
  }
});

/**
 * GET /auth/failure (legacy endpoint)
 */
router.get('/failure', (req, res) => {
  // Solo códigos conocidos: el texto recibido nunca se muestra
  const received = req.query.error;
  const known = typeof received === 'string' && Object.hasOwn(FAILURE_MESSAGES, received);
  const error = known ? received : 'UNKNOWN_ERROR';
  const info = known ? FAILURE_MESSAGES[received] : DEFAULT_FAILURE;

  res.status(401).type('html').send(renderErrorPage({
    status: 401,
    title: info.title,
    message: info.message,
    code: error
  }));
});

module.exports = router;