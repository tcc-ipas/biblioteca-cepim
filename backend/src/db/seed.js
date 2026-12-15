const bcrypt = require('bcryptjs');
const { pool, withTransaction } = require('../config/db');
const { initDb } = require('./init');

const CATEGORIES = [
  ['Literatura Angolana', 'Obras essenciais de autores angolanos contemporâneos e clássicos.'],
  ['Literatura Lusófona', 'Romances, contos e poesia de língua portuguesa.'],
  ['Ficção e Clássicos', 'Grandes clássicos universais e ficção literária.'],
  ['Tecnologia e Programação', 'Engenharia de software, redes, segurança e algoritmos.'],
  ['Ciências e História', 'História humana, divulgação científica e sociedade.'],
  ['Filosofia e Pensamento', 'Ética, lógica, ensaios e pensamento crítico.'],
  ['Educação e Gestão', 'Pedagogia, administração e liderança.'],
  ['Cultura e Sociedade', 'Estudos culturais, cidadania e ensaios contemporâneos.'],
];

const AUTHORS = [
  ['Pepetela', 'Angolana', 'Escritor angolano laureado com o Prémio Camões.'],
  ['José Eduardo Agualusa', 'Angolana', 'Romancista e jornalista angolano de projeção internacional.'],
  ['Ondjaki', 'Angolana', 'Poeta e prosador angolano nascido em Luanda.'],
  ['Agostinho Neto', 'Angolana', 'Poeta, médico e primeiro Presidente de Angola.'],
  ['Uanhenga Xitu', 'Angolana', 'Escritor angolano pioneiro da literatura nacional.'],
  ['Mia Couto', 'Moçambicana', 'Escritor moçambicano vencedor do Prémio Camões.'],
  ['Fernando Pessoa', 'Portuguesa', 'Poeta e escritor modernista português.'],
  ['Machado de Assis', 'Brasileira', 'Fundador da Academia Brasileira de Letras.'],
  ['Chimamanda Ngozi Adichie', 'Nigeriana', 'Romancista e ensaísta africana contemporânea.'],
  ['Robert C. Martin', 'Norte-americana', 'Engenheiro de software e autor de referência em código limpo.'],
  ['Yuval Noah Harari', 'Israelita', 'Historiador e autor de obras sobre a história da humanidade.'],
  ['George Orwell', 'Britânica', 'Escritor e ensaísta britânico, autor de clássicos distópicos.'],
  ['Antoine de Saint-Exupéry', 'Francesa', 'Escritor e aviador francês, autor de O Principezinho.'],
  ['Conceição Evaristo', 'Brasileira', 'Escritora e investigadora da literatura afro-brasileira.'],
  ['Paulo Freire', 'Brasileira', 'Educador e filósofo de referência mundial em pedagogia.'],
  ['Stuart Russell', 'Britânica', 'Cientista da computação e investigador em inteligência artificial.'],
];

