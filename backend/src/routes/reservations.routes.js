const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

const createReservationSchema = z
  .object({
    livro_id: z.coerce.number().int().positive('Livro inválido.'),
  })
  .strict();

router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);
    const params = [];
    const whereClause = isStaff ? '' : 'WHERE r.usuario_id = $1';
    if (!isStaff) {
      params.push(req.user.id);
    }

    const { rows } = await query(
      `SELECT r.id, r.livro_id, l.titulo AS livro_titulo, l.status AS livro_status,
              r.usuario_id, u.nome AS leitor_nome, r.status, r.criado_em, r.expira_em
       FROM reservas r
       JOIN livros l ON l.id = r.livro_id
       JOIN usuarios u ON u.id = r.usuario_id
       ${whereClause}
       ORDER BY r.criado_em DESC`,
      params
    );

    return res.json({ reservas: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validateBody(createReservationSchema), async (req, res, next) => {
  try {
    const { livro_id } = req.validatedBody;

    const bookRes = await query('SELECT id FROM livros WHERE id = $1', [livro_id]);
    if (bookRes.rows.length === 0) {
      return res.status(404).json({ erro: 'Livro não encontrado.' });
    }

    const dup = await query(
      `SELECT id FROM reservas WHERE livro_id = $1 AND usuario_id = $2 AND status = 'ativa'`,
      [livro_id, req.user.id]
    );
    if (dup.rows.length > 0) {
      return res.status(409).json({ erro: 'Já possui uma reserva ativa para este livro.' });
    }

    const { rows } = await query(
      `INSERT INTO reservas (livro_id, usuario_id, status, expira_em)
       VALUES ($1, $2, 'ativa', NOW() + INTERVAL '48 hours')
       RETURNING *`,
      [livro_id, req.user.id]
    );

    return res.status(201).json({
      mensagem: 'Reserva registada com validade de 48 horas.',
      reserva: rows[0],
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ erro: 'Identificador inválido.' });
    }

    const existing = await query('SELECT * FROM reservas WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ erro: 'Reserva não encontrada.' });
    }

    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);
    if (!isStaff && existing.rows[0].usuario_id !== req.user.id) {
      return res.status(403).json({ erro: 'Acesso negado: esta reserva pertence a outro leitor.' });
    }

    await query(`UPDATE reservas SET status = 'cancelada' WHERE id = $1`, [id]);
    return res.json({ mensagem: 'Reserva cancelada com sucesso.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
