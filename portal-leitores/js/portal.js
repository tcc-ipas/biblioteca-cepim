(function () {
  const state = {
    user: null,
    alerts: [],
    loginHistory: [],
    books: [],
    categories: [],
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
    const map = {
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
    const [label, cls] = map[status] || [status, 'emblema-devolvido'];
    return el('span', { className: `emblema ${cls}`, text: label });
  }

  function openModal(title, contentNode) {
    document.getElementById('modalPortalTitulo').textContent = title;
    const body = document.getElementById('modalPortalCorpo');
    clearNode(body);
    body.appendChild(contentNode);
    document.getElementById('modalPortal').classList.remove('oculto');
  }

  function closeModal() {
    document.getElementById('modalPortal').classList.add('oculto');
  }

  function updateHeader() {
    const box = document.getElementById('acoesAuthTopo');
    clearNode(box);

    if (!state.user) {
      box.append(
        el('button', { type: 'button', className: 'botao-secundario', text: 'Entrar', onClick: () => openAuthModal('login') }),
        el('button', { type: 'button', className: 'botao-principal', text: 'Criar conta', onClick: () => openAuthModal('register') })
      );
      document.getElementById('barraAlertaSeguranca').classList.add('oculto');
      return;
    }

    const parts = state.user.nome.trim().split(/\s+/);
    const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'LT';

    box.append(
      el('div', { className: 'usuario-chip' }, [
        el('span', { className: 'avatar-perfil', text: initials }),
        el('div', {}, [
          el('strong', { style: 'display:block;font-size:12px', text: state.user.nome }),
          el('small', { style: 'color:#8793a5;font-size:10px', text: state.user.numero_cartao || state.user.role }),
        ]),
      ]),
      el('button', {
        type: 'button',
        className: 'botao-secundario',
        text: 'Sair',
        onClick: async () => {
          await PortalApi.post('/auth/logout', {});
          state.user = null;
          state.loans = [];
          state.reservations = [];
          state.alerts = [];
          updateHeader();
          renderMeusEmprestimos();
          renderMinhaConta();
          toast('Sessão terminada.', 'sucesso');
        },
      })
    );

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

  function openAuthModal(mode = 'login', initialToken = '') {
    const wrap = el('div');

    if (mode === 'login') {
      const form = el('form');
      const email = el('input', { type: 'email', required: true, autocomplete: 'username' });
      const senha = el('input', { type: 'password', required: true, autocomplete: 'current-password' });
      form.append(
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'E-mail' }), email]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Palavra-passe' }), senha]),
        el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Entrar na minha conta' })
      );
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const res = await PortalApi.post('/auth/login', {
            email: email.value.trim(),
            senha: senha.value,
            portal: 'leitores',
          });
          closeModal();
          if (res.alertaSeguranca) {
            toast(`Aviso de segurança: ${res.alertaSeguranca}`, 'erro');
          } else {
            toast('Bem-vindo(a) à Biblioteca CEPIM.', 'sucesso');
          }
          await refreshSessionAndUserData();
        } catch (err) {
          toast(err.message, 'erro');
        }
      });

      const links = el('div', { style: 'display:flex;justify-content:space-between;margin-top:14px;font-size:12px' }, [
        el('button', { type: 'button', className: 'botao-secundario', text: 'Esqueci a palavra-passe', onClick: () => openAuthModal('forgot') }),
        el('button', { type: 'button', className: 'botao-secundario', text: 'Criar nova conta', onClick: () => openAuthModal('register') }),
      ]);
      wrap.append(form, links);
      openModal('Iniciar sessão', wrap);
      return;
    }

    if (mode === 'register') {
      const form = el('form');
      const nome = el('input', { type: 'text', required: true });
      const email = el('input', { type: 'email', required: true });
      const tel = el('input', { type: 'text', placeholder: '+244...' });
      const senha = el('input', { type: 'password', required: true, placeholder: 'Mín. 8 chars, maiúscula, minúscula e número' });
      form.append(
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nome completo' }), nome]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'E-mail' }), email]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Telefone (opcional)' }), tel]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Palavra-passe' }), senha]),
        el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Criar conta de leitor' })
      );
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await PortalApi.post('/auth/register', {
            nome: nome.value.trim(),
            email: email.value.trim(),
            telefone: tel.value.trim(),
            senha: senha.value,
          });
          closeModal();
          toast('Conta criada com sucesso.', 'sucesso');
          await refreshSessionAndUserData();
        } catch (err) {
          toast(err.message, 'erro');
        }
      });
      wrap.append(form, el('div', { style: 'margin-top:12px' }, el('button', { type: 'button', className: 'botao-secundario', text: 'Já tenho conta', onClick: () => openAuthModal('login') })));
      openModal('Criar conta de leitor', wrap);
      return;
    }

    if (mode === 'forgot') {
      const form = el('form');
      const email = el('input', { type: 'email', required: true });
      form.append(
        el('p', { style: 'font-size:12px;color:#7c879a;margin-top:0', text: 'O código de redefinição expira em 15 minutos.' }),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'O seu e-mail' }), email]),
        el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Enviar pedido de redefinição' })
      );
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const res = await PortalApi.post('/auth/forgot-password', { email: email.value.trim() });
          toast(res.mensagem, 'sucesso');
          openAuthModal('reset');
        } catch (err) {
          toast(err.message, 'erro');
        }
      });
      wrap.append(form, el('div', { style: 'margin-top:12px' }, el('button', { type: 'button', className: 'botao-secundario', text: 'Já tenho um código de redefinição', onClick: () => openAuthModal('reset') })));
      openModal('Recuperar palavra-passe', wrap);
      return;
    }

    if (mode === 'reset') {
      const form = el('form');
      const tokenInput = el('input', { type: 'text', required: true, value: initialToken || '', placeholder: 'Código temporário (64 caracteres)' });
      const novaSenha = el('input', { type: 'password', required: true, placeholder: 'Nova palavra-passe forte' });
      form.append(
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Código de redefinição' }), tokenInput]),
        el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nova palavra-passe' }), novaSenha]),
        el('button', { type: 'submit', className: 'botao-principal', style: 'width:100%', text: 'Redefinir palavra-passe' })
      );
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          const res = await PortalApi.post('/auth/reset-password', {
            token: tokenInput.value.trim(),
            novaSenha: novaSenha.value,
          });
          toast(res.mensagem, 'sucesso');
          openAuthModal('login');
        } catch (err) {
          toast(err.message, 'erro');
        }
      });
      wrap.append(form);
      openModal('Definir nova palavra-passe', wrap);
    }
  }

  async function borrowBook(bookId) {
    if (!state.user) {
      openAuthModal('login');
      toast('Inicie sessão para solicitar um empréstimo.', 'info');
      return;
    }
    try {
      await PortalApi.post('/loans', { livro_id: bookId });
      toast('Empréstimo efetuado com sucesso!', 'sucesso');
      await refreshAll();
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  async function reserveBook(bookId) {
    if (!state.user) {
      openAuthModal('login');
      toast('Inicie sessão para reservar um livro.', 'info');
      return;
    }
    try {
      await PortalApi.post('/reservations', { livro_id: bookId });
      toast('Reserva registada por 48 horas.', 'sucesso');
      await refreshAll();
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  async function openBookDetails(bookId) {
    try {
      const detail = await PortalApi.get(`/books/${bookId}`);
      const book = detail.livro;
      const box = el('div');

      const detailHeader = el('div', { style: 'display:flex;gap:16px;align-items:flex-start;margin-bottom:14px;flex-wrap:wrap' });
      const detailCover = el('div', {
        className: book.capa_url ? 'cartao-livro-capa tem-imagem' : 'cartao-livro-capa',
        style: 'width:136px;height:196px',
      });
      if (book.capa_url) {
        detailCover.appendChild(
          el('img', {
            src: `${PortalApi.API_BASE.replace(/\/api$/, '')}${book.capa_url}`,
            alt: `Capa de ${book.titulo}`,
          })
        );
      } else {
        detailCover.textContent = book.titulo.slice(0, 16).toUpperCase();
      }
      detailHeader.append(
        detailCover,
        el('div', { style: 'flex:1' }, [
          el('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap' }, [
            el('span', { style: 'font-size:12px;color:#3267c8;font-weight:700', text: `${book.autor_nome} · ${book.categoria_nome}` }),
            badgeStatus(book.status),
          ]),
          el('p', { style: 'font-size:13px;line-height:1.6;color:#46536a;margin:0 0 8px', text: book.sinopse || 'Sem sinopse registada.' }),
          el('p', { style: 'font-size:11px;color:#8793a5;margin:0', text: `ISBN: ${book.isbn} · Editora: ${book.editora || '—'} · Localização: ${book.localizacao || '—'} · Disponíveis: ${book.exemplares_disponiveis}/${book.exemplares_totais}` }),
          el('p', { style: 'font-size:11px;color:#d94f8a;font-weight:600;margin:6px 0 0', text: 'Prazo: 1 semana (7 dias) · Limite: até 2 livros por utilizador' }),
        ])
      );
      box.append(detailHeader);

      const actionRow = el('div', { style: 'display:flex;gap:10px;margin:14px 0' });
      if (book.status === 'disponivel' && book.exemplares_disponiveis > 0) {
        actionRow.appendChild(
          el('button', {
            type: 'button',
            className: 'botao-principal',
            text: 'Pedir empréstimo agora',
            onClick: async () => {
              await borrowBook(book.id);
              closeModal();
            },
          })
        );
      } else {
        actionRow.appendChild(
          el('button', {
            type: 'button',
            className: 'botao-azul',
            text: 'Reservar para quando voltar',
            onClick: async () => {
              await reserveBook(book.id);
              closeModal();
            },
          })
        );
      }
      box.appendChild(actionRow);

      box.appendChild(el('h4', { style: 'margin:18px 0 8px;font-family:Manrope,sans-serif', text: 'Comentários de leitores' }));

      if (state.user) {
        const cForm = el('form', { style: 'margin-bottom:14px' });
        const rating = el('select', {}, [5, 4, 3, 2, 1].map((n) => el('option', { value: String(n), text: `${n} estrela(s)` })));
        const commentInput = el('textarea', { required: true, placeholder: 'Partilhe a sua opinião sobre a leitura (texto simples)...' });
        cForm.append(
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Avaliação' }), rating]),
          el('div', { className: 'grupo-campo' }, [el('label', { text: 'Comentário' }), commentInput]),
          el('button', { type: 'submit', className: 'botao-secundario', text: 'Publicar comentário' })
        );
        cForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await PortalApi.post(`/books/${book.id}/comments`, {
              avaliacao: Number(rating.value),
              comentario: commentInput.value.trim(),
            });
            toast('Comentário publicado.', 'sucesso');
            openBookDetails(book.id);
          } catch (err) {
            toast(err.message, 'erro');
          }
        });
        box.appendChild(cForm);
      }

      const commentsList = el('div', { className: 'lista-comentarios' });
      if (detail.comentarios.length === 0) {
        commentsList.appendChild(el('p', { style: 'font-size:12px;color:#8793a5', text: 'Ainda não existem comentários para este livro.' }));
      } else {
        for (const c of detail.comentarios) {
          commentsList.appendChild(
            el('div', { className: 'item-comentario' }, [
              el('div', { className: 'item-comentario-topo' }, [
                el('strong', { text: `${c.autor_comentario} · ${'★'.repeat(c.avaliacao)}` }),
                el('span', { text: formatDate(c.criado_em) }),
              ]),
              el('div', { text: c.comentario }),
            ])
          );
        }
      }
      box.appendChild(commentsList);

      openModal(book.titulo, box);
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  function renderCatalogo() {
    const catSelect = document.getElementById('filtroCategoria');
    const prevCat = catSelect.value;
    clearNode(catSelect);
    catSelect.appendChild(el('option', { value: '', text: 'Todas as categorias' }));
    for (const c of state.categories) {
      catSelect.appendChild(el('option', { value: String(c.id), text: c.nome }));
    }
    catSelect.value = prevCat;

    const totalAvail = state.books.filter((b) => b.status === 'disponivel').length;
    document.getElementById('resumoDisponibilidade').textContent =
      `${totalAvail} de ${state.books.length} livros disponíveis`;

    const query = document.getElementById('filtroTexto').value.trim().toLowerCase();
    const catFilter = catSelect.value;
    const statusFilter = document.getElementById('filtroEstado').value;

    const filtered = state.books.filter((b) => {
      const mText =
        !query ||
        b.titulo.toLowerCase().includes(query) ||
        b.autor_nome.toLowerCase().includes(query) ||
        b.categoria_nome.toLowerCase().includes(query) ||
        b.isbn.toLowerCase().includes(query);
      const mCat = !catFilter || String(b.categoria_id) === catFilter;
      const mStatus = !statusFilter || b.status === statusFilter;
      return mText && mCat && mStatus;
    });

    const grid = document.getElementById('grelhaLivros');
    clearNode(grid);
    if (filtered.length === 0) {
      grid.appendChild(
        el('div', { className: 'painel-vazio' }, [
          el('span', { text: '▤' }),
          el('h2', { text: 'Nenhum livro corresponde à pesquisa' }),
          el('p', { text: 'Experimente limpar os filtros para visualizar todo o acervo.' }),
        ])
      );
      return;
    }

    for (const book of filtered) {
      const cover = el('div', { className: book.capa_url ? 'cartao-livro-capa tem-imagem' : 'cartao-livro-capa' });
      if (book.capa_url) {
        cover.appendChild(
          el('img', {
            src: `${PortalApi.API_BASE.replace(/\/api$/, '')}${book.capa_url}`,
            alt: `Capa de ${book.titulo}`,
          })
        );
      } else {
        cover.textContent = book.titulo.slice(0, 16).toUpperCase();
      }

      const actionBtn =
        book.status === 'disponivel' && book.exemplares_disponiveis > 0
          ? el('button', { type: 'button', className: 'botao-principal', text: 'Emprestar', onClick: () => borrowBook(book.id) })
          : el('button', { type: 'button', className: 'botao-azul', text: 'Reservar', onClick: () => reserveBook(book.id) });

      grid.appendChild(
        el('article', { className: 'cartao-livro' }, [
          el('div', { className: 'cartao-livro-topo' }, [cover, badgeStatus(book.status)]),
          el('h3', { text: book.titulo }),
          el('p', { className: 'autor-cat', text: `${book.autor_nome} · ${book.categoria_nome}` }),
          el('p', { className: 'sinopse-curta', text: book.sinopse || 'Disponível para leitura e empréstimo na Biblioteca CEPIM.' }),
          el('div', { className: 'cartao-livro-rodape' }, [
            el('button', { type: 'button', className: 'botao-secundario', text: 'Detalhes', onClick: () => openBookDetails(book.id) }),
            actionBtn,
          ]),
        ])
      );
    }
  }

  function renderMeusEmprestimos() {
    const box = document.getElementById('conteudoMeusEmprestimos');
    clearNode(box);

    if (!state.user) {
      box.appendChild(
        el('div', { className: 'painel-vazio' }, [
          el('span', { text: '⇄' }),
          el('h2', { text: 'Inicie sessão para ver os seus empréstimos' }),
          el('p', { text: 'Por segurança, cada leitor acede apenas aos seus próprios registos.' }),
          el('button', { type: 'button', className: 'botao-principal', text: 'Entrar agora', onClick: () => openAuthModal('login') }),
        ])
      );
      return;
    }

    const loansSection = el('section', { className: 'painel tabela-wrapper', style: 'margin-bottom:18px' }, [
      el('h2', { style: 'font:700 15px Manrope,sans-serif;margin:0 0 12px', text: 'Os meus empréstimos' }),
      state.loans.length === 0
        ? el('p', { style: 'font-size:12px;color:#8793a5', text: 'Ainda não realizou nenhum empréstimo.' })
        : el('table', { className: 'tabela-cepim' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Livro' }),
              el('th', { text: 'Emprestado em' }),
              el('th', { text: 'Devolução prevista' }),
              el('th', { text: 'Estado' }),
              el('th', { text: 'Multa' }),
              el('th', { text: 'Ação' }),
            ])),
            el('tbody', {}, state.loans.map((l) =>
              el('tr', {}, [
                el('td', {}, el('strong', { text: l.livro_titulo })),
                el('td', { text: formatDate(l.data_emprestimo) }),
                el('td', { text: formatDate(l.data_prevista_devolucao) }),
                el('td', {}, badgeStatus(l.status)),
                el('td', { text: l.multa_calculada_aoa > 0 ? `${l.multa_calculada_aoa} AOA` : '0 AOA' }),
                el('td', {}, l.status !== 'devolvido'
                  ? el('button', {
                      type: 'button',
                      className: 'botao-secundario',
                      text: 'Devolver livro',
                      onClick: async () => {
                        try {
                          await PortalApi.post(`/loans/${l.id}/return`, {});
                          toast('Devolução registada com sucesso.', 'sucesso');
                          await refreshAll();
                        } catch (err) {
                          toast(err.message, 'erro');
                        }
                      },
                    })
                  : el('span', { style: 'font-size:11px;color:#8793a5', text: `Devolvido em ${formatDate(l.data_devolucao)}` })),
              ])
            )),
          ]),
    ]);

    const resSection = el('section', { className: 'painel tabela-wrapper' }, [
      el('h2', { style: 'font:700 15px Manrope,sans-serif;margin:0 0 12px', text: 'As minhas reservas' }),
      state.reservations.length === 0
        ? el('p', { style: 'font-size:12px;color:#8793a5', text: 'Nenhuma reserva ativa no momento.' })
        : el('table', { className: 'tabela-cepim' }, [
            el('thead', {}, el('tr', {}, [
              el('th', { text: 'Livro' }),
              el('th', { text: 'Expira em' }),
              el('th', { text: 'Estado' }),
              el('th', { text: 'Ação' }),
            ])),
            el('tbody', {}, state.reservations.map((r) =>
              el('tr', {}, [
                el('td', {}, el('strong', { text: r.livro_titulo })),
                el('td', { text: formatDateTime(r.expira_em) }),
                el('td', {}, badgeStatus(r.status)),
                el('td', {}, r.status === 'ativa'
                  ? el('button', {
                      type: 'button',
                      className: 'botao-perigo',
                      text: 'Cancelar reserva',
                      onClick: async () => {
                        try {
                          await PortalApi.del(`/reservations/${r.id}`);
                          toast('Reserva cancelada.', 'sucesso');
                          await refreshAll();
                        } catch (err) {
                          toast(err.message, 'erro');
                        }
                      },
                    })
                  : el('span', { style: 'font-size:11px;color:#8793a5', text: '—' })),
              ])
            )),
          ]),
    ]);

    box.append(loansSection, resSection);
  }

  function renderMinhaConta() {
    const box = document.getElementById('conteudoMinhaConta');
    clearNode(box);

    if (!state.user) {
      box.appendChild(
        el('div', { className: 'painel-vazio' }, [
          el('span', { text: '♙' }),
          el('h2', { text: 'Aceda à sua conta de leitor' }),
          el('p', { text: 'Inicie sessão ou crie uma conta gratuita para solicitar empréstimos.' }),
          el('button', { type: 'button', className: 'botao-principal', text: 'Iniciar sessão', onClick: () => openAuthModal('login') }),
        ])
      );
      return;
    }

    const passForm = el('form');
    const senhaAtual = el('input', { type: 'password', required: true });
    const novaSenha = el('input', { type: 'password', required: true, placeholder: 'Mín. 8 chars, maiúscula, minúscula e número' });
    passForm.append(
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Palavra-passe atual' }), senhaAtual]),
      el('div', { className: 'grupo-campo' }, [el('label', { text: 'Nova palavra-passe' }), novaSenha]),
      el('button', { type: 'submit', className: 'botao-principal', text: 'Alterar palavra-passe' })
    );
    passForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const res = await PortalApi.post('/auth/change-password', {
          senhaAtual: senhaAtual.value,
          novaSenha: novaSenha.value,
        });
        toast(res.mensagem, 'sucesso');
        state.user = null;
        updateHeader();
        renderMinhaConta();
      } catch (err) {
        toast(err.message, 'erro');
      }
    });

    const topGrid = el('div', { className: 'grelha-duas-colunas', style: 'margin-bottom:18px' }, [
      el('section', { className: 'painel' }, [
        el('h2', { style: 'font:700 15px Manrope,sans-serif;margin:0 0 10px', text: 'Dados do leitor' }),
        el('p', { style: 'font-size:12px', text: `Nome: ${state.user.nome}` }),
        el('p', { style: 'font-size:12px', text: `E-mail: ${state.user.email}` }),
        el('p', { style: 'font-size:12px', text: `Cartão de leitor: ${state.user.numero_cartao || '—'}` }),
      ]),
      el('section', { className: 'painel' }, [
        el('h2', { style: 'font:700 15px Manrope,sans-serif;margin:0 0 10px', text: 'Alterar palavra-passe' }),
        passForm,
      ]),
    ]);

    const historyPanel = el('section', { className: 'painel tabela-wrapper' }, [
      el('h2', { style: 'font:700 15px Manrope,sans-serif;margin:0 0 10px', text: 'Histórico recente de acessos' }),
      el('table', { className: 'tabela-cepim' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { text: 'Data/Hora' }),
          el('th', { text: 'IP' }),
          el('th', { text: 'Estado' }),
          el('th', { text: 'Motivo' }),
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

    box.append(topGrid, historyPanel);
  }

  async function refreshAll() {
    const [booksRes, catsRes] = await Promise.all([
      PortalApi.get('/books'),
      PortalApi.get('/categories'),
    ]);
    state.books = booksRes.livros;
    state.categories = catsRes.categorias;

    if (state.user) {
      const [loansRes, resRes] = await Promise.all([
        PortalApi.get('/loans'),
        PortalApi.get('/reservations'),
      ]);
      state.loans = loansRes.emprestimos;
      state.reservations = resRes.reservas;
    }

    renderCatalogo();
    renderMeusEmprestimos();
    renderMinhaConta();
  }

  async function refreshSessionAndUserData() {
    try {
      await PortalApi.ensureCsrfToken();
      const me = await PortalApi.get('/auth/me');
      state.user = me.usuario;
      state.alerts = me.alertasSeguranca || [];
      state.loginHistory = me.ultimosAcessos || [];
    } catch {
      state.user = null;
      state.alerts = [];
      state.loginHistory = [];
    }
    updateHeader();
    await refreshAll();
  }

  function ativarSecao(nome) {
    document.querySelectorAll('.secao-portal').forEach((s) => s.classList.remove('ativo'));
    document.querySelectorAll('.nav-link').forEach((b) => b.classList.toggle('ativo', b.dataset.secao === nome));
    const target = document.getElementById(`secao-${nome}`);
    if (target) target.classList.add('ativo');
  }

  document.addEventListener('click', (ev) => {
    const trigger = ev.target.closest('[data-secao]');
    if (trigger) {
      ev.preventDefault();
      ativarSecao(trigger.dataset.secao);
    }
  });

  document.getElementById('modalPortalFechar').addEventListener('click', closeModal);
  document.getElementById('modalPortal').addEventListener('click', (ev) => {
    if (ev.target.id === 'modalPortal') closeModal();
  });

  document.getElementById('filtroTexto').addEventListener('input', renderCatalogo);
  document.getElementById('filtroCategoria').addEventListener('change', renderCatalogo);
  document.getElementById('filtroEstado').addEventListener('change', renderCatalogo);

  document.getElementById('btnReconhecerAlerta').addEventListener('click', async () => {
    try {
      await PortalApi.post('/auth/alerts/ack', {});
      state.alerts = [];
      updateHeader();
    } catch (err) {
      toast(err.message, 'erro');
    }
  });

  document.getElementById('anoAtual').textContent = new Date().getFullYear();

  const params = new URLSearchParams(window.location.search);
  const resetToken = params.get('reset_token');

  refreshSessionAndUserData().then(() => {
    if (resetToken) {
      openAuthModal('reset', resetToken);
    }
  });
})();
