const http = require('http');
const env = require('./config/env');
const { pool } = require('./config/db');
const { createApp } = require('./app');

async function start() {
  await pool.query('SELECT 1');
  const app = createApp();
  const server = http.createServer(app);

  server.listen(env.PORT, env.HOST, () => {
    console.log(`[CEPIM API] Servidor seguro ativo em http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
  });
}

start().catch((err) => {
  console.error('[CEPIM API] Falha ao iniciar:', err.message);
  process.exit(1);
});
