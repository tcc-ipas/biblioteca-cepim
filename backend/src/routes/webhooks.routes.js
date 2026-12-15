const express = require('express');
const { z } = require('zod');
const env = require('../config/env');
const { withTransaction } = require('../config/db');
const { signHmac, safeEqualHex } = require('../utils/crypto');

const router = express.Router();

const webhookSchema = z
  .object({
    evento_id: z.string().trim().min(6).max(120),
    emprestimo_id: z.coerce.number().int().positive(),
    valor_aoa: z.coerce.number().int().positive(),
    status: z.enum(['pago', 'confirmado']),
  })
  .strict();

// Recebe Buffer bruto para validar assinatura HMAC exata antes de confiar no payload
router.post('/payment', express.raw({ type: 'application/json', limit: '32kb' }), async (req, res, next) => {
  try {
    const sigHeader = req.headers['x-webhook-signature'];
    const tsHeader = req.headers['x-webhook-timestamp'];

    if (typeof sigHeader !== 'string' || typeof tsHeader !== 'string') {
      return res.status(401).json({ erro: 'Assinatura de pagamento ausente.' });
    }

    const tsSeconds = Number(tsHeader);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > 300) {
      return res.status(401).json({ erro: 'Timestamp do webhook expirado ou inválido.' });
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const expectedSig = signHmac(env.PAYMENT_WEBHOOK_SECRET, `${tsHeader}.${rawBody}`);
    const providedHex = sigHeader.replace(/^sha256=/i, '').trim().toLowerCase();

    if (!safeEqualHex(providedHex, expectedSig)) {
      console.warn('[CEPIM SEGURANÇA] Webhook de pagamento rejeitado: assinatura HMAC inválida.');
      return res.status(401).json({ erro: 'Assinatura do webhook inválida.' });
    }

    let jsonBody;
    try {
      jsonBody = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ erro: 'JSON inválido.' });
    }

    const parsed = webhookSchema.safeParse(jsonBody);
    if (!parsed.success) {
      return res.status(400).json({ erro: 'Payload do webhook inválido.' });
    }

    const payload = parsed.data;

    const outcome = await withTransaction(async (client) => {
      const dup = await client.query(
        'SELECT id FROM pagamentos_webhooks WHERE evento_id = $1',
        [payload.evento_id]
      );
      if (dup.rows.length > 0) {
        return { status: 200, mensagem: 'Evento já processado (idempotente).' };
      }

      const loanRes = await client.query(
        'SELECT id, multa_calculada_aoa, multa_paga FROM emprestimos WHERE id = $1 FOR UPDATE',
        [payload.emprestimo_id]
      );
      if (loanRes.rows.length === 0) {
        return { status: 404, erro: 'Empréstimo não encontrado.' };
      }

      const loan = loanRes.rows[0];
      if (loan.multa_calculada_aoa <= 0) {
        return { status: 400, erro: 'Este empréstimo não possui multa pendente.' };
      }

      // Confere o valor no servidor — nunca confia no valor do cliente se for menor
      if (payload.valor_aoa < loan.multa_calculada_aoa) {
        return {
          status: 400,
          erro: 'Valor pago inferior à multa calculada no servidor.',
        };
      }

      await client.query(
        `INSERT INTO pagamentos_webhooks (evento_id, emprestimo_id, valor_aoa, status)
         VALUES ($1, $2, $3, $4)`,
        [payload.evento_id, payload.emprestimo_id, payload.valor_aoa, payload.status]
      );

      await client.query('UPDATE emprestimos SET multa_paga = TRUE WHERE id = $1', [
        payload.emprestimo_id,
      ]);

      return { status: 200, mensagem: 'Pagamento confirmado e verificado por assinatura.' };
    });

    if (outcome.erro) {
      return res.status(outcome.status).json({ erro: outcome.erro });
    }
    return res.json({ mensagem: outcome.mensagem });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
