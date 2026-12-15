const express = require('express');
const { z } = require('zod');
const { query, withTransaction } = require('../config/db');
const env = require('../config/env');
const { authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const router = express.Router();

const createLoanSchema = z
  .object({
    livro_id: z.coerce.number().int().positive('Livro inválido.'),
    usuario_id: z.coerce.number().int().positive().optional(),
    observacoes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

async function syncOverdueLoans() {
  await query(
    `UPDATE emprestimos
     SET status = 'atrasado',
         multa_calculada_aoa = GREATEST(1, CEIL(EXTRACT(EPOCH FROM (NOW() - data_prevista_devolucao)) / 86400))::int * $1
     WHERE status IN ('ativo', 'atrasado')
       AND data_devolucao IS NULL
       AND data_prevista_devolucao < NOW()`,
    [env.DAILY_FINE_AOA]
  );
}

router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    await syncOverdueLoans();

    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    const conditions = [];
    const params = [];

    if (!isStaff) {
      params.push(req.user.id);
      conditions.push(`e.usuario_id = $${params.length}`);
    }

    if (['ativo', 'devolvido', 'atrasado'].includes(statusFilter)) {
      params.push(statusFilter);
      conditions.push(`e.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await query(
      `SELECT e.id, e.livro_id, l.titulo AS livro_titulo, l.isbn AS livro_isbn,
              e.usuario_id, u.nome AS leitor_nome, u.numero_cartao AS leitor_cartao,
              e.data_emprestimo, e.data_prevista_devolucao, e.data_devolucao,
              e.status, e.multa_calculada_aoa, e.multa_paga, e.observacoes
       FROM emprestimos e
       JOIN livros l ON l.id = e.livro_id
       JOIN usuarios u ON u.id = e.usuario_id
       ${whereClause}
       ORDER BY e.data_emprestimo DESC`,
      params
    );

    return res.json({ emprestimos: rows });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ erro: 'Identificador de empréstimo inválido.' });
    }

    const { rows } = await query(
      `SELECT e.*, l.titulo AS livro_titulo, u.nome AS leitor_nome
       FROM emprestimos e
       JOIN livros l ON l.id = e.livro_id
       JOIN usuarios u ON u.id = e.usuario_id
       WHERE e.id = $1`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ erro: 'Empréstimo não encontrado.' });
    }

    const loan = rows[0];
    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);
    if (!isStaff && loan.usuario_id !== req.user.id) {
      return res.status(403).json({ erro: 'Acesso negado: este empréstimo pertence a outro leitor.' });
    }

    return res.json({ emprestimo: loan });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validateBody(createLoanSchema), async (req, res, next) => {
  try {
    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);
    const { livro_id, usuario_id, observacoes } = req.validatedBody;
    const targetUserId = isStaff && usuario_id ? usuario_id : req.user.id;

    const outcome = await withTransaction(async (client) => {
      const userRes = await client.query(
        'SELECT id, ativo, role FROM usuarios WHERE id = $1',
        [targetUserId]
      );
      if (userRes.rows.length === 0 || !userRes.rows[0].ativo) {
        return { status: 404, erro: 'Leitor não encontrado ou inativo.' };
      }

      const bookRes = await client.query(
        `SELECT id, titulo, exemplares_totais, exemplares_disponiveis, status, taxa_emprestimo_aoa
         FROM livros
         WHERE id = $1
         FOR UPDATE`,
        [livro_id]
      );
      if (bookRes.rows.length === 0) {
        return { status: 404, erro: 'Livro não encontrado.' };
      }

      const book = bookRes.rows[0];
      if (book.status !== 'disponivel' || book.exemplares_disponiveis <= 0) {
        return {
          status: 409,
          erro: 'Este livro encontra-se atualmente emprestado. Pode efetuar uma reserva.',
        };
      }

      const dupLoan = await client.query(
        `SELECT id FROM emprestimos
         WHERE livro_id = $1 AND usuario_id = $2 AND status IN ('ativo', 'atrasado')`,
        [livro_id, targetUserId]
      );
      if (dupLoan.rows.length > 0) {
        return { status: 409, erro: 'Já possui um empréstimo ativo deste livro.' };
      }

      const activeCountRes = await client.query(
        `SELECT COUNT(*)::int AS total FROM emprestimos
         WHERE usuario_id = $1 AND status IN ('ativo', 'atrasado')`,
        [targetUserId]
      );
      if (activeCountRes.rows[0].total >= 2) {
        return {
          status: 409,
          erro: 'Limite máximo de 2 empréstimos ativos atingido. Devolva um livro antes de emprestar outro.',
        };
      }

      const newAvailable = book.exemplares_disponiveis - 1;
      const newStatus = newAvailable <= 0 ? 'emprestado' : 'disponivel';

      await client.query(
        `UPDATE livros
         SET exemplares_disponiveis = $1, status = $2, atualizado_em = NOW()
         WHERE id = $3`,
        [newAvailable, newStatus, livro_id]
      );

      // Autoridade do servidor para prazo e taxa (ignora qualquer valor do cliente)
      const inserted = await client.query(
        `INSERT INTO emprestimos (
          livro_id, usuario_id, data_prevista_devolucao, status, multa_calculada_aoa, observacoes, criado_por
        )
        VALUES ($1, $2, NOW() + make_interval(days => $3), 'ativo', $4, $5, $6)
        RETURNING *`,
        [
          livro_id,
          targetUserId,
          env.LOAN_DURATION_DAYS,
          book.taxa_emprestimo_aoa,
          observacoes || null,
          req.user.id,
        ]
      );

      await client.query(
        `UPDATE reservas
         SET status = 'atendida'
         WHERE livro_id = $1 AND usuario_id = $2 AND status = 'ativa'`,
        [livro_id, targetUserId]
      );

      return { status: 201, emprestimo: inserted.rows[0], livroStatus: newStatus };
    });

    if (outcome.status !== 201) {
      return res.status(outcome.status).json({ erro: outcome.erro });
    }

    return res.status(201).json({
      mensagem: 'Empréstimo registado com sucesso.',
      emprestimo: outcome.emprestimo,
      livroStatus: outcome.livroStatus,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/return', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ erro: 'Identificador de empréstimo inválido.' });
    }

    const isStaff = ['admin', 'bibliotecario'].includes(req.user.role);

    const outcome = await withTransaction(async (client) => {
      const loanRes = await client.query('SELECT * FROM emprestimos WHERE id = $1 FOR UPDATE', [id]);
      if (loanRes.rows.length === 0) {
        return { status: 404, erro: 'Empréstimo não encontrado.' };
      }

      const loan = loanRes.rows[0];
      if (!isStaff && loan.usuario_id !== req.user.id) {
        return { status: 403, erro: 'Acesso negado: não pode devolver empréstimo de outro leitor.' };
      }

      if (loan.status === 'devolvido') {
        return { status: 409, erro: 'Este livro já foi devolvido.' };
      }

      const bookRes = await client.query('SELECT * FROM livros WHERE id = $1 FOR UPDATE', [loan.livro_id]);
      const book = bookRes.rows[0];

      const now = new Date();
      const due = new Date(loan.data_prevista_devolucao);
      const overdueDays = now > due ? Math.ceil((now - due) / 86400000) : 0;
      const serverFine = overdueDays * env.DAILY_FINE_AOA;

      const updatedLoan = await client.query(
        `UPDATE emprestimos
         SET status = 'devolvido',
             data_devolucao = NOW(),
             multa_calculada_aoa = $1
         WHERE id = $2
         RETURNING *`,
        [serverFine, id]
      );

      const nextAvailable = Math.min(book.exemplares_totais, book.exemplares_disponiveis + 1);
      await client.query(
        `UPDATE livros
         SET exemplares_disponiveis = $1, status = 'disponivel', atualizado_em = NOW()
         WHERE id = $2`,
        [nextAvailable, book.id]
      );

      return { status: 200, emprestimo: updatedLoan.rows[0] };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json({ erro: outcome.erro });
    }

    return res.json({
      mensagem: 'Devolução registada. O livro voltou a ficar disponível.',
      emprestimo: outcome.emprestimo,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
