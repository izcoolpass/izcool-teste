# izcool pass

Carteirinha digital de estudante white-label + rede de descontos verificada, vendida como SaaS para
escolas. Sem QR code: o balcão valida por CPF ou código do membro e o atendente confere a foto (D01).

- **Mapa de todos os documentos:** [docs/README.md](docs/README.md).
- **Por que esta pasta existe:** reconstrução (v3) a partir das auditorias em [`SPECKS/`](SPECKS/).
- **Regras para quem programa (humano ou IA):** [CLAUDE.md](CLAUDE.md) e [AGENTS.md](AGENTS.md).
- **Glossário:** [CONTEXT.md](CONTEXT.md).
- **Produto e decisões:** [docs/PRD.md](docs/PRD.md), [docs/DECISIONS.md](docs/DECISIONS.md).
- **O que falta e em que ordem:** [docs/ROADMAP.md](docs/ROADMAP.md) e [docs/BACKLOG.md](docs/BACKLOG.md).
- **Colocar no ar:** [docs/PILOTO.md](docs/PILOTO.md), [docs/ACEITE.md](docs/ACEITE.md) e [docs/SUBDOMINIOS.md](docs/SUBDOMINIOS.md).
- **Operar e proteger:** [docs/OPERACAO.md](docs/OPERACAO.md) e [docs/SEGURANCA.md](docs/SEGURANCA.md).
- **Design:** [docs/design-system/](docs/design-system/).

## Rodando localmente

Requisitos: Node ≥ 20.9, e um Supabase (local via Docker Desktop, ou um projeto de **testes** na nuvem).

```bash
npm install                          # o projeto mora em C:\dev\izcool-system, fora do OneDrive
# .env.local: peça o .env.example ao dono (não fica no Git); segredos: node scripts/gen-keys.mjs
npm run dev
```

### Banco e usuários de teste

```bash
npm run db:migrate         # aplica supabase/migrations (recusa qualquer banco fora de ALLOWED_TEST_PROJECT_REFS)
npm run db:seed            # um login por papel + um código de ativação; senhas novas a cada execução
npm run db:seed-volume     # opcional: "Colégio Volume" com 3.000 alunos, para medir telas grandes
```

### Supabase Auth (painel do projeto de testes)

1. **Authentication → URL Configuration:** Site URL = URL do app (ex.: `http://localhost:3000`);
   Redirect URLs inclui `<URL do app>/**`.
2. **Authentication → Email Templates:** cole `supabase/templates/invite.html` (Invite user),
   `reset_password.html` (Reset password) e `magic_link.html` (Magic link). Todos levam a `/auth/confirm`.
3. **Authentication → SMTP:** sem SMTP próprio o Supabase só envia para e-mails da equipe do projeto
   (ver docs/BACKLOG.md). Login com senha e o seed funcionam sem e-mail.

## Qualidade

```bash
npm run verify             # typecheck, lint, fronteiras entre camadas, testes unitários
npm run test:integration   # precisa de banco local ou de testes (nunca produção)
npm run test:e2e           # Playwright (o CI roda em todo PR, com Supabase temporário)
npm run build && npm run perf   # tempo e idas ao banco por página (o CI publica a tabela em cada PR)
```

Fora de produção, o app registra uma linha `db trips` por página com quantas vezes esperou o banco.
