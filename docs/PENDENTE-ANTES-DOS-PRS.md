# Pendente antes dos PRs (escrito em 2026-11-29)

Para a próxima sessão na máquina com `.env.local` e `login.txt` (`C:\dev\izcool-system`). A sessão que fez este
trabalho rodou noutra máquina, sem banco de teste: lá só passaram `npm run verify` e as revisões do Opus (código e
segurança). **Nada abaixo rodou contra um banco ainda.** Apague este arquivo no PR que fechar a lista.

> **Atenção, próximo agente:** **nenhum teste de banco de dados foi feito** nesta rodada: nem migrations, nem
> `test:integration`, nem build, nem tela aberta no navegador. Tudo das seções 2 a 4 é obrigatório antes do PR.

## 0. Ferramentas a instalar nesta máquina (ficaram só na outra)

Instaladas no nível do usuário, por isso não vieram com o repositório:

```bash
# agent-browser: navegador para o agente testar as telas (Vercel Labs)
npm install -g agent-browser
setx AGENT_BROWSER_ARGS "--incognito"     # sempre janela anônima; abra um terminal novo depois
npx skills add vercel-labs/agent-browser --global --yes
agent-browser doctor --offline --quick

# security-audit: skill de busca de vulnerabilidades (Cloudflare)
git clone --depth 1 https://github.com/cloudflare/security-audit-skill "$TEMP/sas"
cp -r "$TEMP/sas/skills/security-audit" "$HOME/.claude/skills/"
```

Regras do dono para o agent-browser: **usa o Chrome instalado, sempre em janela anônima**; nunca `--profile`,
`--auto-connect` nem janela normal sem perguntar antes (o dono tem perfis pessoais no Chrome). Não fixe o caminho do
Chromium do Playwright: a pasta `chromium-NNNN` muda a cada atualização. Abra com `--headed` quando o dono quiser
acompanhar a tela.

## 1. O que está esperando PR

Duas branches no GitHub, sem PR, **empilhadas**: `feat/member-notifications` contém tudo de `feat/dependents` e
mais a caixa de notificações. Commits que não estão em `main`, nesta ordem:

| Commit | O que é | Migrations |
|---|---|---|
| `56244a4` | Histórico de pausas das parcerias (D142) e tipo do cliente Escola/Empresa (D143) | `20261129000100_partnership_status_history.sql`, `20261129000200_client_kind.sql` |
| `53d5ca2` | `/escola/estatisticas` e `/parceiro/estatisticas`, textos do site para escolas e empresas | — |
| `4a611f4` | Dependentes (D144), fichas e estatísticas de dependentes, correções da revisão | `20261130000100_dependents_request.sql`, `20261130000200_dependents_profile.sql` |
| (docs) | Esta lista | — |
| **só em `feat/member-notifications`** | Caixa de notificações do membro e avisos da escola (D145), com as correções da revisão | `20261201000100_notifications.sql` |

A branch `feat/client-statistics` (só os dois primeiros commits) existe apenas na outra máquina; não foi enviada.
**Sugestão:** dois PRs em sequência: primeiro `feat/dependents` (D142–D144), depois `feat/member-notifications`
(D145, que depois do merge do primeiro mostra só o próprio diff). Ou um PR só a partir de `feat/member-notifications` (ou peça ao Claude para criar e enviar `feat/client-statistics` e
abrir dois PRs empilhados). O dono decide; o Claude nunca faz merge.

## 2. Preparar

```bash
git fetch origin && git switch feat/member-notifications   # tem tudo; teste as duas rodadas juntas
npm ci
npm run db:status        # confira quais das 5 migrations acima faltam no banco de TESTE
npm run db:migrate       # aplica as que faltam (só no TESTE)
npm run verify
npm run test:integration # inclui tests/integration/dependents.test.ts, novo e nunca rodado
npm run build
```

Se um teste de integração falhar, corrija antes de olhar telas. Testes novos que nunca rodaram:
`dependents.test.ts` e `notifications.test.ts` (inteiros) e as asserções novas de `admin-statistics.test.ts` (supõem que o mundo de teste
tem um só membro com os 3 usos; se algum uso tiver `member_id` nulo, afrouxe a asserção).

## 3. Conferir no banco (pontos que só a execução confirma)

Da busca de segurança e da revisão do Opus:

1. Uma sessão de `school_admin` **não** consegue `update app.school_settings set dependents_enabled = true`
   (o gatilho de guarda tem de recusar com 42501). Só o super admin liga.
2. Dentro de `withSystemTransaction`, `auth.uid()` resolve para quem age: um funcionário cuja própria carteirinha é
   o titular tenta aprovar o pedido e recebe `own_household` (D99). O gatilho `dependent_links_decide` também recusa.
3. `app.my_session_context` recriado mantém `account`, `roles`, `cards`, `guardians` iguais e só acrescenta
   `dependents` (menor aprovado do próprio titular; nunca adulto, pendente, removido ou de outro titular) e
   `holder_kind`.
