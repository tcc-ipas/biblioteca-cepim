const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { query } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { generateRandomToken } = require('../utils/crypto');

const router = express.Router();

const createReaderSchema = z
  .object({
    nome: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(160).toLowerCase(),
    telefone: z.string().trim().max(30).optional().or(z.literal('')),
    senha: z
      .string()
      .min(8)
      .max(128)
      .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), {
        message: 'A palavra-passe deve incluir maiúsculas, minúsculas e números.',
      }),
  })
  .strict();

const toggleStatusSchema = z
  .object({
    ativo: z.boolean(),
  })
  .strict();

router.use(authenticate, requireRole('admin', 'bibliotecario'));

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT u.id, u.nome, u.email, u.telefone, u.numero_cartao, u.ativo,
              u.criado_em, u.last_login_at,
              COUNT(e.id) FILTER (WHERE e.status IN ('ativo', 'atrasado'))::int AS emprestimos_ativos
       FROM usuarios u
       LEFT JOIN emprestimos e ON e.usuario_id = u.id
       WHERE u.role = 'leitor'
       GROUP BY u.id
       ORDER BY u.nome ASC`
    );
    return res.json({ leitores: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validateBody(createReaderSchema), async (req, res, next) => {
  try {
    const { nome, email, telefone, senha } = req.validatedBody;
    const dup = await query('SELECT id FROM usuarios WHERE email = $1', [email]);
    if (dup.rows.length > 0) {
      return res.status(409).json({ erro: 'E-mail já registado.' });
    }

    const senhaHash = await bcrypt.hash(senha, 12);
    const numeroCartao = `CEPIM-LT-${generateRandomToken(3).toUpperCase()}`;

    const { rows } = await query(
      `INSERT INTO usuarios (nome, email, telefone, numero_cartao, senha_hash, role, ativo)
       VALUES ($1, $2, $3, $4, $5, 'leitor', TRUE)
       RETURNING id, nome, email, telefone, numero_cartao, ativo, criado_em`,
      [nome, email, telefone || null, numeroCartao, senhaHash]
    );
    return res.status(201).json({ leitor: rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', validateBody(toggleStatusSchema), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ erro: 'Identificador inválido.' });
    }

    const { rows } = await query(
      `UPDATE usuarios
       SET ativo = $1, atualizado_em = NOW()
       WHERE id = $2 AND role = 'leitor'
       RETURNING id, nome, email, ativo`,
      [req.validatedBody.ativo, id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ erro: 'Leitor não encontrado.' });
    }
    return res.json({ leitor: rows[0] });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