const BOOKS = [
  ['Mayombe', '9789722001001', 'Pepetela', 'Literatura Angolana', 1980, 'Publicações Dom Quixote', 'Romance emblemático sobre a luta de libertação em Cabinda e os dilemas humanos dos combatentes.', 'Estante A-01', '/uploads/covers/mayombe.jpg'],
  ['A Geração da Utopia', '9789722001002', 'Pepetela', 'Literatura Angolana', 1992, 'Publicações Dom Quixote', 'Crónica geracional que acompanha jovens estudantes angolanos desde os anos sessenta até ao pós-independência.', 'Estante A-02', '/uploads/covers/geracao-utopia.jpg'],
  ['Yaka', '9789722001003', 'Pepetela', 'Literatura Angolana', 1984, 'Publicações Dom Quixote', 'Saga histórica passada em Benguela ao longo de quase um século de transformações sociais.', 'Estante A-03', '/uploads/covers/yaka.jpg'],
  ['O Vendedor de Passados', '9789722001004', 'José Eduardo Agualusa', 'Literatura Angolana', 2004, 'Publicações Dom Quixote', 'Félix Ventura cria novas genealogias e memórias para clientes em Luanda, narrado por uma osga.', 'Estante A-04', '/uploads/covers/vendedor-passados.jpg'],
  ['Teoria Geral do Esquecimento', '9789722001005', 'José Eduardo Agualusa', 'Literatura Angolana', 2012, 'Publicações Dom Quixote', 'Uma mulher isola-se num apartamento em Luanda durante décadas enquanto a cidade muda lá fora.', 'Estante A-05', '/uploads/covers/teoria-esquecimento.jpg'],
  ['Os Transparentes', '9789722001006', 'Ondjaki', 'Literatura Angolana', 2012, 'Editorial Caminho', 'Retrato poético e crítico da vida quotidiana num prédio de Luanda.', 'Estante A-06', '/uploads/covers/os-transparentes.jpg'],
  ['Bom Dia Camaradas', '9789722001007', 'Ondjaki', 'Literatura Angolana', 2001, 'Editorial Caminho', 'Olhar sensível e bem-humorado da infância em Luanda nos anos oitenta.', 'Estante A-07', '/uploads/covers/bom-dia-camaradas.jpg'],
  ['Sagrada Esperança', '9789722001008', 'Agostinho Neto', 'Literatura Angolana', 1974, 'União dos Escritores Angolanos', 'Coletânea fundamental de poemas marcados pela dignidade, liberdade e esperança.', 'Estante A-08', '/uploads/covers/sagrada-esperanca.jpg'],
  ['Mestre Tamoda', '9789722001009', 'Uanhenga Xitu', 'Literatura Angolana', 1974, 'União dos Escritores Angolanos', 'Narrativa satírica e vibrante que celebra a oralidade e o humor popular angolano.', 'Estante A-09', '/uploads/covers/mestre-tamoda.jpg'],
  ['Terra Sonâmbula', '9789722001010', 'Mia Couto', 'Literatura Lusófona', 1992, 'Editorial Caminho', 'Dois viajantes descobrem cadernos num autocarro incendiado que transformam a realidade pela palavra.', 'Estante B-01', '/uploads/covers/terra-sonambula.jpg'],
  ['O Último Voo do Flamingo', '9789722001011', 'Mia Couto', 'Literatura Lusófona', 2000, 'Editorial Caminho', 'Investigação insólita em Moçambique que cruza tradição, memória e ironia.', 'Estante B-02', '/uploads/covers/ultimo-voo-flamingo.jpg'],
  ['Livro do Desassossego', '9789722001012', 'Fernando Pessoa', 'Literatura Lusófona', 1982, 'Assírio & Alvim', 'Obra fragmentária de Bernardo Soares sobre a existência, a cidade de Lisboa e a escrita.', 'Estante B-03', '/uploads/covers/livro-desassossego.jpg'],
  ['Dom Casmurro', '9789722001013', 'Machado de Assis', 'Literatura Lusófona', 1899, 'Editora Garnier', 'Clássico da literatura em língua portuguesa sobre memória, ciúme e ambiguidade narrativa.', 'Estante B-04', '/uploads/covers/dom-casmurro.jpg'],
  ['Ponciá Vicêncio', '9789722001014', 'Conceição Evaristo', 'Literatura Lusófona', 2003, 'Pallas Editora', 'História profunda sobre identidade, herança familiar e resistência.', 'Estante B-05', '/uploads/covers/poncia-vicencio.jpg'],
  ['Americanah', '9789722001015', 'Chimamanda Ngozi Adichie', 'Ficção e Clássicos', 2013, 'Publicações Dom Quixote', 'Romance contemporâneo sobre migração, identidade, amor e pertença.', 'Estante C-01', '/uploads/covers/americanah.jpg'],
  ['Hibisco Roxo', '9789722001016', 'Chimamanda Ngozi Adichie', 'Ficção e Clássicos', 2003, 'Publicações Dom Quixote', 'História de amadurecimento de Kambili num ambiente familiar rígido na Nigéria.', 'Estante C-02', '/uploads/covers/hibisco-roxo.jpg'],
  ['1984', '9789722001017', 'George Orwell', 'Ficção e Clássicos', 1949, 'Secker & Warburg', 'Clássico essencial sobre vigilância, manipulação da linguagem e liberdade individual.', 'Estante C-03', '/uploads/covers/1984.jpg'],
  ['O Principezinho', '9789722001018', 'Antoine de Saint-Exupéry', 'Ficção e Clássicos', 1943, 'Editorial Presença', 'Fábula poética intemporal sobre amizade, responsabilidade e o essencial invisível aos olhos.', 'Estante C-04', '/uploads/covers/o-principezinho.jpg'],
  ['Código Limpo', '9789722001019', 'Robert C. Martin', 'Tecnologia e Programação', 2008, 'Alta Books', 'Guia prático de boas práticas, legibilidade, funções coesas e arquitetura sustentável de software.', 'Estante D-01', '/uploads/covers/codigo-limpo.jpg'],
  ['Arquitetura Limpa', '9789722001020', 'Robert C. Martin', 'Tecnologia e Programação', 2017, 'Alta Books', 'Princípios de separação de responsabilidades e design modular para sistemas duradouros.', 'Estante D-02', '/uploads/covers/arquitetura-limpa.jpg'],
  ['Inteligência Artificial: Uma Abordagem Moderna', '9789722001021', 'Stuart Russell', 'Tecnologia e Programação', 2020, 'Pearson', 'Referência académica completa sobre agentes inteligentes, aprendizagem automática e ética.', 'Estante D-03', '/uploads/covers/ia-abordagem-moderna.jpg'],
  ['Sapiens: História Breve da Humanidade', '9789722001022', 'Yuval Noah Harari', 'Ciências e História', 2011, 'Elsinore', 'Síntese envolvente da evolução humana desde a revolução cognitiva até à era tecnológica.', 'Estante E-01', '/uploads/covers/sapiens.jpg'],
  ['Pedagogia do Oprimido', '9789722001023', 'Paulo Freire', 'Educação e Gestão', 1968, 'Paz e Terra', 'Obra marcante sobre educação libertadora, diálogo crítico e cidadania.', 'Estante F-01', '/uploads/covers/pedagogia-oprimido.jpg'],
  ['Pedagogia da Autonomia', '9789722001024', 'Paulo Freire', 'Filosofia e Pensamento', 1996, 'Paz e Terra', 'Reflexões sobre os saberes indispensáveis à prática educativa ética e transformadora.', 'Estante F-02', '/uploads/covers/pedagogia-autonomia.jpg'],
];

