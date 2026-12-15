const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');

async function initDb() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(sql);
  console.log('[CEPIM DB] Esquema aplicado com sucesso.');
}

if (require.main === module) {
  initDb()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[CEPIM DB] Falha ao inicializar esquema:', err);
      process.exit(1);
    });
}

module.exports = { initDb };
