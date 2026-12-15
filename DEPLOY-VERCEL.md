# Publicar na Vercel — Biblioteca CEPIM

Esta é uma aplicação estática. Não requer Node.js, npm, React, Vite, Lovable ou comando de build.

## Configuração do projeto na Vercel

- Framework Preset: **Other**
- Root Directory: `.` (raiz do repositório)
- Build Command: deixar vazio / desativado
- Output Directory: `.`
- Install Command: deixar vazio / desativado

O ficheiro `index.html` deve ficar na raiz do projeto, acompanhado das pastas `css/` e `js/`.

Se o domínio continuar a mostrar a página de erro anterior, confirme que o projeto Vercel está ligado ao repositório atualizado e que o último deployment foi criado a partir dos ficheiros desta versão estática. O estado Ready, por si só, apenas indica que o deployment foi concluído; não garante que o conteúdo publicado seja o pretendido.
