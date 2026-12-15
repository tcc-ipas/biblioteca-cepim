const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { query, withTransaction } = require('../config/db');
const env = require('../config/env');
const {
  resolvePortal,
  getCookieNames,
  signAccessToken,
  setAuthCookies,
  clearAuthCookies,
  authenticate,
} = require('../middleware/auth');
const { issueCsrfToken } = require('../middleware/csrf');
const { loginLimiter, authSensitiveLimiter } = require('../middleware/rateLimit');
const { validateBody } = require('../middleware/validate');
const { generateRandomToken, sha256 } = require('../utils/crypto');
const { extractClientInfo, recordLoginEvent, detectSuspiciousLogin } = require('../utils/audit');

const router = express.Router();

// Hash fictício para mitigar enumeração por tempo quando o e-mail não existe
const DUMMY_BCRYPT_HASH = '$2b$12$CwTycUXWue0Thq9StjUM0uJ8u9l5P1N4W6j5r1aG6kO6kO6kO6kO6';

const strongPasswordSchema = z
  .string()
  .min(8, 'A palavra-passe deve ter pelo menos 8 caracteres.')
  .max(128, 'Palavra-passe demasiado longa.')
  .refine((val) => /[a-z]/.test(val) && /[A-Z]/.test(val) && /\d/.test(val), {
    message: 'A palavra-passe deve incluir letras maiúsculas, minúsculas e números.',
  });

const registerSchema = z
  .object({
    nome: z.string().trim().min(3, 'Nome deve ter pelo menos 3 caracteres.').max(120),
    email: z.string().trim().email('E-mail inválido.').max(160).toLowerCase(),
    telefone: z.string().trim().min(6, 'Telefone inválido.').max(30).optional().or(z.literal('')),
    senha: strongPasswordSchema,
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().email('E-mail inválido.').max(160).toLowerCase(),
    senha: z.string().min(1, 'Informe a palavra-passe.').max(128),
    portal: z.enum(['gestao', 'leitores']).default('leitores'),
  })
  .strict();

const changePasswordSchema = z
  .object({
    senhaAtual: z.string().min(1, 'Informe a palavra-passe atual.').max(128),
    novaSenha: strongPasswordSchema,
  })
  .strict();

const forgotPasswordSchema = z
  .object({
    email: z.string().trim().email('E-mail inválido.').max(160).toLowerCase(),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(32, 'Token inválido.').max(128),
    novaSenha: strongPasswordSchema,
  })
  .strict();

router.get('/csrf-token', issueCsrfToken);

