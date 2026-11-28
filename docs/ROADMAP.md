# Roadmap — o que está pronto, o que falta para o piloto e o que vem depois

Atualizado em 2026-11-28. Este arquivo substitui o "plano de implementação" que o código e o
`CLAUDE.md` citavam como "plan §N" / "plan Phase N" e que nunca esteve no repositório. As regras de
cada entrega estão em [DECISIONS.md](DECISIONS.md); a arquitetura, em
[SPECKS/REBUILD-BLUEPRINT.md](../SPECKS/REBUILD-BLUEPRINT.md) §3.

**Meta atual:** piloto com uma escola de verdade, em produção, com o circuito principal:
escola cadastra → aluno ativa e envia foto → loja cria benefício → balcão valida → histórico.

## Fases

| Fase | Entrega | Decisões | Situação |
| --- | --- | --- | --- |
| 1–2 | Base: schema `app`, RLS, grants, funções travadas, CI | D61–D63, D75–D78 | Pronta |
| 3 | Contas, perfis, login, convite, ativação por código, mapa de rotas | D64, D71, D79–D82 | Pronta |
| 4 | Super admin: escolas, convite do coordenador pelo outbox | D83 | Pronta |
| 5 | Cadastro de alunos e funcionários, importação CSV, códigos de ativação, pedidos de correção | D87, D88 | Pronta |
| 6 | Foto e moderação, carteirinha, configurações da escola, PWA, carteirinha salva | D89–D93 | Pronta |
| — | Painel da rede, partições anuais, auditoria de segurança, retenção LGPD | D94–D101 | Pronta |
| 7a | Rede de parceiros: a escola convida, a loja se completa | D102 | Pronta |
| 7b | Ofertas (4 tipos), aprovação com motivo, catálogo do membro | D103 | Pronta |
| 8 | Balcão: turno por PIN, veredito, confirmar, cortesia, cancelar | D104 | Pronta |
| 9 | Históricos: "você já economizou" do membro; histórico da loja com CSV | D105 | Pronta |
| 10 | Ajustes de layout vindos do protótipo | D110 | Pronta |

## O que falta para o piloto (início em 22/11, 50 alunos)

Domínio `izcool.com.br`; o sistema fica em `https://app.izcool.com.br`. O passo a passo está em
[PILOTO.md](PILOTO.md); a operação do dia a dia, em [OPERACAO.md](OPERACAO.md).

