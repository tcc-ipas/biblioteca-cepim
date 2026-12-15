const rateLimit = require('express-rate-limit');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    erro: 'Demasiadas tentativas de login. Aguarde 15 minutos antes de tentar novamente.',
  },
});

const authSensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    erro: 'Limite de pedidos excedido. Tente novamente mais tarde.',
  },
});

const apiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    erro: 'Muitos pedidos num curto período. Aguarde alguns instantes.',
  },
});

module.exports = {
  loginLimiter,
  authSensitiveLimiter,
  apiLimiter,
};
