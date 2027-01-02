const { verifyToken, hashToken } = require('../utils/tokenGenerator');
const Session = require('../models/Session');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { requiresReauth } = require('../utils/errors');

/**
 * Busca la sesión activa (no revocada ni vencida) del token que pertenezca al usuario
 */
const findActiveSession = async (token, userId) => {
  const session = await Session.findByTokenHash(hashToken(token));
  return session && session.user_id === userId ? session : null;
};

/**
 * Middleware para verificar que el usuario esté autenticado con Passport
 */
const isAuthenticated = (req, res, next) => {
  if (req.isAuthenticated()) {
    return next();
  }
  res.status(401).json({
    success: false,
    message: 'Usuario no autenticado',
    error: 'Authentication required'
  });
};

/**
 * Middleware para verificar Bearer token
 */
const verifyBearerToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Token de autorización no proporcionado',
        error: 'MISSING_TOKEN',
        require_reauth: requiresReauth('MISSING_TOKEN')
      });
    }

    const token = authHeader.substring(7);

    // Verificar token JWT
    const decoded = verifyToken(token);

    if (decoded.type !== 'bearer') {
      return res.status(401).json({
        success: false,
        message: 'Tipo de token inválido',
        error: 'INVALID_TOKEN_TYPE',
        require_reauth: requiresReauth('INVALID_TOKEN_TYPE')
      });
    }

    // Verificar que el usuario exista y esté activo
    const user = await User.findById(decoded.userId);
    if (!user || !user.is_active) {
      return res.status(401).json({
        success: false,
        message: 'Usuario no encontrado o inactivo',
        error: 'USER_NOT_FOUND',
        require_reauth: requiresReauth('USER_NOT_FOUND')
      });
    }

    // La firma no basta: exigir una sesión activa en BD
    const session = await findActiveSession(token, user.id);
    if (!session) {
      // extractRequestInfo se ejecuta antes en las rutas que usan este middleware
      await AuditLog.logAuthError(null, req.clientIp, req.userAgent, {
        error: 'SESSION_NOT_FOUND',
        token: 'bearer'
      });
      return res.status(401).json({
        success: false,
        message: 'Sesión no encontrada',
        error: 'SESSION_NOT_FOUND',
        require_reauth: requiresReauth('SESSION_NOT_FOUND')
      });
    }

    // Agregar información al request
    req.user = user;
    req.token = token;
    req.decodedToken = decoded;
    req.authSession = session; // req.session está reservado por express-session

    next();
  } catch (error) {
    if (error.message === 'TOKEN_EXPIRED') {
      return res.status(401).json({
        success: false,
        message: 'Token expirado',
        error: 'TOKEN_EXPIRED',
        require_reauth: requiresReauth('TOKEN_EXPIRED')
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Token inválido',
      error: error.message || 'INVALID_TOKEN',
      require_reauth: requiresReauth(error.message)
    });
  }
};

/**
 * Middleware opcional de Bearer token (no falla si no hay token)
 */
const optionalBearerToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next();
    }

    const token = authHeader.substring(7);
    const decoded = verifyToken(token);

    if (decoded.type === 'bearer') {
      const user = await User.findById(decoded.userId);
      // Solo autenticar si el token tiene una sesión activa en BD
      const session = user && user.is_active
        ? await findActiveSession(token, user.id)
        : null;
      if (session) {
        req.user = user;
        req.token = token;
        req.decodedToken = decoded;
        req.authSession = session;
      }
    }

    next();
  } catch (error) {
    // Ignorar errores en modo opcional
    next();
  }
};

module.exports = {
  isAuthenticated,
  verifyBearerToken,
  optionalBearerToken
};