0. **Feito (D112):** contas e repositórios novos na `izcoolpass` (GitHub `izcool-teste` e `izcool`, Vercel, Supabase de produção e demo); código já fora do OneDrive, em `C:\dev\izcool-system`. Falta o dono criar o projeto Vercel `izcool-teste` (PILOTO §10).
1. **Dono:** DNS na Cloudflare, encaminhamento de `contato@`, domínio no Resend (PILOTO §3).
2. **Dono:** `.env.producao` em `C:\dev\izcool-secrets\` (fora do OneDrive) e no
   Bitwarden (PILOTO §4).
3. **Dono:** Supabase `izcool-live` (conta `izcoolpass`, São Paulo) configurado (PILOTO §5) e migrations rodadas (PILOTO §7).
4. **Assistente prepara, dono digita o push:** primeiro envio do `main` para o `izcool` com `git push producao main` (PILOTO §8). O `main` foi
   conferida em 2026-11-20: typecheck, lint, fronteiras, 635 testes de unidade e build.
5. **Dono:** projeto Vercel `izcool` de produção com os domínios (PILOTO §6), primeiro super admin (§9),
   monitor do UptimeRobot em `/login`.
6. Cadastro do piloto e roteiro de aceite (PILOTO §11 e §12, [ACEITE.md](ACEITE.md)).

### Teste primeiro, produção depois (desde 2026-11-21)

Produção já tem dados do piloto. Nenhum ajuste é testado lá: toda correção passa primeiro pelo
`izcool-teste` (Supabase `izcool-teste` + site de testes da Vercel), é conferida de ponta a ponta e só
então vai para produção (migrations com `--production` e `git push producao main`, os dois pelo dono).
O banco de teste foi zerado em 2026-11-21 (migrations do zero, só um super admin).

Rodada de 2026-11-21 (em produção desde 2026-11-22):
- D113 corrigir o e-mail da coordenação antes da ativação;
- convite não se repete (reenvio cancela os pendentes; conta ativa não recebe convite);
- link dos termos em `/convite` clicável;
- D114 Gmail com e sem ponto é a mesma conta;
- D115 a pessoa troca o próprio e-mail (1 vez a cada 30 dias).

Rodada de 2026-11-22 (em produção desde 2026-11-22): ferramentas do super admin.
- D116 troca assistida de e-mail para quem perdeu o acesso;
- D117 `/admin/contas`: busca, detalhe e ações de suporte (nova senha, sessões, e-mail, suspender, convite, desbloqueio);
- D118 `/admin/seguranca` e `/admin/auditoria`, e avisos por e-mail (`RESEND_API_KEY`, `ALERT_EMAIL_TO` na Vercel).

Publicado em 2026-11-22 (`git push producao main`, 7 migrations em produção): D113 a D121, com
`admin.izcool.com.br` (sessão própria e verificação em duas etapas), os ajustes de e-mail do Supabase e a
demonstração em `demo.izcool.com.br` (reset às 3h no repositório `izcool`).

Mergeado em 2026-11-28 (PR #28, sem migração nova): D137 e D138, validade obrigatória para aluno (cadastro,
edição e planilha; sugestão 31/12).

Próximo (D122): a demonstração com fotos e logos e o balcão de ponta a ponta (PIN e CPFs de teste).
Depois do piloto: o PR #4 do Dependabot (postgres 4), testado primeiro no `izcool-teste`.

Riscos aceitos no fim de semana do piloto: ainda sem backup automático (o cadastro pode ser
reimportado do CSV), erros guardados só 1 hora pela Vercel, uma única pessoa com acesso às contas.
Revisão jurídica dos textos legais (D43) depois do piloto.

Rodada de 2026-11-23 (D125, D126): e-mail de suporte `contato@izcool.com.br`; textos legais editados no admin
(versões agendadas, novo aceite, contratos da escola e do parceiro), indicador da cadeia de auditoria e filtros
recolhíveis em Segurança e Auditoria. Produção precisa da migração `20261123000100` antes do código.

Rodada de 2026-11-23, PR A (D127–D129): menu do admin em seções, pasta `docs/stitch/` removida, edição de
alunos e funcionários pela escola e pelo super admin com quadro de alterações, data de nascimento nos pedidos de
correção, importação que conserta e-mails e CPFs estragados pelo Excel e prévia legível. Produção precisa da
migração `20261123000300` antes do código. Em 2026-11-23, no banco de TESTE, a cadeia de auditoria acusava quebra no registro 121: era uma sobra de teste
depois de o banco ser zerado, sem ponto de partida. Foi registrada uma âncora no 121 (mesmo mecanismo da retenção),
e o teste da cadeia voltou a passar. Resta o teste `legal-documents`, que depende de uma versão publicada no admin
de teste.

Rodada de 2026-11-23, PR B (D130–D133): textos e imagens do site no admin, ícones por endereço (app, admin, site,
teste), planos e valores (chave "mostrar preços no site" desligada), Financeiro com estimativa pelo preço de tabela,
edição de escolas e parceiros pelo admin com motivo e quadro de alterações. Produção precisa das migrações
`20261123000400`, `20261123000500` e `20261123000600` antes do código.

Rodada de 2026-11-24, PR C (D134): responsável (até 2 por aluno, ligado pela escola, convite ou ativação na hora,
abre a carteirinha do filho, envia foto e pede correção, acesso até os 18 anos). Produção precisa da migração
`20261124000100` antes do código.

Rodada de 2026-11-24, PR D (D135, D136): responsáveis nas colunas do CSV de alunos (irmãos sob um login, um aviso
ou convite por pessoa), pedido "sou responsável por um aluno" em Minha conta com decisão da escola em Solicitações,
textos da carteirinha falando do filho para o responsável, menus da escola, da loja e da carteirinha em seções,
coluna larga em escola, rede e loja e tabelas sem quebra em códigos, CPF e números. Produção precisa da migração
`20261124000200` antes do código.

Em seguida (2026-11-23): avisos de erro com "Ver detalhes / Ocultar detalhes" (o que aconteceu, o que fazer e os
códigos para o suporte) em formulários e telas de erro; cadeia de auditoria explicada; subtextos de tabela em uma linha.

## Semana seguinte ao piloto (DevOps)

1. **Backup diário no R2** e verificação depois de cada publicação: `.github/workflows/backup.yml` e
   `post-deploy.yml`; configuração em [OPERACAO.md](OPERACAO.md) §2 e §4.
2. **Saúde e observabilidade:** `/api/health`, Sentry e PostHog sem dado pessoal (D111).
3. **Feito (D119, D120):** `admin.izcool.com.br` com sessão própria e verificação em duas etapas.
4. **Feito (D121):** demo para o comercial em `demo.izcool.com.br`, no ar desde 2026-11-22.
5. **Marca v1.1 e o Zeca:** primeiro no protótipo, depois no app e na página de apresentação.
6. **Feito no código (D124), falta ligar:** o site de apresentação (home, alunos, escolas, lojas, segurança, contato) está
   no repositório; para abrir em `izcool.com.br` o dono adiciona o domínio na Vercel e define `MARKETING_SITE_URL`
   (passo a passo em [SUBDOMINIOS.md](SUBDOMINIOS.md) §2b).

## Próximos passos (lista do dono, 2026-11-28)

**Agora**
1. Publicar em produção o código do PR #28 (D137, D138): o dono roda `git push producao main`. Todas as
   migrations do repositório (até `20261124000200`) já estão em produção (conferido pelo dono em 2026-11-28), e
   o PR #28 não traz migração nova.
2. **Dono:** SMTP próprio no Supabase (sem ele o e-mail de ativação não chega a alunos e lojas), projeto Vercel
   `izcool-teste` (PILOTO §10) e domínio do site `izcool.com.br` (SUBDOMINIOS §2b).
3. D122: a demonstração com fotos e logos e o balcão de ponta a ponta.
4. Dependabot: PRs #29 (pacotes menores), #30 (CLI do Supabase 3) e #31 (posthog-node 6), testados primeiro no
   `izcool-teste`.

**Semana DevOps** (detalhes na seção acima)
5. Backup diário no R2 e verificação depois de cada publicação.
6. `/api/health`, Sentry e PostHog sem dado pessoal.
7. Marca v1.1 e o Zeca.

**Próximas funções, nesta ordem** (as três primeiras estão descritas em [BACKLOG.md](BACKLOG.md), seção
"Próximas evoluções")
8. **Feito (D139, PR #33):** **Balcão do balconista:** link da loja com código aleatório e código pessoal de cada balconista, sem acesso ao
   painel do dono.
9. **Feito (D140, PR #34):** **Aluno em duas escolas:** benefícios das duas escolas numa lista só, e o atendente escolhe a carteirinha no balcão.
10. **Estatísticas:** super admin feito no código (D141, branch `feat/statistics`); depois loja, escola e rede.
10b. **Histórico de pausas das parcerias com BI** (D142) e, em seguida, **nomenclatura neutra por tipo de cliente** (Escola ou Empresa), ver [BACKLOG.md](BACKLOG.md) itens 4 e 5.
11. Dependentes: o aluno pede, a escola aprova (as tabelas e as regras do banco já existem).
12. Caixa de notificações do membro.
13. Tela para criar rede e administrador de rede (hoje só o seed de testes cria; ver PILOTO.md §9).

**Sugestões do assistente:** revisão jurídica dos textos legais (D43); uma segunda pessoa com acesso às contas;
teste automático do balcão de ponta a ponta no Playwright; a escola ver quais lojas os alunos mais usam
(argumento de venda para renovar a parceria).

O restante está em [BACKLOG.md](BACKLOG.md), com as portas já prontas no código (D73): MFA, Upstash,
Turnstile, API do Resend, cobrança (Asaas), push, modo offline do balcão, impersonação, módulos por escola,
vitrine pública, dono da loja cancela registro de qualquer atendente, os outros tipos de promoção e o PR #4 do
Dependabot (postgres 4), testado primeiro no `izcool-teste`.
