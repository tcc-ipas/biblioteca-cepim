const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { cleanPlainText } = require('../utils/sanitize');

const router = express.Router();

const commentSchema = z
  .object({
    avaliacao: z.coerce.number().int().min(1).max(5),
    comentario: z.string().trim().min(3, 'Comentário muito curto.').max(600, 'Máximo de 600 caracteres.'),
  })
  .strict();

router.post('/:livroId/comments', authenticate, validateBody(commentSchema), async (req, res, next) => {
  try {
    const livroId = Number(req.params.livroId);
    if (!Number.isInteger(livroId) || livroId <= 0) {
      return res.status(400).json({ erro: 'Livro inválido.' });
    }

    const bookRes = await query('SELECT id FROM livros WHERE id = $1', [livroId]);
    if (bookRes.rows.length === 0) {
      return res.status(404).json({ erro: 'Livro não encontrado.' });
    }

    const cleanComment = cleanPlainText(req.validatedBody.comentario);
    const { rows } = await query(
      `INSERT INTO comentarios_livros (livro_id, usuario_id, avaliacao, comentario)
       VALUES ($1, $2, $3, $4)
       RETURNING id, livro_id, usuario_id, avaliacao, comentario, criado_em`,
      [livroId, req.user.id, req.validatedBody.avaliacao, cleanComment]
    );

    return res.status(201).json({
      comentario: {
        ...rows[0],
        autor_comentario: req.user.nome,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/comments/:commentId', authenticate, async (req, res, next) => {
  try {
    const commentId = Number(req.params.commentId);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return res.status(400).json({ erro: 'Identificador inválido.' });
    }

    const existing = await query('SELECT usuario_id FROM comentarios_livros WHERE id = $1', [commentId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ erro: 'Comentário não encontrado.' });
    }

    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);
    if (!isStaff && existing.rows[0].usuario_id !== req.user.id) {
      return res.status(403).json({ erro: 'Acesso negado.' });
    }

    await query('DELETE FROM comentarios_livros WHERE id = $1', [commentId]);
    return res.json({ mensagem: 'Comentário removido.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
