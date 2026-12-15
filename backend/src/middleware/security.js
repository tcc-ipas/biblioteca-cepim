const helmet = require('helmet');
const env = require('../config/env');

function enforceHttps(req, res, next) {
  if (!env.FORCE_HTTPS && !env.isProd) {
    return next();
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';

  if (isHttps) {
    return next();
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const host = req.headers.host;
    if (host) {
      return res.redirect(301, `https://${host}${req.originalUrl}`);
    }
  }

  return res.status(426).json({
    erro: 'HTTPS obrigatório neste ambiente.',
  });
}

function securityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        imgSrc: ["'self'"],
        styleSrc: ["'self'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'", ...env.allowedOrigins],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    hsts: env.FORCE_HTTPS || env.isProd
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });
}

function extraSecurityHeaders(req, res, next) {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}

function blockSensitivePaths(req, res, next) {
  const decoded = decodeURIComponent(req.path || '');
  if (
    decoded.includes('..') ||
    /(^|\/)\.(env|git|htaccess|htpasswd|npmrc|ssh)/i.test(decoded) ||
    /\/\.env/i.test(decoded)
  ) {
    return res.status(404).json({ erro: 'Recurso não encontrado.' });
  }
  return next();
}

function notFoundHandler(req, res) {
  return res.status(404).json({ erro: 'Rota não encontrada.' });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ erro: 'Formato JSON inválido no corpo do pedido.' });
  }

  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ erro: 'O ficheiro excede o tamanho máximo permitido de 2 MB.' });
  }

  if (err && err.message === 'ORIGEM_CORS_NAO_PERMITIDA') {
    return res.status(403).json({ erro: 'Origem bloqueada pela política de CORS.' });
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  const isServerError = status >= 500;

  if (isServerError) {
    console.error('[CEPIM API ERRO]', env.isProd ? err.message : err);
  }

  return res.status(status).json({
    erro: isServerError
      ? 'Erro interno do servidor.'
      : err.message || 'Pedido inválido.',
  });
}

module.exports = {
  enforceHttps,
  securityHeaders,
  extraSecurityHeaders,
  blockSensitivePaths,
  notFoundHandler,
  errorHandler,
};
