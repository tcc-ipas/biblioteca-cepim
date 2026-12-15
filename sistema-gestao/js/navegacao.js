(function () {
  const nomesAbas = {
    'visao-geral': ['Visão geral', 'Painel da biblioteca', 'Um novo dia para partilhar conhecimento.'],
    catalogo: ['Catálogo', 'Área dos leitores', 'Consulte o acervo da Biblioteca CEPIM.'],
    conta: ['Minha conta', 'Biblioteca CEPIM', 'Perfil, palavra-passe e histórico de segurança.'],
    livros: ['Livros', 'Gestão do acervo', 'Adicione, edite ou carregue capas para o acervo.'],
    categorias: ['Categorias', 'Organização do acervo', 'Gerir categorias literárias e académicas.'],
    autores: ['Autores', 'Organização do acervo', 'Gerir autores registados na biblioteca.'],
    leitores: ['Leitores', 'Circulação', 'Gerir contas e estados dos leitores registados.'],
    emprestimos: ['Empréstimos', 'Circulação', 'Registar e acompanhar empréstimos ativos.'],
    devolucoes: ['Devoluções', 'Circulação', 'Confirmar devoluções e restaurar disponibilidade.'],
    reservas: ['Reservas', 'Circulação', 'Acompanhar reservas feitas pelo portal dos leitores.'],
    atrasos: ['Atrasos', 'Circulação', 'Controlar prazos vencidos e multas calculadas no servidor.'],
    relatorios: ['Relatórios', 'Análise e Segurança', 'Estatísticas do acervo e alertas de acessos suspeitos.'],
  };

  const state = {
    user: null,
    alerts: [],
    loginHistory: [],
    abaAtual: 'visao-geral',
    books: [],
    categories: [],
    authors: [],
    readers: [],
    loans: [],
    reservations: [],
  };

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (key === 'className') node.className = val;
      else if (key === 'text') node.textContent = val;
      else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val !== undefined && val !== null) {
        node.setAttribute(key, String(val));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function toast(message, type = 'info') {
    const box = document.getElementById('toastContainer');
    const item = el('div', { className: `toast-item ${type}`, text: message });
    box.appendChild(item);
    setTimeout(() => item.remove(), 4200);
  }

  function formatDate(iso) {
    if (!iso) return '—';
    return new Intl.DateTimeFormat('pt-PT', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    return new Intl.DateTimeFormat('pt-PT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  }

  function badgeStatus(status) {
    const labels = {
      disponivel: ['Disponível', 'emblema-disponivel'],
      emprestado: ['Emprestado', 'emblema-emprestado'],
      indisponivel: ['Indisponível', 'emblema-devolvido'],
      ativo: ['Ativo', 'emblema-ativo'],
      atrasado: ['Atrasado', 'emblema-atrasado'],
      devolvido: ['Devolvido', 'emblema-devolvido'],
      ativa: ['Ativa', 'emblema-ativo'],
      atendida: ['Atendida', 'emblema-disponivel'],
      cancelada: ['Cancelada', 'emblema-devolvido'],
    };
    const [label, cls] = labels[status] || [status, 'emblema-devolvido'];
    return el('span', { className: `emblema ${cls}`, text: label });
  }

  function openModal(title, contentNode) {
    document.getElementById('modalTitulo').textContent = title;
    const body = document.getElementById('modalCorpo');
    clearNode(body);
    body.appendChild(contentNode);
    document.getElementById('modalCepim').classList.remove('oculto');
  }

  function closeModal() {
    document.getElementById('modalCepim').classList.add('oculto');
  }

  function createPageHeader(abaKey, actionButton = null) {
    const info = nomesAbas[abaKey];
    const left = el('div', {}, [
      el('div', { className: 'texto-destaque', text: info[1].toLocaleUpperCase('pt-PT') }),
      el('h1', {}, [info[0], el('span', { text: '.' })]),
      el('p', { text: info[2] }),
    ]);
    const header = el('div', { className: 'cabecalho-pagina' }, [left]);
    if (actionButton) header.appendChild(actionButton);
    return header;
  }

  function updateUserHeader() {
    const overlay = document.getElementById('overlayLoginGestao');
    if (!state.user) {
      overlay.classList.remove('oculto');
      return;
    }
    overlay.classList.add('oculto');
    const parts = state.user.nome.trim().split(/\s+/);
    const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'CE';
    document.getElementById('avatarPerfil').textContent = initials;
    document.getElementById('nomePerfilTopo').textContent = state.user.nome;
    document.getElementById('cargoPerfilTopo').textContent =
      state.user.role === 'admin' ? 'Administrador' : 'Bibliotecário(a)';

    const alertBar = document.getElementById('barraAlertaSeguranca');
    if (state.alerts.length > 0) {
      const latest = state.alerts[0];
      document.getElementById('textoAlertaSeguranca').textContent =
        `${latest.motivo} (IP: ${latest.ip}, ${formatDateTime(latest.criado_em)})`;
      alertBar.classList.remove('oculto');
    } else {
      alertBar.classList.add('oculto');
    }
  }

  async function loadOverview() {
    const data = await CepimApi.get('/reports/overview');
    const kpi = data.indicadores;
    document.getElementById('kpiTotalExemplares').textContent = String(kpi.totalExemplares);
    document.getElementById('kpiSubTitulos').textContent = `${kpi.totalTitulos} títulos catalogados`;
    document.getElementById('kpiEmprestados').textContent = String(kpi.livrosEmprestados);
    document.getElementById('kpiSubEmprestados').textContent = `${kpi.emprestimosAtivos} ativos no momento`;
    document.getElementById('kpiLeitores').textContent = String(kpi.leitoresRegistados);
    document.getElementById('kpiSubLeitores').textContent = 'Leitores com conta ativa';
    document.getElementById('kpiAtrasados').textContent = String(kpi.emprestimosAtrasados);
    document.getElementById('kpiSubAtrasados').textContent =
      kpi.emprestimosAtrasados > 0 ? 'Requer acompanhamento' : 'Sem atrasos pendentes';

    const circ = document.getElementById('graficoCircular');
    document.getElementById('valorDisponiveisCircular').textContent = String(kpi.exemplaresDisponiveis);
    document.getElementById('legendaDisponiveis').textContent = `● Disponíveis (${kpi.exemplaresDisponiveis})`;
    document.getElementById('legendaEmprestados').textContent = `● Emprestados (${kpi.livrosEmprestados})`;
    const total = Math.max(1, kpi.totalExemplares);
    const pctDisp = Math.round((kpi.exemplaresDisponiveis / total) * 100);
    circ.style.background = `conic-gradient(#3267c8 0% ${pctDisp}%, #d94f8a ${pctDisp}% 100%)`;
    circ.style.border = 'none';
    circ.style.padding = '15px';
    const inner = circ.firstElementChild;
    if (inner) {
      inner.style.background = '#fff';
      inner.style.width = '100%';
      inner.style.height = '100%';
      inner.style.borderRadius = '50%';
      inner.style.display = 'grid';
      inner.style.placeItems = 'center';
    }

    const movBox = document.getElementById('graficoMovimento');
    movBox.className = 'grafico-barras';
    clearNode(movBox);
    const maxVal = Math.max(
      1,
      ...data.movimentoMensal.flatMap((m) => [m.emprestimos, m.devolucoes])
    );
    for (const m of data.movimentoMensal) {
      const hEmp = Math.max(6, Math.round((m.emprestimos / maxVal) * 115));
      const hDev = Math.max(6, Math.round((m.devolucoes / maxVal) * 115));
      const col = el('div', { className: 'barra-mes', title: `${m.label}: ${m.emprestimos} emp. / ${m.devolucoes} dev.` }, [
        el('div', { className: 'barra-par' }, [
          el('div', { className: 'barra-col emp', style: `height:${hEmp}px` }),
          el('div', { className: 'barra-col dev', style: `height:${hDev}px` }),
        ]),
        el('span', { text: m.label }),
      ]);
      movBox.appendChild(col);
    }
  }

  function renderCatalogo() {
    const select = document.getElementById('filtroCatalogoCategoria');
    const currentCat = select.value;
    clearNode(select);
    select.appendChild(el('option', { value: '', text: 'Todas as categorias' }));
    for (const c of state.categories) {
      select.appendChild(el('option', { value: String(c.id), text: c.nome }));
    }
    select.value = currentCat;

    const query = document.getElementById('filtroCatalogoTexto').value.trim().toLowerCase();
    const catFilter = select.value;
    const list = state.books.filter((b) => {
      const matchText =
        !query ||
        b.titulo.toLowerCase().includes(query) ||
        b.autor_nome.toLowerCase().includes(query) ||
        b.categoria_nome.toLowerCase().includes(query) ||
        b.isbn.toLowerCase().includes(query);
      const matchCat = !catFilter || String(b.categoria_id) === catFilter;
      return matchText && matchCat;
    });

    const container = document.getElementById('conteudoCatalogo');
    clearNode(container);
    if (list.length === 0) {
      container.appendChild(
        el('div', { className: 'painel-vazio' }, [
          el('span', { text: '▤' }),
          el('h2', { text: 'Nenhum livro encontrado' }),
          el('p', { text: 'Ajuste os termos de pesquisa ou adicione novos títulos ao acervo.' }),
        ])
      );
      return;
    }

    for (const book of list) {
      const coverBox = el('div', { className: book.capa_url ? 'cartao-livro-capa tem-imagem' : 'cartao-livro-capa' });
      if (book.capa_url) {
        coverBox.appendChild(
          el('img', {
            src: `${CepimApi.API_BASE.replace(/\/api$/, '')}${book.capa_url}`,
            alt: `Capa de ${book.titulo}`,
          })
        );
      } else {
        coverBox.textContent = book.titulo.slice(0, 18).toUpperCase();
      }

      const card = el('article', { className: 'cartao-livro' }, [
        el('div', { className: 'cartao-livro-topo' }, [
          coverBox,
          badgeStatus(book.status),
        ]),
        el('h3', { text: book.titulo }),
        el('p', { text: `${book.autor_nome} · ${book.categoria_nome}` }),
        el('p', { text: book.sinopse || 'Sem sinopse registada.' }),
        el('div', { className: 'cartao-livro-meta' }, [
          el('span', { text: `ISBN ${book.isbn}` }),
          el('span', { text: `${book.exemplares_disponiveis}/${book.exemplares_totais} disp.` }),
        ]),
      ]);
      container.appendChild(card);
    }
  }

  function openBookModal(existing = null) {
    const form = el('form');
    const titleInput = el('input', { type: 'text', required: true, value: existing?.titulo || '' });
    const isbnInput = el('input', { type: 'text', required: true, value: existing?.isbn || '' });
    const authorSelect = el('select', { required: true });
    for (const a of state.authors) {
      const opt = el('option', { value: String(a.id), text: a.nome });
      if (existing && existing.autor_id === a.id) opt.selected = true;
      authorSelect.appendChild(opt);
    }
    const catSelect = el('select', { required: true });
    for (const c of state.categories) {
      const opt = el('option', { value: String(c.id), text: c.nome });
      if (existing && existing.categoria_id === c.id) opt.selected = true;
      catSelect.appendChild(opt);
    }
    const yearInput = el('input', { type: 'number', min: 1000, max: 2100, value: existing?.ano_publicacao || '' });
    const pubInput = el('input', { type: 'text', value: existing?.editora || '' });
    const locInput = el('input', { type: 'text', value: existing?.localizacao || '', placeholder: 'Estante A-01' });
    const copiesInput = el('input', { type: 'number', min: 1, max: 200, required: true, value: existing?.exemplares_totais || 1 });
    const synInput = el('textarea', {}, existing?.sinopse || '');
    const fileInput = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });

    form.append(
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Título' }), titleInput]),
      el('div', { className: 'grelha-duas-colunas' }, [
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'ISBN' }), isbnInput]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Exemplares totais' }), copiesInput]),
      ]),
      el('div', { className: 'grelha-duas-colunas' }, [
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Autor' }), authorSelect]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Categoria' }), catSelect]),
      ]),
      el('div', { className: 'grelha-duas-colunas' }, [
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Ano' }), yearInput]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Localização' }), locInput]),
      ]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Editora' }), pubInput]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Sinopse' }), synInput]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Capa (JPG, PNG ou WEBP até 2 MB)' }), fileInput]),
      el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: existing ? 'Guardar alterações' : 'Registar livro' })
    );

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const payload = {
          titulo: titleInput.value.trim(),
          isbn: isbnInput.value.trim(),
          autor_id: Number(authorSelect.value),
          categoria_id: Number(catSelect.value),
          ano_publicacao: yearInput.value ? Number(yearInput.value) : null,
          editora: pubInput.value.trim() || null,
          localizacao: locInput.value.trim() || null,
          sinopse: synInput.value.trim() || null,
          exemplares_totais: Number(copiesInput.value),
        };
        const res = existing
          ? await CepimApi.put(`/books/${existing.id}`, payload)
          : await CepimApi.post('/books', payload);

        if (fileInput.files && fileInput.files[0]) {
          const fd = new FormData();
          fd.append('capa', fileInput.files[0]);
          await CepimApi.upload(`/books/${res.livro.id}/cover`, fd);
        }

        closeModal();
        toast(existing ? 'Livro atualizado.' : 'Livro registado como disponível.', 'sucesso');
        await refreshAllData();
      } catch (err) {
        toast(err.message, 'erro');
      }
    });

    openModal(existing ? 'Editar livro' : 'Novo livro no acervo', form);
  }

  function renderLivros() {
    const panel = document.getElementById('aba-livros');
    clearNode(panel);
    const addBtn = el('button', {
      type: 'button',
      className: 'botao-principal',
      text: '＋ Novo livro',
      onClick: () => openBookModal(null),
    });
    panel.appendChild(createPageHeader('livros', addBtn));

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Título' }),
        el('th', { text: 'Autor' }),
        el('th', { text: 'Categoria' }),
        el('th', { text: 'Disponibilidade' }),
        el('th', { text: 'Estado' }),
        el('th', { text: 'Ações' }),
      ])),
      el('tbody', {}, state.books.map((b) =>
        el('tr', {}, [
          el('td', {}, [el('strong', { text: b.titulo }), el('div', { style: 'font-size:10px;color:#8793a5', text: `ISBN ${b.isbn}` })]),
          el('td', { text: b.autor_nome }),
          el('td', { text: b.categoria_nome }),
          el('td', { text: `${b.exemplares_disponiveis} / ${b.exemplares_totais}` }),
          el('td', {}, badgeStatus(b.status)),
          el('td', { className: 'acoes-linha' }, [
            el('button', { type: 'button', className: 'botao-secundario', text: 'Editar', onClick: () => openBookModal(b) }),
            el('button', {
              type: 'button',
              className: 'botao-perigo',
              text: 'Remover',
              onClick: async () => {
                try {
                  await CepimApi.del(`/books/${b.id}`);
                  toast('Livro removido.', 'sucesso');
                  await refreshAllData();
                } catch (err) {
                  toast(err.message, 'erro');
                }
              },
            }),
          ]),
        ])
      )),
    ]);

    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function renderCategorias() {
    const panel = document.getElementById('aba-categorias');
    clearNode(panel);

    const addBtn = el('button', {
      type: 'button',
      className: 'botao-principal',
      text: '＋ Nova categoria',
      onClick: () => {
        const form = el('form');
        const nome = el('input', { type: 'text', required: true });
        const desc = el('textarea');
        form.append(
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nome da categoria' }), nome]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Descrição' }), desc]),
          el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Guardar categoria' })
        );
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await CepimApi.post('/categories', { nome: nome.value.trim(), descricao: desc.value.trim() || null });
            closeModal();
            toast('Categoria adicionada.', 'sucesso');
            await refreshAllData();
          } catch (err) {
            toast(err.message, 'erro');
          }
        });
        openModal('Nova categoria', form);
      },
    });
    panel.appendChild(createPageHeader('categorias', addBtn));

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Nome' }),
        el('th', { text: 'Descrição' }),
        el('th', { text: 'Livros' }),
        el('th', { text: 'Ações' }),
      ])),
      el('tbody', {}, state.categories.map((c) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: c.nome })),
          el('td', { text: c.descricao || '—' }),
          el('td', { text: String(c.total_livros) }),
          el('td', {}, el('button', {
            type: 'button',
            className: 'botao-perigo',
            text: 'Remover',
            onClick: async () => {
              try {
                await CepimApi.del(`/categories/${c.id}`);
                toast('Categoria removida.', 'sucesso');
                await refreshAllData();
              } catch (err) {
                toast(err.message, 'erro');
              }
            },
          })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function renderAutores() {
    const panel = document.getElementById('aba-autores');
    clearNode(panel);
    const addBtn = el('button', {
      type: 'button',
      className: 'botao-principal',
      text: '＋ Novo autor',
      onClick: () => {
        const form = el('form');
        const nome = el('input', { type: 'text', required: true });
        const nac = el('input', { type: 'text' });
        const bio = el('textarea');
        form.append(
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nome completo' }), nome]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nacionalidade' }), nac]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Biografia' }), bio]),
          el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Registar autor' })
        );
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await CepimApi.post('/authors', {
              nome: nome.value.trim(),
              nacionalidade: nac.value.trim() || null,
              biografia: bio.value.trim() || null,
            });
            closeModal();
            toast('Autor registado.', 'sucesso');
            await refreshAllData();
          } catch (err) {
            toast(err.message, 'erro');
          }
        });
        openModal('Novo autor', form);
      },
    });
    panel.appendChild(createPageHeader('autores', addBtn));

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Autor' }),
        el('th', { text: 'Nacionalidade' }),
        el('th', { text: 'Obras no acervo' }),
        el('th', { text: 'Ações' }),
      ])),
      el('tbody', {}, state.authors.map((a) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: a.nome })),
          el('td', { text: a.nacionalidade || '—' }),
          el('td', { text: String(a.total_livros) }),
          el('td', {}, el('button', {
            type: 'button',
            className: 'botao-perigo',
            text: 'Remover',
            onClick: async () => {
              try {
                await CepimApi.del(`/authors/${a.id}`);
                toast('Autor removido.', 'sucesso');
                await refreshAllData();
              } catch (err) {
                toast(err.message, 'erro');
              }
            },
          })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function renderLeitores() {
    const panel = document.getElementById('aba-leitores');
    clearNode(panel);
    const addBtn = el('button', {
      type: 'button',
      className: 'botao-principal',
      text: '＋ Novo leitor',
      onClick: () => {
        const form = el('form');
        const nome = el('input', { type: 'text', required: true });
        const email = el('input', { type: 'email', required: true });
        const tel = el('input', { type: 'text' });
        const senha = el('input', { type: 'password', required: true, placeholder: 'Mín. 8 chars, maiúscula, minúscula e número' });
        form.append(
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nome do leitor' }), nome]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'E-mail' }), email]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Telefone' }), tel]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Palavra-passe inicial' }), senha]),
          el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Criar conta de leitor' })
        );
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await CepimApi.post('/readers', {
              nome: nome.value.trim(),
              email: email.value.trim(),
              telefone: tel.value.trim(),
              senha: senha.value,
            });
            closeModal();
            toast('Leitor registado.', 'sucesso');
            await refreshAllData();
          } catch (err) {
            toast(err.message, 'erro');
          }
        });
        openModal('Novo leitor', form);
      },
    });
    panel.appendChild(createPageHeader('leitores', addBtn));

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Leitor' }),
        el('th', { text: 'Cartão' }),
        el('th', { text: 'E-mail' }),
        el('th', { text: 'Empréstimos ativos' }),
        el('th', { text: 'Estado' }),
        el('th', { text: 'Ação' }),
      ])),
      el('tbody', {}, state.readers.map((r) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: r.nome })),
          el('td', { text: r.numero_cartao || '—' }),
          el('td', { text: r.email }),
          el('td', { text: String(r.emprestimos_ativos) }),
          el('td', {}, badgeStatus(r.ativo ? 'ativo' : 'indisponivel')),
          el('td', {}, el('button', {
            type: 'button',
            className: 'botao-secundario',
            text: r.ativo ? 'Desativar' : 'Ativar',
            onClick: async () => {
              try {
                await CepimApi.patch(`/readers/${r.id}/status`, { ativo: !r.ativo });
                toast('Estado do leitor atualizado.', 'sucesso');
                await refreshAllData();
              } catch (err) {
                toast(err.message, 'erro');
              }
            },
          })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function openNewLoanModal() {
    const form = el('form');
    const availableBooks = state.books.filter((b) => b.status === 'disponivel' && b.exemplares_disponiveis > 0);
    const activeReaders = state.readers.filter((r) => r.ativo);

    if (availableBooks.length === 0 || activeReaders.length === 0) {
      openModal('Novo empréstimo', el('p', { text: 'É necessário existir pelo menos um livro disponível e um leitor ativo.' }));
      return;
    }

    const bookSelect = el('select', { required: true });
    for (const b of availableBooks) {
      bookSelect.appendChild(el('option', { value: String(b.id), text: `${b.titulo} (${b.exemplares_disponiveis} disp.)` }));
    }
    const readerSelect = el('select', { required: true });
    for (const r of activeReaders) {
      readerSelect.appendChild(el('option', { value: String(r.id), text: `${r.nome} (${r.numero_cartao})` }));
    }
    const obsInput = el('textarea', { placeholder: 'Observações opcionais' });

    form.append(
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Livro disponível' }), bookSelect]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Leitor' }), readerSelect]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Observações' }), obsInput]),
      el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Confirmar empréstimo' })
    );

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await CepimApi.post('/loans', {
          livro_id: Number(bookSelect.value),
          usuario_id: Number(readerSelect.value),
          observacoes: obsInput.value.trim() || null,
        });
        closeModal();
        toast('Empréstimo registado e disponibilidade atualizada.', 'sucesso');
        await refreshAllData();
      } catch (err) {
        toast(err.message, 'erro');
      }
    });

    openModal('Registar empréstimo', form);
  }

  function renderEmprestimos() {
    const panel = document.getElementById('aba-emprestimos');
    clearNode(panel);
    const addBtn = el('button', {
      type: 'button',
      className: 'botao-principal',
      text: '＋ Novo empréstimo',
      onClick: openNewLoanModal,
    });
    panel.appendChild(createPageHeader('emprestimos', addBtn));

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Livro' }),
        el('th', { text: 'Leitor' }),
        el('th', { text: 'Data empréstimo' }),
        el('th', { text: 'Devolução prevista' }),
        el('th', { text: 'Estado' }),
        el('th', { text: 'Ação' }),
      ])),
      el('tbody', {}, state.loans.map((l) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: l.livro_titulo })),
          el('td', { text: `${l.leitor_nome} (${l.leitor_cartao || '—'})` }),
          el('td', { text: formatDate(l.data_emprestimo) }),
          el('td', { text: formatDate(l.data_prevista_devolucao) }),
          el('td', {}, badgeStatus(l.status)),
          el('td', {}, l.status !== 'devolvido'
            ? el('button', {
                type: 'button',
                className: 'botao-secundario',
                text: 'Registar devolução',
                onClick: async () => {
                  try {
                    await CepimApi.post(`/loans/${l.id}/return`, {});
                    toast('Devolução confirmada.', 'sucesso');
                    await refreshAllData();
                  } catch (err) {
                    toast(err.message, 'erro');
                  }
                },
              })
            : el('span', { style: 'font-size:11px;color:#8793a5', text: formatDate(l.data_devolucao) })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function renderDevolucoes() {
    const panel = document.getElementById('aba-devolucoes');
    clearNode(panel);
    panel.appendChild(createPageHeader('devolucoes'));

    const pendentes = state.loans.filter((l) => l.status !== 'devolvido');
    if (pendentes.length === 0) {
      panel.appendChild(el('div', { className: 'painel-vazio' }, [
        el('span', { text: '↶' }),
        el('h2', { text: 'Sem devoluções pendentes' }),
        el('p', { text: 'Todos os empréstimos registados já foram devolvidos.' }),
      ]));
      return;
    }

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Livro' }),
        el('th', { text: 'Leitor' }),
        el('th', { text: 'Prazo limite' }),
        el('th', { text: 'Estado' }),
        el('th', { text: 'Ação' }),
      ])),
      el('tbody', {}, pendentes.map((l) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: l.livro_titulo })),
          el('td', { text: l.leitor_nome }),
          el('td', { text: formatDate(l.data_prevista_devolucao) }),
          el('td', {}, badgeStatus(l.status)),
          el('td', {}, el('button', {
            type: 'button',
            className: 'botao-principal',
            text: 'Confirmar devolução',
            onClick: async () => {
              try {
                await CepimApi.post(`/loans/${l.id}/return`, {});
                toast('Livro devolvido ao acervo disponível.', 'sucesso');
                await refreshAllData();
              } catch (err) {
                toast(err.message, 'erro');
              }
            },
          })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function renderReservas() {
    const panel = document.getElementById('aba-reservas');
    clearNode(panel);
    panel.appendChild(createPageHeader('reservas'));

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Livro' }),
        el('th', { text: 'Leitor' }),
        el('th', { text: 'Validade' }),
        el('th', { text: 'Estado' }),
        el('th', { text: 'Ações' }),
      ])),
      el('tbody', {}, state.reservations.map((r) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: r.livro_titulo })),
          el('td', { text: r.leitor_nome }),
          el('td', { text: formatDateTime(r.expira_em) }),
          el('td', {}, badgeStatus(r.status)),
          el('td', { className: 'acoes-linha' }, r.status === 'ativa'
            ? [
                el('button', {
                  type: 'button',
                  className: 'botao-secundario',
                  text: 'Emprestar',
                  onClick: async () => {
                    try {
                      await CepimApi.post('/loans', { livro_id: r.livro_id, usuario_id: r.usuario_id });
                      toast('Reserva convertida em empréstimo.', 'sucesso');
                      await refreshAllData();
                    } catch (err) {
                      toast(err.message, 'erro');
                    }
                  },
                }),
                el('button', {
                  type: 'button',
                  className: 'botao-perigo',
                  text: 'Cancelar',
                  onClick: async () => {
                    try {
                      await CepimApi.del(`/reservations/${r.id}`);
                      toast('Reserva cancelada.', 'sucesso');
                      await refreshAllData();
                    } catch (err) {
                      toast(err.message, 'erro');
                    }
                  },
                }),
              ]
            : el('span', { style: 'font-size:11px;color:#8793a5', text: 'Concluída' })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  function renderAtrasos() {
    const panel = document.getElementById('aba-atrasos');
    clearNode(panel);
    panel.appendChild(createPageHeader('atrasos'));

    const atrasados = state.loans.filter((l) => l.status === 'atrasado');
    if (atrasados.length === 0) {
      panel.appendChild(el('div', { className: 'painel-vazio' }, [
        el('span', { text: '◷' }),
        el('h2', { text: 'Nenhum empréstimo em atraso' }),
        el('p', { text: 'Todos os empréstimos ativos estão dentro do prazo.' }),
      ]));
      return;
    }

    const table = el('table', { className: 'tabela-cepim' }, [
      el('thead', {}, el('tr', {}, [
        el('th', { text: 'Livro' }),
        el('th', { text: 'Leitor' }),
        el('th', { text: 'Vencimento' }),
        el('th', { text: 'Multa (servidor)' }),
        el('th', { text: 'Ação' }),
      ])),
      el('tbody', {}, atrasados.map((l) =>
        el('tr', {}, [
          el('td', {}, el('strong', { text: l.livro_titulo })),
          el('td', { text: l.leitor_nome }),
          el('td', { text: formatDate(l.data_prevista_devolucao) }),
          el('td', { text: `${l.multa_calculada_aoa} AOA` }),
          el('td', {}, el('button', {
            type: 'button',
            className: 'botao-principal',
            text: 'Registar devolução',
            onClick: async () => {
              try {
                await CepimApi.post(`/loans/${l.id}/return`, {});
                toast('Devolução registada.', 'sucesso');
                await refreshAllData();
              } catch (err) {
                toast(err.message, 'erro');
              }
            },
          })),
        ])
      )),
    ]);
    panel.appendChild(el('div', { className: 'painel tabela-wrapper' }, table));
  }

  async function renderRelatorios() {
    const panel = document.getElementById('aba-relatorios');
    clearNode(panel);
    panel.appendChild(createPageHeader('relatorios'));

    try {
      const overview = await CepimApi.get('/reports/overview');
      const catPanel = el('section', { className: 'painel', style: 'margin-bottom:18px' }, [
        el('div', { className: 'cabecalho-painel' }, [
          el('div', {}, [el('h2', { text: 'Distribuição por categoria' }), el('p', { text: 'Categorias com mais obras catalogadas' })]),
          el('span', { className: 'etiqueta-suave', text: `${overview.indicadores.totalTitulos} títulos` }),
        ]),
        el('table', { className: 'tabela-cepim', style: 'margin-top:12px' }, [
          el('thead', {}, el('tr', {}, [el('th', { text: 'Categoria' }), el('th', { text: 'Total de livros' })])),
          el('tbody', {}, overview.categoriasPopulares.map((c) =>
            el('tr', {}, [el('td', { text: c.nome }), el('td', { text: String(c.total_livros) })])
          )),
        ]),
      ]);
      panel.appendChild(catPanel);

      if (state.user?.role === 'admin') {
        const sec = await CepimApi.get('/reports/security-alerts');
        const ackBtn = el('button', {
          type: 'button',
          className: 'botao-secundario',
          text: 'Marcar todos como revistos',
          onClick: async () => {
            await CepimApi.post('/reports/security-alerts/ack', {});
            toast('Alertas marcados como revistos.', 'sucesso');
            renderRelatorios();
          },
        });
        const secPanel = el('section', { className: 'painel tabela-wrapper' }, [
          el('div', { className: 'cabecalho-painel', style: 'margin-bottom:12px' }, [
            el('div', {}, [el('h2', { text: 'Auditoria de acessos e logins suspeitos' }), el('p', { text: 'Monitorização em tempo real (apenas Administrador)' })]),
            ackBtn,
          ]),
          el('table', { className: 'tabela-cepim' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Data/Hora' }),
              el('th', { text: 'E-mail' }),
              el('th', { text: 'Portal' }),
              el('th', { text: 'IP' }),
              el('th', { text: 'Estado' }),
              el('th', { text: 'Motivo' }),
            ])),
            el('tbody', {}, sec.logs.map((log) =>
              el('tr', {}, [
                el('td', { text: formatDateTime(log.criado_em) }),
                el('td', { text: log.email_tentado }),
                el('td', { text: log.portal }),
                el('td', { text: log.ip }),
                el('td', {}, log.suspeito
                  ? el('span', { className: 'emblema emblema-suspeito', text: 'Suspeito' })
                  : badgeStatus(log.sucesso ? 'disponivel' : 'atrasado')),
                el('td', { text: log.motivo }),
              ])
            )),
          ]),
        ]);
        panel.appendChild(secPanel);
      }
    } catch (err) {
      panel.appendChild(el('div', { className: 'painel-vazio' }, [el('h2', { text: 'Erro ao carregar relatórios' }), el('p', { text: err.message })]));
    }
  }

  function renderConta() {
    const panel = document.getElementById('aba-conta');
    clearNode(panel);
    const logoutBtn = el('button', {
      type: 'button',
      className: 'botao-perigo',
      text: 'Terminar sessão',
      onClick: async () => {
        await CepimApi.post('/auth/logout', {});
        state.user = null;
        updateUserHeader();
        toast('Sessão terminada.', 'sucesso');
      },
    });
    panel.appendChild(createPageHeader('conta', logoutBtn));

    if (!state.user) return;

    const passForm = el('form');
    const senhaAtual = el('input', { type: 'password', required: true });
    const novaSenha = el('input', { type: 'password', required: true, placeholder: 'Mín. 8 chars, maiúscula, minúscula e número' });
    passForm.append(
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Palavra-passe atual' }), senhaAtual]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nova palavra-passe' }), novaSenha]),
      el('button', { type: 'submit', className: 'botao-principal', text: 'Atualizar palavra-passe' })
    );
    passForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const res = await CepimApi.post('/auth/change-password', {
          senhaAtual: senhaAtual.value,
          novaSenha: novaSenha.value,
        });
        toast(res.mensagem, 'sucesso');
        state.user = null;
        updateUserHeader();
      } catch (err) {
        toast(err.message, 'erro');
      }
    });

    const grid = el('div', { className: 'grelha-duas-colunas' }, [
      el('section', { className: 'painel' }, [
        el('div', { className: 'cabecalho-painel', style: 'margin-bottom:14px' }, [
          el('div', {}, [el('h2', { text: 'Dados do utilizador' }), el('p', { text: state.user.email })]),
          badgeStatus('ativo'),
        ]),
        el('p', { style: 'font-size:12px;margin:4px 0', text: `Nome: ${state.user.nome}` }),
        el('p', { style: 'font-size:12px;margin:4px 0', text: `Perfil: ${state.user.role}` }),
        el('p', { style: 'font-size:12px;margin:4px 0', text: `Cartão: ${state.user.numero_cartao || '—'}` }),
      ]),
      el('section', { className: 'painel' }, [
        el('div', { className: 'cabecalho-painel', style: 'margin-bottom:14px' }, [
          el('div', {}, [el('h2', { text: 'Segurança da conta' }), el('p', { text: 'Alterar palavra-passe' })]),
        ]),
        passForm,
      ]),
    ]);

    const historyPanel = el('section', { className: 'painel tabela-wrapper', style: 'margin-top:16px' }, [
      el('div', { className: 'cabecalho-painel', style: 'margin-bottom:12px' }, [
        el('div', {}, [el('h2', { text: 'Últimos acessos à sua conta' }), el('p', { text: 'Registo automático de IP e dispositivo' })]),
      ]),
      el('table', { className: 'tabela-cepim' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Data' }),
          el('th', { text: 'IP' }),
          el('th', { text: 'Estado' }),
          el('th', { text: 'Detalhe' }),
        ])),
        el('tbody', {}, state.loginHistory.map((h) =>
          el('tr', {}, [
            el('td', { text: formatDateTime(h.criado_em) }),
            el('td', { text: h.ip }),
            el('td', {}, h.suspeito ? el('span', { className: 'emblema emblema-suspeito', text: 'Suspeito' }) : badgeStatus('disponivel')),
            el('td', { text: h.motivo }),
          ])
        )),
      ]),
    ]);

    panel.append(grid, historyPanel);
  }

  async function refreshAllData() {
    if (!state.user) return;
    try {
      const [booksRes, catsRes, authRes, readersRes, loansRes, resRes] = await Promise.all([
        CepimApi.get('/books'),
        CepimApi.get('/categories'),
        CepimApi.get('/authors'),
        CepimApi.get('/readers'),
        CepimApi.get('/loans'),
        CepimApi.get('/reservations'),
      ]);
      state.books = booksRes.livros;
      state.categories = catsRes.categorias;
      state.authors = authRes.autores;
      state.readers = readersRes.leitores;
      state.loans = loansRes.emprestimos;
      state.reservations = resRes.reservas;

      await loadOverview();
      renderCatalogo();
      renderLivros();
      renderCategorias();
      renderAutores();
      renderLeitores();
      renderEmprestimos();
      renderDevolucoes();
      renderReservas();
      renderAtrasos();
      renderConta();
      if (state.abaAtual === 'relatorios') {
        await renderRelatorios();
      }
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  function ativarAba(nomeAba) {
    if (!nomesAbas[nomeAba]) nomeAba = 'visao-geral';
    state.abaAtual = nomeAba;

    document.querySelectorAll('.painel-aba').forEach((painel) => painel.classList.remove('ativo'));
    document.querySelectorAll('.item-navegacao').forEach((item) => {
      item.classList.toggle('ativo', item.dataset.aba === nomeAba);
    });

    const painel = document.getElementById(`aba-${nomeAba}`);
    if (painel) painel.classList.add('ativo');

    if (nomeAba === 'relatorios' && state.user) {
      renderRelatorios();
    }

    document.getElementById('tituloCaminho').textContent = nomesAbas[nomeAba][0];
    document.getElementById('barraLateral').classList.remove('aberta');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function bootstrapSession() {
    try {
      await CepimApi.ensureCsrfToken();
      const me = await CepimApi.get('/auth/me');
      if (!['admin', 'bibliotecario'].includes(me.usuario.role)) {
        state.user = null;
        updateUserHeader();
        return;
      }
      state.user = me.usuario;
      state.alerts = me.alertasSeguranca || [];
      state.loginHistory = me.ultimosAcessos || [];
      updateUserHeader();
      await refreshAllData();
    } catch {
      state.user = null;
      updateUserHeader();
    }
  }

  document.addEventListener('click', (evento) => {
    const elemento = evento.target.closest('[data-aba]');
    if (elemento) {
      evento.preventDefault();
      ativarAba(elemento.dataset.aba);
    }
  });

  document.getElementById('alternarMenu').addEventListener('click', () => {
    document.getElementById('barraLateral').classList.toggle('aberta');
  });

  document.getElementById('modalFechar').addEventListener('click', closeModal);
  document.getElementById('modalCepim').addEventListener('click', (ev) => {
    if (ev.target.id === 'modalCepim') closeModal();
  });

  document.getElementById('filtroCatalogoTexto').addEventListener('input', renderCatalogo);
  document.getElementById('filtroCatalogoCategoria').addEventListener('change', renderCatalogo);

  document.getElementById('botaoNotificacoes').addEventListener('click', () => {
    ativarAba(state.user?.role === 'admin' ? 'relatorios' : 'conta');
  });

  document.getElementById('btnReconhecerAlerta').addEventListener('click', async () => {
    try {
      await CepimApi.post('/auth/alerts/ack', {});
      state.alerts = [];
      updateUserHeader();
    } catch (err) {
      toast(err.message, 'erro');
    }
  });

  document.getElementById('formLoginGestao').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const errBox = document.getElementById('erroLoginGestao');
    errBox.classList.add('oculto');
    try {
      const email = document.getElementById('loginEmail').value.trim();
      const senha = document.getElementById('loginSenha').value;
      const res = await CepimApi.post('/auth/login', { email, senha, portal: 'gestao' });
      if (res.alertaSeguranca) {
        toast(`Aviso de segurança: ${res.alertaSeguranca}`, 'erro');
      } else {
        toast('Sessão iniciada com sucesso.', 'sucesso');
      }
      document.getElementById('loginSenha').value = '';
      await bootstrapSession();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('oculto');
    }
  });

  document.getElementById('linkPortalExterno').href = CepimApi.PORTAL_URL;
  document.getElementById('btnAbrirPortalLeitores').href = CepimApi.PORTAL_URL;

  document.getElementById('dataAtual').textContent = new Intl.DateTimeFormat('pt-PT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  document.getElementById('anoAtual').textContent = new Date().getFullYear();

  bootstrapSession();
})();