4. A sessão não consegue mais `update` em `app.dependent_links` (grant revogado, política removida).
5. Outro titular pedindo o CPF de um dependente removido de outra família recebe **cadastro novo**: o histórico
   antigo não aparece em `/carteirinha/historico` do novo titular. O cadastro antigo fica cancelado, sem e-mail nem
   login, com o `cpf_digest` trocado por um valor aleatório.

6. **D145:** a decisão de foto feita pela sessão da escola grava o aviso (o gatilho é `security definer`); o aviso
   chega ao dono da carteirinha e ao responsável/titular do menor, sem repetir; a sessão não insere nem altera
   `app.notifications`; `//evil.com` é recusado no `deep_link`; `send_school_notice` recusa secretaria, rede, super
   admin e outra escola, e o quarto aviso em 7 dias. Suítes antigas que suspendem carteirinha ou passam pelo fluxo de
   foto e contam linhas de `app.notifications` podem ver linhas a mais por causa dos gatilhos.

## 4. Telas (agent-browser + skill `browser-check`, 390 px e 1280 px, olhar os prints)

Use o **agent-browser** (`agent-browser skills get core` antes do primeiro uso) para navegar e testar os fluxos
clicando, com `--headed` se o dono quiser ver, e o `browser-check` para os prints nas duas larguras.

Antes: no admin, ligar **"Liberar dependentes"** numa escola de teste (começa desligado) e, para testar Empresa,
mudar o tipo de uma escola de teste para Empresa (D143) e voltar depois.

| Quem (`--as`) | Telas |
|---|---|
| `admin` | `/admin/escolas/<id>` (estado dos dependentes), `/admin/escolas/<id>/editar` (chave "Liberar dependentes", com motivo) |
| `aluno` | `/carteirinha/dependentes`: vagas grátis, pagas "EM BREVE", pedido de menor e de adulto (e-mail), aviso da trava da vaga, botão do WhatsApp, retirar pedido, remover aprovado; com a chave desligada a lista continua e só o pedido some. Depois de aprovado o menor: "Carteirinha de <nome>" na troca de perfil, carteirinha, benefícios e histórico |
| `coordenacao` e `secretaria` | `/escola/dependentes` (fila, aprovar, recusar com motivo), `/escola/dependentes/<id>` (titular com link, desde, vaga grátis/paga, trava até, Reativar, Enviar convite de acesso), ficha de aluno e de funcionário (cartão de uso e economia, cartão Dependentes), `/escola` (fila "Dependentes para aprovar"), `/escola/estatisticas` (bloco de dependentes) |
| `loja` | `/parceiro/estatisticas`; no balcão, dependente de funcionário só usa ofertas `todos` e `funcionarios`, de aluno `todos` e `alunos` |
| `aluno` (D145) | `/carteirinha/notificacoes`: lista, marcar uma e todas como lidas, paginação; **sino com o número no alto em 390 px** (a barra de baixo não pode ganhar aba nova); nome da escola quando há avisos de mais de uma |
| `coordenacao` (D145) | `/escola/avisos`: escolher público, ver quantos recebem, enviar, lista dos enviados, quarto aviso da semana recusado. `secretaria`: só a lista |
| `rede`, `multi` | abrir a área de cada um e conferir que nada quebrou |

Fluxos de ponta a ponta que valem a pena fazer à mão: aprovar adulto → chega o convite (outbox) → aceitar → a
carteirinha aparece no login dele; suspender o titular → dependente suspenso → reativar o titular → o dependente
**continua suspenso** até a escola clicar Reativar; dependente menor que faz 18 → some da troca de perfil → a escola
envia o convite pela ficha.

Os registros criados só para testar (pedidos, dependentes, contas de convite) saem depois pela skill `test-data`.

## 5. Antes de abrir o PR

- Revisão de acessibilidade (`design:accessibility-review`) nas telas novas.
- Busca de segurança com a skill **`security-audit`** (modo de orientação, focada no diff da branch) e
  `security-review`, além do `code-review`. A revisão feita na outra máquina não achou nada crítico; repita depois
  das correções que os testes trouxerem.
- Pendência conhecida, sem bloqueio: a fila não marca de antemão o pedido cujo e-mail é o do próprio funcionário que
  aprova (a aprovação já recusa no clique).
- Perguntar ao dono antes de enviar a branch e abrir o PR; depois do CI, mandar o link. Produção continua parada
  (D137–D144 não vão para `producao` sem o dono mandar).

## 6. Lembretes do dono que continuam valendo

- Editar a demonstração do D122 (fotos, logos, balcão de ponta a ponta).
- Semana DevOps: backup diário no R2 e verificação depois de cada publicação; `/api/health`, Sentry e PostHog sem
  dado pessoal; marca v1.1 e o Zeca.
