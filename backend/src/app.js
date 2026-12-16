const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const {
  enforceHttps,
  securityHeaders,
  extraSecurityHeaders,
  blockSensitivePaths,
  notFoundHandler,
  errorHandler,
} = require('./middleware/security');
const { verifyCsrf } = require('./middleware/csrf');
const { apiLimiter } = require('./middleware/rateLimit');
const { UPLOAD_DIR } = require('./middleware/upload');

const authRoutes = require('./routes/auth.routes');
const booksRoutes = require('./routes/books.routes');
const categoriesRoutes = require('./routes/categories.routes');
const authorsRoutes = require('./routes/authors.routes');
const readersRoutes = require('./routes/readers.routes');
const loansRoutes = require('./routes/loans.routes');
const reservationsRoutes = require('./routes/reservations.routes');
const commentsRoutes = require('./routes/comments.routes');
const reportsRoutes = require('./routes/reports.routes');
const webhooksRoutes = require('./routes/webhooks.routes');

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY > 0) {
    app.set('trust proxy', env.TRUST_PROXY);
  }

  app.use(blockSensitivePaths);
  app.use(enforceHttps);
  app.use(securityHeaders());
  app.use(extraSecurityHeaders);

  app.use(
    cors({
      origin: (origin, cb) => {
        // Pedidos sem Origin (ex: curl/healthcheck/webhook servidor-servidor) passam pelo CORS
        // e são protegidos por cookies/CSRF ou assinatura HMAC nas rotas mutáveis
        if (!origin) return cb(null, true);
        if (env.allowedOrigins.includes(origin)) return cb(null, true);
        return cb(new Error('ORIGEM_CORS_NAO_PERMITIDA'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Cepim-Portal', 'X-Webhook-Signature', 'X-Webhook-Timestamp'],
    })
  );

  app.use(cookieParser());

  // Webhook usa body raw antes do express.json
  app.use('/api/webhooks', webhooksRoutes);

  app.use(express.json({ limit: '100kb' }));
  app.use('/api', apiLimiter);
  app.use('/api', verifyCsrf);

  // Servir capas validadas sem executar scripts
  app.use(
    '/uploads/covers',
    express.static(UPLOAD_DIR, {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
      },
    })
  );

  app.get('/', (req, res) => {
    res.json({ status: 'ok', servico: 'biblioteca-cepim-api', health: '/api/health' });
  });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', servico: 'biblioteca-cepim-api' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/books', booksRoutes);
  app.use('/api/books', commentsRoutes);
  app.use('/api/categories', categoriesRoutes);
  app.use('/api/authors', authorsRoutes);
  app.use('/api/readers', readersRoutes);
  app.use('/api/loans', loansRoutes);
  app.use('/api/reservations', reservationsRoutes);
  app.use('/api/reports', reportsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
