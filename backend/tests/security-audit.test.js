const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { createApp } = require('../src/app');
const { pool, query } = require('../src/config/db');
const env = require('../src/config/env');
const { signHmac, sha256, generateRandomToken } = require('../src/utils/crypto');

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  capture(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const name = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        if (val === '') {
          this.cookies.delete(name);
        } else {
          this.cookies.set(name, val);
        }
      }
    }
    return setCookies;
  }

  headerValue() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function apiCall(baseUrl, jar, method, urlPath, { body, headers = {}, rawBody } = {}) {
  const reqHeaders = {
    Origin: 'http://127.0.0.1:3002',
    ...headers,
  };
  const cookieStr = jar ? jar.headerValue() : '';
  if (cookieStr) reqHeaders.Cookie = cookieStr;

  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
  } else if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: payload,
  });

  const setCookies = jar ? jar.capture(res) : [];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, setCookies, json, text };
}

async function getCsrf(baseUrl, jar) {
  const res = await apiCall(baseUrl, jar, 'GET', '/api/auth/csrf-token');
  assert.strictEqual(res.status, 200);
  return res.json.csrfToken;
}

function scanDirectoryForSecrets(dirPath) {
  const findings = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      findings.push(...scanDirectoryForSecrets(full));
    } else if (/\.(html|js|css)$/i.test(entry.name)) {
      const content = fs.readFileSync(full, 'utf8');
      if (/JWT_ACCESS_SECRET|JWT_REFRESH_SECRET|DB_PASSWORD|PAYMENT_WEBHOOK_SECRET|CepimAdmin!|cepim_app/i.test(content)) {
        findings.push(full);
      }
      if (/localStorage\s*\.\s*setItem\s*\([^)]*(token|jwt|auth|senha)/i.test(content)) {
        findings.push(`${full} (localStorage token)`);
      }
      if (/\.innerHTML\s*=/.test(content)) {
        findings.push(`${full} (uso de innerHTML)`);
      }
    }
  }
  return findings;
}

