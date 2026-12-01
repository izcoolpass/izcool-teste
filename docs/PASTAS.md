# Organização das pastas

Árvore do repositório até o 3º nível (estado de 2026-11-30, `main` em `0409caa`). Neste computador o
clone fica em `D:\dev\izcool-teste`; no outro, em `C:\dev\izcool-system`. O conteúdo é o mesmo: o que
importa é o caminho dentro do repositório. Regras das camadas: seção Architecture do
[../CLAUDE.md](../CLAUDE.md).

```
.claude/skills/        skills do projeto: browser-check, new-migration, new-screen, ship-round, test-data
.github/workflows/     CI (typecheck, lint, unit, build, integração, e2e, performance, secret scan)
SPECKS/                auditorias e plano da reconstrução v3 (histórico)
db/schema/             espelho Drizzle do SQL (schema `app`), conferido pelo teste de drift
docs/                  documentos (mapa em README.md)
  design-system/       manual visual e guia para IA
public/
  brand/               logos da marca
  icons/default/       ícones padrão do app
scripts/               migrações, chaves (gen-keys.mjs), super admin, demo, browser check
  claude-hooks/        hook que bloqueia comandos proibidos
  lib/                 alvos de banco (teste, demo, produção) e senha de produção
src/
  app/                 rotas e adaptadores finos, sem regra de negócio
    (areas)/           áreas logadas: admin, escola, parceiro, rede, carteirinha (membro)
    (auth)/            login, convite, ativação, senha, verificação, escolher perfil, conta
    _fonts/ _shell/    fontes e casca comum das áreas (layout, menus, notificações)
    api/               route handlers (cron, fotos, logos, health, brand-icon)
    balcao/            tela do balconista
    site/ termos/      site público e termos
    acesso-negado/ manutencao/ muitas-tentativas/   páginas de estado
    design-system/ favicon.ico/ sentry-tunnel/      vitrine de componentes, ícone, túnel do Sentry
  modules/             um módulo por domínio: domain/ application/ infrastructure/ ui/ index.ts
    billing brand counter dependents feedback guardianship history identity membership
    mfa notifications offers partners privacy security site statistics support tenancy
  shared/              config/ domain/ infrastructure/ kernel/ ui/
supabase/
  migrations/          SQL das migrações (fonte de verdade; nunca editar uma aplicada)
  templates/           templates de e-mail do Supabase Auth
tests/
  unit/                testes de unidade, uma pasta por módulo
  integration/         testes contra o banco de TESTE (support/ tem os auxiliares)
  e2e/                 Playwright
  setup/               preparação dos testes
```

## Fora do Git

`login.txt`, `.env.local`, `docs/juridico/`, `node_modules/`, `.next/` e `.codegraph/` ficam só na
máquina e não vão pelo `git pull`.
