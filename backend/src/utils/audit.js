const { query } = require('../config/db');

function extractClientInfo(req) {
  const ip = (req.ip || req.socket?.remoteAddress || '0.0.0.0').slice(0, 64);
  const userAgent = String(req.headers['user-agent'] || 'desconhecido').slice(0, 300);
  return { ip, userAgent };
}

async function recordLoginEvent({
  usuarioId = null,
  emailTentado,
  portal,
  ip,
  userAgent,
  sucesso,
  suspeito = false,
  motivo,
}) {
  await query(
    `INSERT INTO login_audit_logs
      (usuario_id, email_tentado, portal, ip, user_agent, sucesso, suspeito, motivo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [usuarioId, emailTentado, portal, ip, userAgent, sucesso, suspeito, motivo]
  );

  if (suspeito) {
    console.warn(
      `[CEPIM SEGURANÇA] Login/evento suspeito: email=${emailTentado} portal=${portal} ip=${ip} motivo="${motivo}"`
    );
  }
}

async function detectSuspiciousLogin({ usuario, ip, userAgent }) {
  const reasons = [];

  if (usuario.failed_login_attempts >= 2) {
    reasons.push(`Login após ${usuario.failed_login_attempts} tentativa(s) falhada(s)`);
  }

  if (usuario.last_login_ip && usuario.last_login_ip !== ip) {
    reasons.push(`Novo endereço IP detetado (${ip})`);
  }

  const prevAgentRes = await query(
    `SELECT user_agent FROM login_audit_logs
     WHERE usuario_id = $1 AND sucesso = TRUE
     ORDER BY criado_em DESC
     LIMIT 1`,
    [usuario.id]
  );

  if (prevAgentRes.rows.length > 0 && prevAgentRes.rows[0].user_agent !== userAgent) {
    reasons.push('Novo navegador ou dispositivo detetado');
  }

  return reasons;
}

module.exports = {
  extractClientInfo,
  recordLoginEvent,
  detectSuspiciousLogin,
};