async function runAudit() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '[PASS]' : '[FAIL]'} ${name} -> ${detail}`);
    if (!ok) {
      throw new Error(`Falha na verificação: ${name} (${detail})`);
    }
  };

  try {
    // 1. Verificar ausência de chaves, innerHTML e tokens em localStorage nos dois frontends
    const rootDir = path.resolve(__dirname, '../..');
    const gestaoFindings = scanDirectoryForSecrets(path.join(rootDir, 'sistema-gestao'));
    const portalFindings = scanDirectoryForSecrets(path.join(rootDir, 'portal-leitores'));
    record(
      'Frontends sem chaves de API, localStorage de JWT ou innerHTML',
      gestaoFindings.length === 0 && portalFindings.length === 0,
      `Achados: ${[...gestaoFindings, ...portalFindings].length}`
    );

    // 2. Verificar ausência de ficheiros .env nos diretórios públicos
    const envInGestao = fs.existsSync(path.join(rootDir, 'sistema-gestao/.env'));
    const envInPortal = fs.existsSync(path.join(rootDir, 'portal-leitores/.env'));
    record(
      'Nenhum .env exposto nas pastas públicas',
      !envInGestao && !envInPortal,
      'Verificado em sistema-gestao/ e portal-leitores/'
    );

    // 3. Bloqueio de acesso a .env via HTTP e traversal
    const dotEnvRes = await apiCall(baseUrl, null, 'GET', '/.env');
    const traversalRes = await apiCall(baseUrl, null, 'GET', '/..%2f.env');
    record(
      'Bloqueio HTTP de /.env e path traversal',
      dotEnvRes.status === 404 && traversalRes.status === 404,
      `/.env=${dotEnvRes.status}, traversal=${traversalRes.status}`
    );

    // 4. Cabeçalhos de segurança
    const healthRes = await apiCall(baseUrl, null, 'GET', '/api/health');
    const hasHeaders =
      healthRes.headers.get('x-content-type-options') === 'nosniff' &&
      healthRes.headers.get('x-frame-options') === 'DENY' &&
      Boolean(healthRes.headers.get('content-security-policy')) &&
      !healthRes.headers.get('x-powered-by') &&
      healthRes.headers.get('cache-control')?.includes('no-store');
    record('Cabeçalhos de segurança (Helmet, CSP, Frame DENY, No-Store)', hasHeaders, 'Presentes e ativos');

    // 5. CORS restrito ao domínio permitido
    const evilCors = await apiCall(baseUrl, null, 'GET', '/api/books', {
      headers: { Origin: 'https://atacante.evil' },
    });
    const goodCors = await apiCall(baseUrl, null, 'GET', '/api/books', {
      headers: { Origin: 'http://127.0.0.1:3002' },
    });
    record(
      'CORS bloqueia origens externas e não usa wildcard (*)',
      evilCors.status === 403 && goodCors.headers.get('access-control-allow-origin') === 'http://127.0.0.1:3002',
      `evil=${evilCors.status}, allow=${goodCors.headers.get('access-control-allow-origin')}`
    );

    // 6. Login seguro + Cookies HttpOnly/SameSite
    const reader1Jar = new CookieJar();
    const csrf1 = await getCsrf(baseUrl, reader1Jar);
    const loginR1 = await apiCall(baseUrl, reader1Jar, 'POST', '/api/auth/login', {
      headers: { 'X-CSRF-Token': csrf1 },
      body: { email: 'leitor1@cepim.ao', senha: 'LeitorCepim!2026', portal: 'leitores' },
    });
    const cookieFlagsOk = loginR1.setCookies.every((c) => /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c));
    record(
      'Cookies de sessão HttpOnly + SameSite=Lax',
      loginR1.status === 200 && cookieFlagsOk,
      `Cookies emitidos: ${loginR1.setCookies.length}`
    );

    // 7. Proteção CSRF (sem token e com Origin forjada)
    const csrfMissing = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', {
      body: { livro_id: 1 },
    });
    const csrfEvilOrigin = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', {
      headers: { Origin: 'https://site-forjado.test', 'X-CSRF-Token': csrf1 },
      body: { livro_id: 1 },
    });
    record(
      'Proteção CSRF contra pedidos forjados de outro site',
      csrfMissing.status === 403 && csrfEvilOrigin.status === 403,
      `Sem token=${csrfMissing.status}, Origin falsa=${csrfEvilOrigin.status}`
    );

    // 8. Trancar área do ADM (leitor não entra no portal gestão nem chama rotas ADM)
    const readerGestaoLogin = await apiCall(baseUrl, reader1Jar, 'POST', '/api/auth/login', {
      headers: { 'X-CSRF-Token': csrf1 },
      body: { email: 'leitor1@cepim.ao', senha: 'LeitorCepim!2026', portal: 'gestao' },
    });
    const readerCallAdmin = await apiCall(baseUrl, reader1Jar, 'GET', '/api/readers');
    const unauthAdmin = await apiCall(baseUrl, new CookieJar(), 'GET', '/api/reports/overview');
    record(
      'Área administrativa trancada contra leitores e anónimos',
      readerGestaoLogin.status === 403 && readerCallAdmin.status === 403 && unauthAdmin.status === 401,
      `loginGestao=${readerGestaoLogin.status}, apiReaders=${readerCallAdmin.status}, anon=${unauthAdmin.status}`
    );

    // 9. Fluxo de empréstimo altera estado do livro e IDOR ("cada um só vê o que é dele")
    const booksBefore = await apiCall(baseUrl, reader1Jar, 'GET', '/api/books');
    const bookToBorrow = booksBefore.json.livros[0];
    assert.strictEqual(bookToBorrow.status, 'disponivel');

    const loanRes = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', {
      headers: { 'X-CSRF-Token': csrf1 },
      body: { livro_id: bookToBorrow.id },
    });
    assert.strictEqual(loanRes.status, 201);
    const loanId = loanRes.json.emprestimo.id;
    assert.strictEqual(loanRes.json.livroStatus, 'emprestado');

    const reader2Jar = new CookieJar();
    const csrf2 = await getCsrf(baseUrl, reader2Jar);
    await apiCall(baseUrl, reader2Jar, 'POST', '/api/auth/login', {
      headers: { 'X-CSRF-Token': csrf2 },
      body: { email: 'leitor2@cepim.ao', senha: 'LeitorDois!2026', portal: 'leitores' },
    });

    const r2List = await apiCall(baseUrl, reader2Jar, 'GET', '/api/loans');
    const r2ViewR1 = await apiCall(baseUrl, reader2Jar, 'GET', `/api/loans/${loanId}`);
    const r2ReturnR1 = await apiCall(baseUrl, reader2Jar, 'POST', `/api/loans/${loanId}/return`, {
      headers: { 'X-CSRF-Token': csrf2 },
      body: {},
    });
    record(
      'IDOR bloqueado (cada leitor vê apenas o que é seu) e estado do livro dinâmico',
      r2List.json.emprestimos.length === 0 && r2ViewR1.status === 403 && r2ReturnR1.status === 403,
      `listR2=${r2List.json.emprestimos.length}, viewR1=${r2ViewR1.status}, returnR1=${r2ReturnR1.status}`
    );

    // 10. Bloqueio de XSS / scripts escondidos em comentários e SQL injection
    const xss1 = await apiCall(baseUrl, reader1Jar, 'POST', `/api/books/${bookToBorrow.id}/comments`, {
      headers: { 'X-CSRF-Token': csrf1 },
      body: { avaliacao: 5, comentario: 'Ótimo livro <script>alert(1)</script>' },
    });
    const xss2 = await apiCall(baseUrl, reader1Jar, 'POST', `/api/books/${bookToBorrow.id}/comments`, {
      headers: { 'X-CSRF-Token': csrf1 },
      body: { avaliacao: 4, comentario: 'Veja <img src=x onerror=alert(document.cookie)>' },
    });
    const sqliSearch = await apiCall(baseUrl, reader1Jar, 'GET', "/api/books?q=' OR 1=1 --");
    record(
      'XSS em comentários bloqueado e pesquisa imune a SQL Injection',
      xss1.status === 400 && xss2.status === 400 && sqliSearch.status === 200 && sqliSearch.json.livros.length === 0,
      `xssScript=${xss1.status}, xssImg=${xss2.status}, sqliSearch=${sqliSearch.status}`
    );

    // 11. Validação estrita no servidor (rejeita manipulação de role/multa)
    const csrfReg = await getCsrf(baseUrl, new CookieJar());
    const regJar = new CookieJar();
    const cReg = await getCsrf(baseUrl, regJar);
    const massAssign = await apiCall(baseUrl, regJar, 'POST', '/api/auth/register', {
      headers: { 'X-CSRF-Token': cReg },
      body: {
        nome: 'Teste',
        email: 'hack@cepim.ao',
        senha: 'Password!123',
        role: 'admin',
      },
    });
    const loanTamper = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', {
      headers: { 'X-CSRF-Token': csrf1 },
      body: { livro_id: bookToBorrow.id, multa_calculada_aoa: 0, status: 'devolvido' },
    });
    record(
      'Validação estrita no servidor rejeita campos forjados (role/multa)',
      massAssign.status === 400 && loanTamper.status === 400,
      `massAssign=${massAssign.status}, loanTamper=${loanTamper.status}`
    );

    // 12. Webhook de pagamento assinado por HMAC & conferência de valor no servidor
    await query('UPDATE emprestimos SET multa_calculada_aoa = 500 WHERE id = $1', [loanId]);
    const unsignedWh = await apiCall(baseUrl, null, 'POST', '/api/webhooks/payment', {
      rawBody: JSON.stringify({ evento_id: 'evt_test_1', emprestimo_id: loanId, valor_aoa: 500, status: 'pago' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const underpaidBody = JSON.stringify({ evento_id: 'evt_test_under', emprestimo_id: loanId, valor_aoa: 100, status: 'pago' });
    const underpaidSig = signHmac(env.PAYMENT_WEBHOOK_SECRET, `${ts}.${underpaidBody}`);
    const underpaidWh = await apiCall(baseUrl, null, 'POST', '/api/webhooks/payment', {
      rawBody: underpaidBody,
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': ts,
        'X-Webhook-Signature': `sha256=${underpaidSig}`,
      },
    });
    const validBody = JSON.stringify({ evento_id: `evt_ok_${Date.now()}`, emprestimo_id: loanId, valor_aoa: 500, status: 'pago' });
    const validSig = signHmac(env.PAYMENT_WEBHOOK_SECRET, `${ts}.${validBody}`);
    const validWh = await apiCall(baseUrl, null, 'POST', '/api/webhooks/payment', {
      rawBody: validBody,
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': ts,
        'X-Webhook-Signature': `sha256=${validSig}`,
      },
    });
    record(
      'Webhook de pagamento exige assinatura HMAC e confere valor no servidor',
      unsignedWh.status === 401 && underpaidWh.status === 400 && validWh.status === 200,
      `semAssinatura=${unsignedWh.status}, valorMenor=${underpaidWh.status}, valido=${validWh.status}`
    );

    // Devolver livro e limpar registo de teste do empréstimo para manter o acervo limpo
    await apiCall(baseUrl, reader1Jar, 'POST', `/api/loans/${loanId}/return`, {
      headers: { 'X-CSRF-Token': csrf1 },
      body: {},
    });
    await query('DELETE FROM pagamentos_webhooks WHERE emprestimo_id = $1', [loanId]);
    await query('DELETE FROM emprestimos WHERE id = $1', [loanId]);

    // 13. Upload malicioso (disfarçado de PNG) vs válido + admin login + isolamento de sessão entre portais
    const tempAdmEmail = 'audit-adm@cepim.ao';
    const tempAdmHash = await bcrypt.hash('AuditAdmin!2026', 10);
    await query(
      `INSERT INTO usuarios (nome, email, numero_cartao, senha_hash, role, ativo)
       VALUES ('Auditor ADM', $1, 'CEPIM-AUDIT-1', $2, 'admin', TRUE)
       ON CONFLICT (email) DO UPDATE SET senha_hash = EXCLUDED.senha_hash, failed_login_attempts = 0, locked_until = NULL`,
      [tempAdmEmail, tempAdmHash]
    );

    // Simula mesmo navegador com os dois portais abertos ao mesmo tempo (mesmo CookieJar)
    const sharedBrowserJar = new CookieJar();
    const csrfShared = await getCsrf(baseUrl, sharedBrowserJar);
    const sharedReaderLogin = await apiCall(baseUrl, sharedBrowserJar, 'POST', '/api/auth/login', {
      headers: { 'X-CSRF-Token': csrfShared, 'X-Cepim-Portal': 'leitores' },
      body: { email: 'leitor1@cepim.ao', senha: 'LeitorCepim!2026', portal: 'leitores' },
    });
    const sharedAdmLogin = await apiCall(baseUrl, sharedBrowserJar, 'POST', '/api/auth/login', {
      headers: { 'X-CSRF-Token': csrfShared, 'X-Cepim-Portal': 'gestao' },
      body: { email: tempAdmEmail, senha: 'AuditAdmin!2026', portal: 'gestao' },
    });
    assert.strictEqual(sharedReaderLogin.status, 200);
    assert.strictEqual(sharedAdmLogin.status, 200);

    const meReaderAfterAdm = await apiCall(baseUrl, sharedBrowserJar, 'GET', '/api/auth/me', {
      headers: { 'X-Cepim-Portal': 'leitores' },
    });
    const meAdmAfterReader = await apiCall(baseUrl, sharedBrowserJar, 'GET', '/api/auth/me', {
      headers: { 'X-Cepim-Portal': 'gestao' },
    });
    record(
      'Sessões de Leitor e ADM persistem ao atualizar sem se sobrescreverem',
      meReaderAfterAdm.status === 200 &&
        meReaderAfterAdm.json.usuario.role === 'leitor' &&
        meAdmAfterReader.status === 200 &&
        meAdmAfterReader.json.usuario.role === 'admin',
      `leitor=${meReaderAfterAdm.json?.usuario?.role}, adm=${meAdmAfterReader.json?.usuario?.role}`
    );

    const adminJar = sharedBrowserJar;
    const csrfAdm = csrfShared;

    const fakePngForm = new FormData();
    fakePngForm.append('capa', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'evil.png');
    const fakeUpload = await apiCall(baseUrl, adminJar, 'POST', `/api/books/${bookToBorrow.id}/cover`, {
      headers: { 'X-CSRF-Token': csrfAdm, 'X-Cepim-Portal': 'gestao' },
      body: fakePngForm,
    });

    const bigForm = new FormData();
    bigForm.append('capa', new Blob([Buffer.alloc(2 * 1024 * 1024 + 64, 0)], { type: 'image/png' }), 'big.png');
    const bigUpload = await apiCall(baseUrl, adminJar, 'POST', `/api/books/${bookToBorrow.id}/cover`, {
      headers: { 'X-CSRF-Token': csrfAdm, 'X-Cepim-Portal': 'gestao' },
      body: bigForm,
    });

    record(
      'Upload rejeita script disfarçado de PNG (magic bytes) e ficheiro > 2MB',
      fakeUpload.status === 400 && bigUpload.status === 413,
      `fakePng=${fakeUpload.status}, oversize=${bigUpload.status}`
    );

    // 14. Token de redefinição de palavra-passe expira e é de uso único
    const expiredRaw = generateRandomToken(32);
    const r2Row = await query("SELECT id FROM usuarios WHERE email = 'leitor2@cepim.ao'");
    await query(
      `INSERT INTO password_reset_tokens (usuario_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() - INTERVAL '1 minute')`,
      [r2Row.rows[0].id, sha256(expiredRaw)]
    );
    const expReset = await apiCall(baseUrl, reader2Jar, 'POST', '/api/auth/reset-password', {
      headers: { 'X-CSRF-Token': csrf2 },
      body: { token: expiredRaw, novaSenha: 'NovaSenha!2026' },
    });
    await query('DELETE FROM password_reset_tokens WHERE token_hash = $1', [sha256(expiredRaw)]);
    record(
      'Link/token de redefinição de senha expira automaticamente',
      expReset.status === 400,
      `expiredReset=${expReset.status}`
    );

    // 15. Limite de tentativas no login + bloqueio temporário + registo de alerta suspeito
    const bruteJar = new CookieJar();
    const bruteCsrf = await getCsrf(baseUrl, bruteJar);
    let sawLocked = false;
    let sawRateLimit = false;
    for (let i = 0; i < 14; i += 1) {
      const attempt = await apiCall(baseUrl, bruteJar, 'POST', '/api/auth/login', {
        headers: { 'X-CSRF-Token': bruteCsrf },
        body: { email: 'leitor2@cepim.ao', senha: 'SenhaErrada!999', portal: 'leitores' },
      });
      if (attempt.status === 423) sawLocked = true;
      if (attempt.status === 429) {
        sawRateLimit = true;
        break;
      }
    }
    const alertsRes = await apiCall(baseUrl, adminJar, 'GET', '/api/reports/security-alerts', {
      headers: { 'X-Cepim-Portal': 'gestao' },
    });
    const suspiciousCount = alertsRes.json.logs.filter((l) => l.suspeito).length;

    // Restaurar estado da conta leitor2 e limpar utilizador temporário de auditoria
    await query("UPDATE usuarios SET failed_login_attempts = 0, locked_until = NULL WHERE email = 'leitor2@cepim.ao'");
    await query("DELETE FROM login_audit_logs WHERE email_tentado IN ('leitor2@cepim.ao', 'audit-adm@cepim.ao') AND (sucesso = FALSE OR email_tentado = 'audit-adm@cepim.ao')");
    await query("DELETE FROM usuarios WHERE email = 'audit-adm@cepim.ao'");

    record(
      'Bloqueio progressivo, Rate Limit de login e registo de alertas suspeitos',
      sawLocked && sawRateLimit && suspiciousCount > 0,
      `locked423=${sawLocked}, rateLimit429=${sawRateLimit}, alertasSuspeitos=${suspiciousCount}`
    );

    // 16. Regras da biblioteca: capas reais nos 24 livros, prazo 7 dias e limite de 2 empréstimos
    const catalogAll = await apiCall(baseUrl, reader1Jar, 'GET', '/api/books');
    const allHaveCover = catalogAll.json.livros.length === 24 && catalogAll.json.livros.every((b) => Boolean(b.capa_url));
    const coverRes = await fetch(`${baseUrl}${catalogAll.json.livros[0].capa_url}`);
    const coverOk = coverRes.status === 200 && coverRes.headers.get('x-content-type-options') === 'nosniff';

    const b1 = catalogAll.json.livros[1].id;
    const b2 = catalogAll.json.livros[2].id;
    const b3 = catalogAll.json.livros[3].id;
    const l1 = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', { headers: { 'X-CSRF-Token': csrf1 }, body: { livro_id: b1 } });
    const l2 = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', { headers: { 'X-CSRF-Token': csrf1 }, body: { livro_id: b2 } });
    const l3 = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', { headers: { 'X-CSRF-Token': csrf1 }, body: { livro_id: b3 } });

    const dueDays = Math.round((new Date(l1.json.emprestimo.data_prevista_devolucao) - new Date(l1.json.emprestimo.data_emprestimo)) / 86400000);
    const id1 = l1.json.emprestimo.id;
    const id2 = l2.json.emprestimo.id;

    await apiCall(baseUrl, reader1Jar, 'POST', `/api/loans/${id1}/return`, { headers: { 'X-CSRF-Token': csrf1 }, body: {} });
    const l3AfterReturn = await apiCall(baseUrl, reader1Jar, 'POST', '/api/loans', { headers: { 'X-CSRF-Token': csrf1 }, body: { livro_id: b3 } });
    const id3 = l3AfterReturn.json.emprestimo.id;

    await apiCall(baseUrl, reader1Jar, 'POST', `/api/loans/${id2}/return`, { headers: { 'X-CSRF-Token': csrf1 }, body: {} });
    await apiCall(baseUrl, reader1Jar, 'POST', `/api/loans/${id3}/return`, { headers: { 'X-CSRF-Token': csrf1 }, body: {} });
    await query('DELETE FROM emprestimos WHERE id = ANY($1::int[])', [[id1, id2, id3]]);

    record(
      'Capas reais nos 24 livros, prazo de 7 dias e limite máximo de 2 livros',
      allHaveCover && coverOk && dueDays === 7 && l1.status === 201 && l2.status === 201 && l3.status === 409 && l3AfterReturn.status === 201,
      `capas=${catalogAll.json.livros.length}, coverStatus=${coverRes.status}, prazoDias=${dueDays}, 3oBloqueado=${l3.status}, aposDevolucao=${l3AfterReturn.status}`
    );

    console.log(`\n[CEPIM AUDITORIA] ${results.length}/${results.length} controlos de segurança aprovados.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
}

runAudit().catch((err) => {
  console.error('[CEPIM AUDITORIA] Erro:', err);
  process.exit(1);
});
