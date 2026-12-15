const express = require('express');
const { query } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, requireRole('admin', 'bibliotecario'));

router.get('/overview', async (req, res, next) => {
  try {
    const statsRes = await query(`
      SELECT
        COALESCE(SUM(exemplares_totais), 0)::int AS total_exemplares,
        COALESCE(SUM(exemplares_disponiveis), 0)::int AS exemplares_disponiveis,
        COUNT(*)::int AS total_titulos,
        COUNT(*) FILTER (WHERE status = 'emprestado')::int AS titulos_emprestados
      FROM livros
    `);

    const loansStats = await query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'ativo')::int AS emprestimos_ativos,
        COUNT(*) FILTER (WHERE status = 'atrasado')::int AS emprestimos_atrasados,
        COUNT(*) FILTER (WHERE status = 'devolvido')::int AS total_devolvidos
      FROM emprestimos
    `);

    const readersStats = await query(`
      SELECT COUNT(*)::int AS leitores_registados
      FROM usuarios
      WHERE role = 'leitor' AND ativo = TRUE
    `);

    const movementRes = await query(`
      WITH meses AS (
        SELECT generate_series(
          date_trunc('month', NOW()) - INTERVAL '5 months',
          date_trunc('month', NOW()),
          INTERVAL '1 month'
        ) AS mes
      )
      SELECT
        to_char(m.mes, 'Mon') AS label,
        COUNT(e.id) FILTER (WHERE date_trunc('month', e.data_emprestimo) = m.mes)::int AS emprestimos,
        COUNT(e.id) FILTER (WHERE date_trunc('month', e.data_devolucao) = m.mes)::int AS devolucoes
      FROM meses m
      LEFT JOIN emprestimos e
        ON date_trunc('month', e.data_emprestimo) = m.mes
        OR date_trunc('month', e.data_devolucao) = m.mes
      GROUP BY m.mes
      ORDER BY m.mes ASC
    `);

    const topCategories = await query(`
      SELECT c.nome, COUNT(l.id)::int AS total_livros
      FROM categorias c
      LEFT JOIN livros l ON l.categoria_id = c.id
      GROUP BY c.id
      ORDER BY total_livros DESC, c.nome ASC
      LIMIT 6
    `);

    const unreadAlertsRes = await query(`
      SELECT COUNT(*)::int AS total
      FROM login_audit_logs
      WHERE suspeito = TRUE AND lido_pelo_admin = FALSE
    `);

    const bookSummary = statsRes.rows[0];
    const loanSummary = loansStats.rows[0];
    const totalEmprestados = bookSummary.total_exemplares - bookSummary.exemplares_disponiveis;

    return res.json({
      indicadores: {
        totalExemplares: bookSummary.total_exemplares,
        exemplaresDisponiveis: bookSummary.exemplares_disponiveis,
        livrosEmprestados: totalEmprestados,
        totalTitulos: bookSummary.total_titulos,
        leitoresRegistados: readersStats.rows[0].leitores_registados,
        emprestimosAtivos: loanSummary.emprestimos_ativos,
        emprestimosAtrasados: loanSummary.emprestimos_atrasados,
        totalDevolvidos: loanSummary.total_devolvidos,
        alertasSuspeitosNaoLidos: unreadAlertsRes.rows[0].total,
      },
      movimentoMensal: movementRes.rows,
      categoriasPopulares: topCategories.rows,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/security-alerts', requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT id, usuario_id, email_tentado, portal, ip, user_agent,
             sucesso, suspeito, motivo, lido_pelo_admin, criado_em
      FROM login_audit_logs
      ORDER BY criado_em DESC
      LIMIT 50
    `);
    return res.json({ logs: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/security-alerts/ack', requireRole('admin'), async (req, res, next) => {
  try {
    await query('UPDATE login_audit_logs SET lido_pelo_admin = TRUE WHERE suspeito = TRUE');
    return res.json({ mensagem: 'Alertas de segurança marcados como revistos.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
