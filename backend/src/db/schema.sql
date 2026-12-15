CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  telefone VARCHAR(30),
  numero_cartao VARCHAR(30) UNIQUE,
  senha_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'leitor' CHECK (role IN ('admin', 'bibliotecario', 'leitor')),
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  last_login_ip VARCHAR(64),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categorias (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(80) NOT NULL UNIQUE,
  descricao TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS autores (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(120) NOT NULL UNIQUE,
  nacionalidade VARCHAR(80),
  biografia TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS livros (
  id SERIAL PRIMARY KEY,
  titulo VARCHAR(200) NOT NULL,
  isbn VARCHAR(32) NOT NULL UNIQUE,
  autor_id INTEGER NOT NULL REFERENCES autores(id) ON DELETE RESTRICT,
  categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE RESTRICT,
  ano_publicacao INTEGER CHECK (ano_publicacao >= 1000 AND ano_publicacao <= 2100),
  editora VARCHAR(120),
  sinopse TEXT,
  localizacao VARCHAR(60),
  capa_url TEXT,
  exemplares_totais INTEGER NOT NULL DEFAULT 1 CHECK (exemplares_totais >= 1),
  exemplares_disponiveis INTEGER NOT NULL DEFAULT 1 CHECK (exemplares_disponiveis >= 0 AND exemplares_disponiveis <= exemplares_totais),
  status VARCHAR(20) NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel', 'emprestado', 'indisponivel')),
  taxa_emprestimo_aoa INTEGER NOT NULL DEFAULT 0 CHECK (taxa_emprestimo_aoa >= 0),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emprestimos (
  id SERIAL PRIMARY KEY,
  livro_id INTEGER NOT NULL REFERENCES livros(id) ON DELETE RESTRICT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  data_emprestimo TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_prevista_devolucao TIMESTAMPTZ NOT NULL,
  data_devolucao TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'devolvido', 'atrasado')),
  multa_calculada_aoa INTEGER NOT NULL DEFAULT 0 CHECK (multa_calculada_aoa >= 0),
  multa_paga BOOLEAN NOT NULL DEFAULT FALSE,
  observacoes TEXT,
  criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS reservas (
  id SERIAL PRIMARY KEY,
  livro_id INTEGER NOT NULL REFERENCES livros(id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'atendida', 'cancelada', 'expirada')),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expira_em TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS comentarios_livros (
  id SERIAL PRIMARY KEY,
  livro_id INTEGER NOT NULL REFERENCES livros(id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  avaliacao INTEGER NOT NULL CHECK (avaliacao BETWEEN 1 AND 5),
  comentario TEXT NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip VARCHAR(64),
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS login_audit_logs (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  email_tentado VARCHAR(160) NOT NULL,
  portal VARCHAR(30) NOT NULL,
  ip VARCHAR(64) NOT NULL,
  user_agent TEXT NOT NULL,
  sucesso BOOLEAN NOT NULL,
  suspeito BOOLEAN NOT NULL DEFAULT FALSE,
  motivo VARCHAR(200) NOT NULL,
  lido_pelo_usuario BOOLEAN NOT NULL DEFAULT FALSE,
  lido_pelo_admin BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pagamentos_webhooks (
  id SERIAL PRIMARY KEY,
  evento_id VARCHAR(120) NOT NULL UNIQUE,
  emprestimo_id INTEGER NOT NULL REFERENCES emprestimos(id) ON DELETE RESTRICT,
  valor_aoa INTEGER NOT NULL CHECK (valor_aoa > 0),
  status VARCHAR(30) NOT NULL,
  recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_livros_status ON livros(status);
CREATE INDEX IF NOT EXISTS idx_livros_categoria ON livros(categoria_id);
CREATE INDEX IF NOT EXISTS idx_livros_autor ON livros(autor_id);
CREATE INDEX IF NOT EXISTS idx_emprestimos_usuario ON emprestimos(usuario_id);
CREATE INDEX IF NOT EXISTS idx_emprestimos_status ON emprestimos(status);
CREATE INDEX IF NOT EXISTS idx_reservas_usuario ON reservas(usuario_id);
CREATE INDEX IF NOT EXISTS idx_login_audit_usuario ON login_audit_logs(usuario_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_login_audit_suspeito ON login_audit_logs(suspeito, criado_em DESC);
