const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { upload, saveValidatedCover } = require('../middleware/upload');

const router = express.Router();

const bookSchema = z
  .object({
    titulo: z.string().trim().min(2, 'Título obrigatório.').max(200),
    isbn: z
      .string()
      .trim()
      .regex(/^[0-9Xx-]{10,20}$/, 'ISBN inválido (10 a 20 caracteres numéricos/hífen).'),
    autor_id: z.coerce.number().int().positive('Autor inválido.'),
    categoria_id: z.coerce.number().int().positive('Categoria inválida.'),
    ano_publicacao: z.coerce.number().int().min(1000).max(2100).optional().nullable(),
    editora: z.string().trim().max(120).optional().nullable(),
    sinopse: z.string().trim().max(2000).optional().nullable(),
    localizacao: z.string().trim().max(60).optional().nullable(),
    exemplares_totais: z.coerce.number().int().min(1).max(200).default(1),
  })
  .strict();

router.get('/', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const categoriaId = req.query.categoria_id ? Number(req.query.categoria_id) : null;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    const conditions = [];
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      conditions.push(`(l.titulo ILIKE $${idx} OR l.isbn ILIKE $${idx} OR a.nome ILIKE $${idx} OR c.nome ILIKE $${idx})`);
    }

    if (Number.isInteger(categoriaId) && categoriaId > 0) {
      params.push(categoriaId);
      conditions.push(`l.categoria_id = $${params.length}`);
    }

    if (['disponivel', 'emprestado', 'indisponivel'].includes(status)) {
      params.push(status);
      conditions.push(`l.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await query(
      `SELECT l.id, l.titulo, l.isbn, l.autor_id, a.nome AS autor_nome,
              l.categoria_id, c.nome AS categoria_nome, l.ano_publicacao,
              l.editora, l.sinopse, l.localizacao, l.capa_url,
              l.exemplares_totais, l.exemplares_disponiveis, l.status,
              COALESCE(ROUND(AVG(cm.avaliacao)::numeric, 1), 0) AS media_avaliacao,
              COUNT(DISTINCT cm.id)::int AS total_comentarios
       FROM livros l
       JOIN autores a ON a.id = l.autor_id
       JOIN categorias c ON c.id = l.categoria_id
       LEFT JOIN comentarios_livros cm ON cm.livro_id = l.id
       ${whereClause}
       GROUP BY l.id, a.nome, c.nome
       ORDER BY l.titulo ASC`,
      params
    );

    return res.json({ livros: rows });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ erro: 'Identificador de livro inválido.' });
    }

    const { rows } = await query(
      `SELECT l.id, l.titulo, l.isbn, l.autor_id, a.nome AS autor_nome,
              l.categoria_id, c.nome AS categoria_nome, l.ano_publicacao,
              l.editora, l.sinopse, l.localizacao, l.capa_url,
              l.exemplares_totais, l.exemplares_disponiveis, l.status
       FROM livros l
       JOIN autores a ON a.id = l.autor_id
       JOIN categorias c ON c.id = l.categoria_id
       WHERE l.id = $1`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ erro: 'Livro não encontrado.' });
    }

    const comments = await query(
      `SELECT cm.id, cm.avaliacao, cm.comentario, cm.criado_em,
              u.id AS usuario_id, u.nome AS autor_comentario
       FROM comentarios_livros cm
       JOIN usuarios u ON u.id = cm.usuario_id
       WHERE cm.livro_id = $1
       ORDER BY cm.criado_em DESC`,
      [id]
    );

    return res.json({
      livro: rows[0],
      comentarios: comments.rows,
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRole('admin', 'bibliotecario'),
  validateBody(bookSchema),
  async (req, res, next) => {
    try {
      const b = req.validatedBody;
      const dup = await query('SELECT id FROM livros WHERE isbn = $1', [b.isbn]);
      if (dup.rows.length > 0) {
        return res.status(409).json({ erro: 'Já existe um livro registado com este ISBN.' });
      }

      const { rows } = await query(
        `INSERT INTO livros (
          titulo, isbn, autor_id, categoria_id, ano_publicacao, editora,
          sinopse, localizacao, exemplares_totais, exemplares_disponiveis, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'disponivel')
        RETURNING *`,
        [
          b.titulo,
          b.isbn,
          b.autor_id,
          b.categoria_id,
          b.ano_publicacao ?? null,
          b.editora || null,
          b.sinopse || null,
          b.localizacao || null,
          b.exemplares_totais,
        ]
      );

      return res.status(201).json({ livro: rows[0] });
    } catch (err) {
      if (err.code === '23503') {
        return res.status(400).json({ erro: 'Autor ou categoria inexistente.' });
      }
      return next(err);
    }
  }
);

router.put(
  '/:id',
  authenticate,
  requireRole('admin', 'bibliotecario'),
  validateBody(bookSchema),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ erro: 'Identificador inválido.' });
      }

      const currentRes = await query('SELECT * FROM livros WHERE id = $1', [id]);
      if (currentRes.rows.length === 0) {
        return res.status(404).json({ erro: 'Livro não encontrado.' });
      }

      const current = currentRes.rows[0];
      const b = req.validatedBody;
      const emprestadosAtuais = current.exemplares_totais - current.exemplares_disponiveis;

      if (b.exemplares_totais < emprestadosAtuais) {
        return res.status(400).json({
          erro: `Existem ${emprestadosAtuais} exemplar(es) atualmente emprestados.`,
        });
      }

      const novosDisponiveis = b.exemplares_totais - emprestadosAtuais;
      const novoStatus = novosDisponiveis > 0 ? 'disponivel' : 'emprestado';

      const { rows } = await query(
        `UPDATE livros
         SET titulo = $1, isbn = $2, autor_id = $3, categoria_id = $4,
             ano_publicacao = $5, editora = $6, sinopse = $7, localizacao = $8,
             exemplares_totais = $9, exemplares_disponiveis = $10, status = $11,
             atualizado_em = NOW()
         WHERE id = $12
         RETURNING *`,
        [
          b.titulo,
          b.isbn,
          b.autor_id,
          b.categoria_id,
          b.ano_publicacao ?? null,
          b.editora || null,
          b.sinopse || null,
          b.localizacao || null,
          b.exemplares_totais,
          novosDisponiveis,
          novoStatus,
          id,
        ]
      );

      return res.json({ livro: rows[0] });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ erro: 'ISBN já utilizado por outro livro.' });
      }
      return next(err);
    }
  }
);

router.post(
  '/:id/cover',
  authenticate,
  requireRole('admin', 'bibliotecario'),
  upload.single('capa'),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ erro: 'Identificador de livro inválido.' });
      }

      const existing = await query('SELECT id FROM livros WHERE id = $1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ erro: 'Livro não encontrado.' });
      }

      const capaUrl = saveValidatedCover(req.file);
      const { rows } = await query(
        'UPDATE livros SET capa_url = $1, atualizado_em = NOW() WHERE id = $2 RETURNING id, capa_url',
        [capaUrl, id]
      );

      return res.json({ livro: rows[0] });
    } catch (err) {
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

      const activeLoans = await query(
        `SELECT COUNT(*)::int AS total FROM emprestimos WHERE livro_id = $1 AND status IN ('ativo', 'atrasado')`,
        [id]
      );
      if (activeLoans.rows[0].total > 0) {
        return res.status(409).json({
          erro: 'Não é possível remover um livro com empréstimos ativos.',
        });
      }

      const del = await query('DELETE FROM livros WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ erro: 'Livro não encontrado.' });
      }
      return res.json({ mensagem: 'Livro removido com sucesso.' });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