async function seed() {
  await initDb();

  await withTransaction(async (client) => {
    for (const [nome, descricao] of CATEGORIES) {
      await client.query(
        `INSERT INTO categorias (nome, descricao)
         VALUES ($1, $2)
         ON CONFLICT (nome) DO NOTHING`,
        [nome, descricao]
      );
    }

    for (const [nome, nacionalidade, biografia] of AUTHORS) {
      await client.query(
        `INSERT INTO autores (nome, nacionalidade, biografia)
         VALUES ($1, $2, $3)
         ON CONFLICT (nome) DO NOTHING`,
        [nome, nacionalidade, biografia]
      );
    }

    const catRows = await client.query('SELECT id, nome FROM categorias');
    const authRows = await client.query('SELECT id, nome FROM autores');
    const catMap = new Map(catRows.rows.map((r) => [r.nome, r.id]));
    const authMap = new Map(authRows.rows.map((r) => [r.nome, r.id]));

    for (const [titulo, isbn, autorNome, catNome, ano, editora, sinopse, localizacao, capaUrl] of BOOKS) {
      await client.query(
        `INSERT INTO livros (
          titulo, isbn, autor_id, categoria_id, ano_publicacao,
          editora, sinopse, localizacao, capa_url, exemplares_totais, exemplares_disponiveis, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, 1, 'disponivel')
        ON CONFLICT (isbn) DO UPDATE SET capa_url = EXCLUDED.capa_url`,
        [
          titulo,
          isbn,
          authMap.get(autorNome),
          catMap.get(catNome),
          ano,
          editora,
          sinopse,
          localizacao,
          capaUrl,
        ]
      );
    }

    const adminHash = await bcrypt.hash('CepimAdmin!2026', 12);
    const libHash = await bcrypt.hash('CepimBiblio!2026', 12);
    const reader1Hash = await bcrypt.hash('LeitorCepim!2026', 12);
    const reader2Hash = await bcrypt.hash('LeitorDois!2026', 12);

    const users = [
      ['Administrador CEPIM', 'admin@cepim.ao', '+244923000001', 'CEPIM-ADM-001', adminHash, 'admin'],
      ['Helena Mavinga', 'bibliotecaria@cepim.ao', '+244923000002', 'CEPIM-BIB-001', libHash, 'bibliotecario'],
      ['Mateus Kiala', 'leitor1@cepim.ao', '+244923000101', 'CEPIM-LT-001', reader1Hash, 'leitor'],
      ['Beatriz Chissano', 'leitor2@cepim.ao', '+244923000102', 'CEPIM-LT-002', reader2Hash, 'leitor'],
    ];

    for (const [nome, email, telefone, cartao, senhaHash, role] of users) {
      await client.query(
        `INSERT INTO usuarios (nome, email, telefone, numero_cartao, senha_hash, role, ativo)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (email) DO NOTHING`,
        [nome, email, telefone, cartao, senhaHash, role]
      );
    }
  });

  console.log('[CEPIM DB] Seed concluído: 24 livros disponíveis, categorias, autores e utilizadores de teste.');
}

if (require.main === module) {
  seed()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[CEPIM DB] Falha no seed:', err);
      process.exit(1);
    });
}

module.exports = { seed };
