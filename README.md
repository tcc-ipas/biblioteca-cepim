# Biblioteca CEPIM — Plataforma Completa

Arquitetura modular totalmente separada por pastas, mantendo os dois sites em **HTML puro, CSS puro e JavaScript puro** ligados a um **Backend seguro em Node.js + PostgreSQL**:

- `backend/` — API REST em Node.js (Express + PostgreSQL), autenticação JWT em cookies `HttpOnly`, palavras-passe com `bcryptjs`, proteção CSRF, Helmet/CSP, CORS restrito, rate limiting, upload validado por magic bytes, auditoria de logins suspeitos e webhooks assinados por HMAC.
- `sistema-gestao/` — Interface administrativa e bibliotecária (preservada com o visual original CEPIM), acessível apenas após autenticação de `admin` ou `bibliotecario`.
- `portal-leitores/` — Site separado para os leitores consultarem os 24+ livros disponíveis, efetuarem empréstimos, reservas, devoluções e comentários.
- `scripts/serve-sites.js` — Servidor estático seguro para executar `sistema-gestao/` (porta `3001`) e `portal-leitores/` (porta `3002`) com cabeçalhos de segurança.

## Como executar localmente

1. **Inicializar e popular a base PostgreSQL** (executa esquema + 24 livros disponíveis):
   ```powershell
   cd backend
   npm run db:seed
   ```
2. **Iniciar o Backend seguro** (`http://127.0.0.1:4000`):
   ```powershell
   cd backend
   npm start
   ```
3. **Iniciar os dois sites separados** (`http://127.0.0.1:3001` e `http://127.0.0.1:3002`):
   ```powershell
   node scripts/serve-sites.js
   ```
4. **Executar a auditoria e testes de segurança**:
   ```powershell
   cd backend
   npm run test:security
   ```
