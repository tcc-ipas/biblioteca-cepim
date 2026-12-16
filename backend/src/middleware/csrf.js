const env = require('../config/env');
const { generateRandomToken, signHmac, safeEqualHex } = require('../utils/crypto');

const CSRF_COOKIE_NAME = 'cepim_csrf_secret';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function getCookieOptions() {
  const isSecure = Boolean(env.isProd || env.FORCE_HTTPS);
  const opts = {
    httpOnly: true,
    sameSite: isSecure ? 'none' : 'lax',
    secure: isSecure,
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  };
  if (env.COOKIE_DOMAIN) {
    opts.domain = env.COOKIE_DOMAIN;
  }
  return opts;
}

function issueCsrfToken(req, res) {
  let secret = req.cookies?.[CSRF_COOKIE_NAME];
  if (!secret || typeof secret !== 'string' || secret.length < 32) {
    secret = generateRandomToken(24);
    res.cookie(CSRF_COOKIE_NAME, secret, getCookieOptions());
  }
  const csrfToken = signHmac(env.CSRF_SECRET, secret);
  return res.json({ csrfToken });
}

function verifyCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Webhooks de pagamento autenticam por assinatura HMAC-SHA256 própria
  if (req.path === '/api/webhooks/payment') {
    return next();
  }

  const origin = req.headers.origin;
  if (origin && !env.allowedOrigins.includes(origin)) {
    return res.status(403).json({ erro: 'Origem do pedido não autorizada (proteção CSRF).' });
  }

  if (!origin && req.headers.referer) {
    try {
      const refOrigin = new URL(req.headers.referer).origin;
      if (!env.allowedOrigins.includes(refOrigin)) {
        return res.status(403).json({ erro: 'Referer não autorizado (proteção CSRF).' });
      }
    } catch {
      return res.status(403).json({ erro: 'Cabeçalho Referer inválido.' });
    }
  }

  const secret = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers['x-csrf-token'];

  if (!secret || typeof headerToken !== 'string') {
    return res.status(403).json({ erro: 'Token CSRF ausente ou inválido.' });
  }

  const expectedToken = signHmac(env.CSRF_SECRET, secret);
  if (!safeEqualHex(headerToken, expectedToken)) {
    return res.status(403).json({ erro: 'Validação CSRF falhou.' });
  }

  return next();
}

module.exports = {
  CSRF_COOKIE_NAME,
  issueCsrfToken,
  verifyCsrf,
};
