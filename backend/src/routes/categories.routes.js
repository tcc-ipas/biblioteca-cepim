const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

const categorySchema = z
  .object({
    nome: z.string().trim().min(2, 'Nome obrigatório.').max(80),
    descricao: z.string().trim().max(400).optional().nullable(),
  })
  .strict();

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.id, c.nome, c.descricao, COUNT(l.id)::int AS total_livros
       FROM categorias c
       LEFT JOIN livros l ON l.categoria_id = c.id
       GROUP BY c.id
       ORDER BY c.nome ASC`
    );
    return res.json({ categorias: rows });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRole('admin', 'bibliotecario'),
  validateBody(categorySchema),
  async (req, res, next) => {
    try {
      const { nome, descricao } = req.validatedBody;
      const { rows } = await query(
        'INSERT INTO categorias (nome, descricao) VALUES ($1, $2) RETURNING *',
        [nome, descricao || null]
      );
      return res.status(201).json({ categoria: rows[0] });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ erro: 'Categoria já existente.' });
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
      const del = await query('DELETE FROM categorias WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ erro: 'Categoria não encontrada.' });
      }
      return res.json({ mensagem: 'Categoria removida.' });
    } catch (err) {
      if (err.code === '23503') {
        return res.status(409).json({ erro: 'Existem livros associados a esta categoria.' });
      }
      return next(err);
    }
  }
);

module.exports = router;
