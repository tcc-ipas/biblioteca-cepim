const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { query } = require('../config/db');

function resolvePortal(req) {
  const headerPortal = req.headers?.['x-cepim-portal'];
  const bodyPortal = req.body?.portal;
  const queryPortal = req.query?.portal;
  const candidate = headerPortal || bodyPortal || queryPortal;
  return candidate === 'gestao' ? 'gestao' : 'leitores';
}

function getCookieNames(portal) {
  if (portal === 'gestao') {
    return {
      accessCookie: 'cepim_gestao_access',
      refreshCookie: 'cepim_gestao_refresh',
    };
  }
  return {
    accessCookie: 'cepim_leitores_access',
    refreshCookie: 'cepim_leitores_refresh',
  };
}

function cookieBaseOptions(maxAgeMs) {
  const opts = {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd || env.FORCE_HTTPS,
    path: '/',
    maxAge: maxAgeMs,
  };
  if (env.COOKIE_DOMAIN) {
    opts.domain = env.COOKIE_DOMAIN;
  }
  return opts;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      role: user.role,
      nome: user.nome,
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: '15m',
      issuer: 'cepim-api',
      audience: 'cepim-clients',
    }
  );
}

function setAuthCookies(res, accessToken, refreshToken, portal = 'leitores') {
  const { accessCookie, refreshCookie } = getCookieNames(portal);
  res.cookie(accessCookie, accessToken, cookieBaseOptions(15 * 60 * 1000));
  res.cookie(refreshCookie, refreshToken, cookieBaseOptions(7 * 24 * 60 * 60 * 1000));
}

function clearAuthCookies(res, portal = 'leitores') {
  const { accessCookie, refreshCookie } = getCookieNames(portal);
  const clearOpts = {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd || env.FORCE_HTTPS,
    path: '/',
  };
  if (env.COOKIE_DOMAIN) {
    clearOpts.domain = env.COOKIE_DOMAIN;
  }
  res.clearCookie(accessCookie, clearOpts);
  res.clearCookie(refreshCookie, clearOpts);
}

async function authenticate(req, res, next) {
  const portal = resolvePortal(req);
  const { accessCookie } = getCookieNames(portal);

  try {
    const token = req.cookies?.[accessCookie];
    if (!token) {
      return res.status(401).json({ erro: 'Autenticação necessária.' });
    }

    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: 'cepim-api',
      audience: 'cepim-clients',
    });

    const userId = Number(payload.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(401).json({ erro: 'Sessão inválida.' });
    }

    const { rows } = await query(
      `SELECT id, nome, email, telefone, numero_cartao, role, ativo, last_login_at
       FROM usuarios
       WHERE id = $1`,
      [userId]
    );

    if (rows.length === 0 || !rows[0].ativo) {
      clearAuthCookies(res, portal);
      return res.status(401).json({ erro: 'Conta inativa ou inexistente.' });
    }

    req.user = rows[0];
    req.portal = portal;
    return next();
  } catch (err) {
    return res.status(401).json({ erro: 'Sessão expirada ou inválida.' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ erro: 'Autenticação necessária.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        erro: 'Acesso negado: privilégios insuficientes para esta área.',
      });
    }
    return next();
  };
}

module.exports = {
  resolvePortal,
  getCookieNames,
  signAccessToken,
  setAuthCookies,
  clearAuthCookies,
  authenticate,
  requireRole,
};
