const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

const authorSchema = z
  .object({
    nome: z.string().trim().min(2, 'Nome obrigatório.').max(120),
    nacionalidade: z.string().trim().max(80).optional().nullable(),
    biografia: z.string().trim().max(600).optional().nullable(),
  })
  .strict();

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT a.id, a.nome, a.nacionalidade, a.biografia, COUNT(l.id)::int AS total_livros
       FROM autores a
       LEFT JOIN livros l ON l.autor_id = a.id
       GROUP BY a.id
       ORDER BY a.nome ASC`
    );
    return res.json({ autores: rows });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRole('admin', 'bibliotecario'),
  validateBody(authorSchema),
  async (req, res, next) => {
    try {
      const { nome, nacionalidade, biografia } = req.validatedBody;
      const { rows } = await query(
        'INSERT INTO autores (nome, nacionalidade, biografia) VALUES ($1, $2, $3) RETURNING *',
        [nome, nacionalidade || null, biografia || null]
      );
      return res.status(201).json({ autor: rows[0] });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ erro: 'Autor já registado.' });
      }
      return next(err);
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  requireRole('admin', 'bibliotecario'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ erro: 'Identificador inválido.' });
      }
      const del = await query('DELETE FROM autores WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ erro: 'Autor não encontrado.' });
      }
      return res.json({ mensagem: 'Autor removido.' });
    } catch (err) {
      if (err.code === '23503') {
        return res.status(409).json({ erro: 'Existem livros associados a este autor.' });
      }
      return next(err);
    }
  }
);

module.exports = router;