router.post('/register', authSensitiveLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const { nome, email, telefone, senha } = req.validatedBody;
    const existing = await query('SELECT id FROM usuarios WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ erro: 'Já existe uma conta registada com este e-mail.' });
    }

    const senhaHash = await bcrypt.hash(senha, 12);
    const numeroCartao = `CEPIM-LT-${generateRandomToken(3).toUpperCase()}`;

    const inserted = await query(
      `INSERT INTO usuarios (nome, email, telefone, numero_cartao, senha_hash, role, ativo)
       VALUES ($1, $2, $3, $4, $5, 'leitor', TRUE)
       RETURNING id, nome, email, telefone, numero_cartao, role`,
      [nome, email, telefone || null, numeroCartao, senhaHash]
    );

    const user = inserted.rows[0];
    const { ip, userAgent } = extractClientInfo(req);
    const accessToken = signAccessToken(user);
    const refreshRaw = generateRandomToken(32);

    await query(
      `INSERT INTO refresh_tokens (usuario_id, token_hash, ip, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
      [user.id, sha256(refreshRaw), ip, userAgent]
    );

    await recordLoginEvent({
      usuarioId: user.id,
      emailTentado: email,
      portal: 'leitores',
      ip,
      userAgent,
      sucesso: true,
      suspeito: false,
      motivo: 'Registo de novo leitor',
    });

    setAuthCookies(res, accessToken, refreshRaw, 'leitores');
    return res.status(201).json({
      mensagem: 'Conta criada com sucesso.',
      usuario: user,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', loginLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, senha, portal } = req.validatedBody;
    const { ip, userAgent } = extractClientInfo(req);

    const { rows } = await query(
      `SELECT id, nome, email, telefone, numero_cartao, senha_hash, role, ativo,
              failed_login_attempts, locked_until, last_login_ip
       FROM usuarios
       WHERE email = $1`,
      [email]
    );

    if (rows.length === 0) {
      await bcrypt.compare(senha, DUMMY_BCRYPT_HASH);
      await recordLoginEvent({
        usuarioId: null,
        emailTentado: email,
        portal,
        ip,
        userAgent,
        sucesso: false,
        suspeito: true,
        motivo: 'Tentativa de login com e-mail inexistente',
      });
      return res.status(401).json({ erro: 'Credenciais inválidas.' });
    }

    const user = rows[0];

    if (!user.ativo) {
      await recordLoginEvent({
        usuarioId: user.id,
        emailTentado: email,
        portal,
        ip,
        userAgent,
        sucesso: false,
        suspeito: true,
        motivo: 'Tentativa de login em conta desativada',
      });
      return res.status(403).json({ erro: 'Conta desativada. Contacte a administração.' });
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      await recordLoginEvent({
        usuarioId: user.id,
        emailTentado: email,
        portal,
        ip,
        userAgent,
        sucesso: false,
        suspeito: true,
        motivo: 'Tentativa de login durante bloqueio temporário',
      });
      return res.status(423).json({
        erro: 'Conta temporariamente bloqueada devido a múltiplas tentativas falhadas. Tente mais tarde.',
      });
    }

    const passwordOk = await bcrypt.compare(senha, user.senha_hash);
    if (!passwordOk) {
      const nextFailures = user.failed_login_attempts + 1;
      const shouldLock = nextFailures >= 5;
      await query(
        `UPDATE usuarios
         SET failed_login_attempts = $1,
             locked_until = CASE WHEN $2 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
             atualizado_em = NOW()
         WHERE id = $3`,
        [nextFailures, shouldLock, user.id]
      );

      await recordLoginEvent({
        usuarioId: user.id,
        emailTentado: email,
        portal,
        ip,
        userAgent,
        sucesso: false,
        suspeito: nextFailures >= 3,
        motivo: shouldLock
          ? 'Palavra-passe incorreta (conta bloqueada por 15 minutos)'
          : `Palavra-passe incorreta (tentativa ${nextFailures})`,
      });

      return res.status(401).json({ erro: 'Credenciais inválidas.' });
    }

    // Impede leitor de aceder ao portal administrativo
    if (portal === 'gestao' && !['admin', 'bibliotecario'].includes(user.role)) {
      await recordLoginEvent({
        usuarioId: user.id,
        emailTentado: email,
        portal,
        ip,
        userAgent,
        sucesso: false,
        suspeito: true,
        motivo: 'Tentativa de acesso à área administrativa com conta de leitor',
      });
      return res.status(403).json({
        erro: 'Acesso restrito à equipa da biblioteca. Utilize o Portal dos Leitores.',
      });
    }

    const suspiciousReasons = await detectSuspiciousLogin({ usuario: user, ip, userAgent });
    const isSuspicious = suspiciousReasons.length > 0;

    await query(
      `UPDATE usuarios
       SET failed_login_attempts = 0,
           locked_until = NULL,
           last_login_at = NOW(),
           last_login_ip = $1,
           atualizado_em = NOW()
       WHERE id = $2`,
      [ip, user.id]
    );

    await recordLoginEvent({
      usuarioId: user.id,
      emailTentado: email,
      portal,
      ip,
      userAgent,
      sucesso: true,
      suspeito: isSuspicious,
      motivo: isSuspicious
        ? suspiciousReasons.join('; ')
        : 'Login efetuado com sucesso',
    });

    const accessToken = signAccessToken(user);
    const refreshRaw = generateRandomToken(32);

    await query(
      `INSERT INTO refresh_tokens (usuario_id, token_hash, ip, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
      [user.id, sha256(refreshRaw), ip, userAgent]
    );

    setAuthCookies(res, accessToken, refreshRaw, portal);

    return res.json({
      usuario: {
        id: user.id,
        nome: user.nome,
        email: user.email,
        telefone: user.telefone,
        numero_cartao: user.numero_cartao,
        role: user.role,
      },
      alertaSeguranca: isSuspicious ? suspiciousReasons.join('; ') : null,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const portal = resolvePortal(req);
    const { refreshCookie } = getCookieNames(portal);
    const rawToken = req.cookies?.[refreshCookie];
    if (!rawToken || typeof rawToken !== 'string') {
      return res.status(401).json({ erro: 'Token de atualização ausente.' });
    }

    const tokenHash = sha256(rawToken);
    const { ip, userAgent } = extractClientInfo(req);

    const result = await withTransaction(async (client) => {
      const tokenRes = await client.query(
        `SELECT rt.id, rt.usuario_id, rt.expires_at, rt.revoked_at,
                u.id AS u_id, u.nome, u.email, u.telefone, u.numero_cartao, u.role, u.ativo
         FROM refresh_tokens rt
         JOIN usuarios u ON u.id = rt.usuario_id
         WHERE rt.token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (tokenRes.rows.length === 0) {
        return { errorStatus: 401, erro: 'Sessão inválida.' };
      }

      const row = tokenRes.rows[0];
      if (row.revoked_at || new Date(row.expires_at) <= new Date() || !row.ativo) {
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE usuario_id = $1 AND revoked_at IS NULL`,
          [row.usuario_id]
        );
        return { errorStatus: 401, erro: 'Sessão expirada ou revogada.' };
      }

      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [row.id]);

      const nextRefreshRaw = generateRandomToken(32);
      await client.query(
        `INSERT INTO refresh_tokens (usuario_id, token_hash, ip, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
        [row.usuario_id, sha256(nextRefreshRaw), ip, userAgent]
      );

      const user = {
        id: row.u_id,
        nome: row.nome,
        email: row.email,
        telefone: row.telefone,
        numero_cartao: row.numero_cartao,
        role: row.role,
      };
      return { user, accessToken: signAccessToken(user), nextRefreshRaw };
    });

    if (result.errorStatus) {
      clearAuthCookies(res, portal);
      return res.status(result.errorStatus).json({ erro: result.erro });
    }

    setAuthCookies(res, result.accessToken, result.nextRefreshRaw, portal);
    return res.json({ usuario: result.user });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const portal = resolvePortal(req);
    const { refreshCookie } = getCookieNames(portal);
    const rawToken = req.cookies?.[refreshCookie];
    if (rawToken && typeof rawToken === 'string') {
      await query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
        [sha256(rawToken)]
      );
    }
    clearAuthCookies(res, portal);
    return res.json({ mensagem: 'Sessão terminada com segurança.' });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const alertsRes = await query(
      `SELECT id, ip, user_agent, motivo, criado_em
       FROM login_audit_logs
       WHERE usuario_id = $1 AND suspeito = TRUE AND lido_pelo_usuario = FALSE
       ORDER BY criado_em DESC
       LIMIT 5`,
      [req.user.id]
    );

    const historyRes = await query(
      `SELECT id, portal, ip, user_agent, sucesso, suspeito, motivo, criado_em
       FROM login_audit_logs
       WHERE usuario_id = $1
       ORDER BY criado_em DESC
       LIMIT 10`,
      [req.user.id]
    );

    return res.json({
      usuario: req.user,
      alertasSeguranca: alertsRes.rows,
      ultimosAcessos: historyRes.rows,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/alerts/ack', authenticate, async (req, res, next) => {
  try {
    await query(
      `UPDATE login_audit_logs
       SET lido_pelo_usuario = TRUE
       WHERE usuario_id = $1 AND suspeito = TRUE AND lido_pelo_usuario = FALSE`,
      [req.user.id]
    );
    return res.json({ mensagem: 'Alertas marcados como lidos.' });
  } catch (err) {
    return next(err);
  }
});

router.post('/change-password', authenticate, validateBody(changePasswordSchema), async (req, res, next) => {
  try {
    const { senhaAtual, novaSenha } = req.validatedBody;
    const { rows } = await query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.user.id]);
    if (rows.length === 0) {
      return res.status(404).json({ erro: 'Utilizador não encontrado.' });
    }

    const ok = await bcrypt.compare(senhaAtual, rows[0].senha_hash);
    if (!ok) {
      return res.status(401).json({ erro: 'A palavra-passe atual está incorreta.' });
    }

    const novoHash = await bcrypt.hash(novaSenha, 12);
    await withTransaction(async (client) => {
      await client.query(
        'UPDATE usuarios SET senha_hash = $1, atualizado_em = NOW() WHERE id = $2',
        [novoHash, req.user.id]
      );
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE usuario_id = $1 AND revoked_at IS NULL',
        [req.user.id]
      );
    });

    clearAuthCookies(res, req.portal || resolvePortal(req));
    return res.json({
      mensagem: 'Palavra-passe alterada. Por segurança, inicie sessão novamente.',
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/forgot-password', authSensitiveLimiter, validateBody(forgotPasswordSchema), async (req, res, next) => {
  try {
    const { email } = req.validatedBody;
    const { rows } = await query('SELECT id, ativo FROM usuarios WHERE email = $1', [email]);

    if (rows.length > 0 && rows[0].ativo) {
      const userId = rows[0].id;
      const rawToken = generateRandomToken(32);
      const tokenHash = sha256(rawToken);

      await withTransaction(async (client) => {
        await client.query(
          'UPDATE password_reset_tokens SET used_at = NOW() WHERE usuario_id = $1 AND used_at IS NULL',
          [userId]
        );
        await client.query(
          `INSERT INTO password_reset_tokens (usuario_id, token_hash, expires_at)
           VALUES ($1, $2, NOW() + INTERVAL '15 minutes')`,
          [userId, tokenHash]
        );
      });

      if (!env.isProd) {
        console.info(
          `[CEPIM DEV] Link de redefinição (expira em 15 min) para ${email}: ?reset_token=${rawToken}`
        );
      }
    }

    return res.json({
      mensagem: 'Se o e-mail estiver registado, enviámos um código de redefinição válido por 15 minutos.',
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/reset-password', authSensitiveLimiter, validateBody(resetPasswordSchema), async (req, res, next) => {
  try {
    const { token, novaSenha } = req.validatedBody;
    const tokenHash = sha256(token);
    const { ip, userAgent } = extractClientInfo(req);

    const outcome = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT prt.id, prt.usuario_id, prt.expires_at, prt.used_at, u.email
         FROM password_reset_tokens prt
         JOIN usuarios u ON u.id = prt.usuario_id
         WHERE prt.token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (rows.length === 0) {
        return { status: 400, erro: 'Token de redefinição inválido.' };
      }

      const row = rows[0];
      if (row.used_at) {
        return { status: 400, erro: 'Este link de redefinição já foi utilizado.' };
      }
      if (new Date(row.expires_at) <= new Date()) {
        return { status: 400, erro: 'Este link de redefinição expirou. Solicite um novo.' };
      }

      const novoHash = await bcrypt.hash(novaSenha, 12);
      await client.query(
        `UPDATE usuarios
         SET senha_hash = $1, failed_login_attempts = 0, locked_until = NULL, atualizado_em = NOW()
         WHERE id = $2`,
        [novoHash, row.usuario_id]
      );
      await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [row.id]);
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE usuario_id = $1 AND revoked_at IS NULL',
        [row.usuario_id]
      );

      return { status: 200, userId: row.usuario_id, email: row.email };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json({ erro: outcome.erro });
    }

    await recordLoginEvent({
      usuarioId: outcome.userId,
      emailTentado: outcome.email,
      portal: 'leitores',
      ip,
      userAgent,
      sucesso: true,
      suspeito: true,
      motivo: 'Palavra-passe redefinida via link temporário',
    });

    return res.json({ mensagem: 'Palavra-passe redefinida com sucesso. Pode iniciar sessão.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
