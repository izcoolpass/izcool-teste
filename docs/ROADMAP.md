# Roadmap — o que está pronto, o que falta para o piloto e o que vem depois

Atualizado em 2026-12-16. Este arquivo substitui o "plano de implementação" que o código e o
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

## Próximos passos (lista do dono, atualizada em 2026-12-16)

**Agora**
1. Produção espera a ordem do dono: D137 a D181 ainda não foram publicadas, e **a validação do dono está em
   andamento** (2026-12-16). Pelo D158, primeiro o dono valida no site de testes
   ([VALIDACAO-D137-D157.md](VALIDACAO-D137-D157.md)); só depois o envio. Produção tem as migrações até
   `20261124000200`; antes do código ela precisa das 40 seguintes, de `20261128000100` (D139) a
   `20261217000200` (D175), na ordem dos nomes. Chaves novas na Vercel de produção: `VAPID_*` (D150) e
   `RESEND_API_KEY` (D148). **Importante, depois do envio:** tornar definitivos os links antigos da D171, com a
   produção estável ([BACKLOG.md](BACKLOG.md)).
   **Lembrete para o resumo do envio (o assistente repete ao dono junto do `git push producao main`):** criar o
   monitor do UptimeRobot para `/api/health/jobs` só **depois** do envio; antes, ele dá alarme falso
   ([OPERACAO.md](OPERACAO.md) §4, passo 8).
   **Feito no código (D174):** coleta das métricas por dia e a escolha de quem vê o quê. Migração `20261217000100` aplicada no TESTE;
   **produção ainda não**. **Próximas etapas:** os gráficos, em 4 PRs ([BACKLOG.md](BACKLOG.md), "Métricas: gráficos e histórico").
   **Feito no código (D175):** quem já tem conta aceita o convite antes de administrar. Migração `20261217000200` aplicada no TESTE;
   **produção ainda não**. **D176**, sem migração: e-mail de login na ficha do membro e
   "Dados incompletos". **D177**, sem migração: cancelar a foto, prévia de 10 minutos e erros no lugar certo. **D178**, com duas migrações (só no teste): o balcão diz por que falta a foto e avisa a pessoa e a instituição. **D179**, sem migração: quem é a única pessoa responsável lê isso antes de pedir o encerramento. **D180**, com uma migração (só no teste): novas regras para pedir a liberação de vaga de dependente. **D181**, com duas migrações (só no teste): redes com mais informações e avisos que cada pessoa liga e desliga. As notas 1 a 7 estão feitas da validação de 17/12, um PR cada ([BACKLOG.md](BACKLOG.md), "Notas da validação").
2. **Feito pelo dono:** SMTP próprio no Supabase, projeto Vercel `izcool-teste` e domínio do site.
3. **Lembrar o dono depois:** D122, a demonstração com fotos e logos e o balcão de ponta a ponta.
4. Dependabot: o dono fechou os PRs #29, #30 e #31 no `izcool-teste`. O Dependabot abre de novo quando sair
   uma versão mais nova; o PR #4 (postgres 4) segue para depois do piloto.

**Semana DevOps** (detalhes na seção acima; lembrar o dono depois)
5. Backup diário no R2 e verificação depois de cada publicação.
6. `/api/health`, Sentry e PostHog sem dado pessoal.
7. Marca v1.1 e o Zeca.

> **2026-11-29:** as 5 migrations de D142–D145 estão no banco de TESTE; testes de integração, build, browser check
> (390 e 1280 px), revisão de acessibilidade, `code-review` e `security-review` feitos. PRs: `feat/dependents`
> (D142–D144) primeiro, depois `feat/member-notifications` (D145).

**Próximas funções, nesta ordem** (descritas em [BACKLOG.md](BACKLOG.md), seção "Próximas evoluções")
8. **Feito:** balcão do balconista (D139, PR #33), aluno em duas escolas (D140, PR #34) e estatísticas do super
   admin (D141, PR #35). **Feito no código (branch `feat/client-statistics`):** `/escola/estatisticas` (carteirinhas,
   uso e economia, lojas e ofertas mais usadas) e `/parceiro/estatisticas` (uso e economia, instituições, ofertas e
   atendentes mais usados, dias e horários de movimento), só números somados. A rede já tinha os números por
   unidade (D94–D96). O site fala com escolas e empresas (D143).
9. **Feito no código (D142):** histórico de pausas das parcerias, com o bloco "Pausas das parcerias" nas estatísticas.
10. **Feito no código (D143):** tipo do cliente, Escola ou Empresa, com as palavras de cada tipo nas telas.
11. **Feito (D144, PR de `feat/dependents`):** Dependentes: o aluno ou colaborador pede, a escola ou o RH aprova, e a escola ou o RH escolhe se libera
    dependentes (as tabelas e as regras do banco já existem).
12. **Feito (D145, PR de `feat/member-notifications`, depois do PR de dependentes):** caixa de notificações do membro
    e avisos da escola.
13. **Feito (D146):** a super admin cria redes e administradoras de rede em `/admin/redes` (criar, renomear, unidades, adicionar, remover, reenviar convite, corrigir e-mail).

14. **Feito no código (branch `docs/prd-v1-1`):** [PRD.md](PRD.md) v1.1, com a situação de cada seção, as rotas reais e o
    que falta para cumprir a v1.0 (§0); D110–D146 voltaram para o log do DECISIONS.md (estavam na tabela "a revisitar").
    E2E de dependentes (o titular pede, a coordenação aprova, o aviso chega), com o login de teste próprio
    `seed-titular`. Correção: "Pedido enviado" e o botão do WhatsApp (D38) sumiam quando o pedido ocupava a última vaga.
15. **Feito no código (D147, D148):** o dono da loja cancela qualquer uso da loja em até 24 h pelo Histórico; a pessoa
    exclui a própria conta em "Minha conta" com um código no e-mail (precisa do `RESEND_API_KEY` para o e-mail sair).
    Migrações `20261202000100`–`0400` aplicadas no TESTE; **produção ainda não**.

16. **Feito (D149–D153, branch `feat/data-push-offers`):** os 5 tipos de oferta, push com teto semanal, bloco
    Negócio e health score do super admin, NPS de 1 toque e relatório mensal em PDF. Em 2026-11-30, na máquina com o
    banco: migrações `20261203000100`–`0600` aplicadas no TESTE (a `0600` traz as correções da revisão do Opus:
    reconquista com a mesma regra do balcão e 3 dias de folga, NPS sem ligação com a pessoa, pergunta de NPS que nunca
    derruba o uso, relatório avisado nos dias 1 a 3, aparelho compartilhado passa o push para quem entrou);
    `verify`, 571 testes de integração, build e browser check (390 e 1280 px) feitos. **Produção ainda não.**
    Chaves novas: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`node scripts/gen-keys.mjs --vapid`, que imprime só essas três) no
    `.env.local` e na Vercel; sem elas o push fica desligado e o resto funciona. Push só funciona no build de
    produção (o service worker não registra no `npm run dev`).
17. **Feito (D154, PR #46):** verificação em duas etapas opcional em "Minha conta" da
    coordenação, da rede e da loja, com um guia antes de ativar (como funciona e quais apps instalar). Sem migração.
18. **Feito (D155, PR #49), PR 1 de 2:** `/admin/avisos` (Sistema e Comunicado para
    todos, escolas, rede, loja, papel ou uma conta, com alcance antes de enviar), pausa do push por tipo ou geral, teto
    máximo da plataforma, teto por escola com trava, caixa de avisos com sino para coordenação, rede e loja, push no aviso
    da escola (1 por semana) e os contadores de cada envio (entregues, exibidos, clicados, lidos). Migrações
    `20261204000100`–`0400` aplicadas no TESTE; **produção ainda não**. Falta conferir num celular de verdade no site de
    testes.
19. **Feito (D155 PR 2, PR #50):** bloco "Push e avisos" em `/admin/estatisticas`
    (aparelhos, contas com aparelho, promoções desligadas, envios por tipo, entregues, exibidos, clicados, lidos, as 10
    instituições com mais push), o mesmo bloco da escola em `/escola/estatisticas` e o alcance das ofertas da loja.
    Migração `20261205000100` (índice) aplicada no TESTE; **produção ainda não**.
20. **Feito (D156, PR #51):** modo offline do balcão com lista mínima (resumo do
    código, primeiro nome, tipo e validade; nunca CPF, nome completo ou foto), ligado por loja pelo super admin, até 24 h
    e 50 pendentes dentro do turno, sincronização assinada pelo turno (aparelho, atendente, emissão e fim do turno), as
    mesmas regras do balcão (limites contados no dia do uso e no de hoje), consultas contadas no limite anti-varredura e
    um aviso-resumo por escola para os recusados. Migrações `20261206000050`–`0200` aplicadas no TESTE; **produção ainda
    não**. Falta o teste de ponta a ponta num celular no site de testes (ligar o modo, abrir o turno, modo avião,
    registrar, voltar a internet).
21. **Feito no código (D157, branch `feat/impersonation`), PR 1 de N:** modo suporte só leitura. Em `/admin/contas/[id]`,
    "Ver como esta pessoa" (perfil, motivo, senha da admin) abre por 30 minutos o que a pessoa vê, com faixa vermelha e
    Encerrar; nada grava em nome dela (proxy, guard e transação só leitura no banco), cada página vista vai para a
    auditoria e cada tentativa de ação vira evento de segurança. Migração `20261207000100` aplicada no TESTE; **produção
    ainda não**. Vem depois do modo offline (#51): as duas migrações
    reescrevem `lock_down_functions()` e a de D157 mantém a função do D156. Próximos PRs: liberar ações uma a uma, marcadas na
    auditoria com a impersonação. Falta conferir no `admin-teste` com a verificação em duas etapas.
22. **Rodada de validação de 2026-12-15 (ordem aprovada pelo dono), um PR por assunto:** (1) correções: dependentes,
    formulários que apagavam o que foi digitado, PIN (D162), e-mail de encerramento, Atendentes; (2) Encerramentos (D163,
    `/admin/encerramentos`); (3) erros curtos com
    "Mais informações" e envio ao suporte, e toasts (D164); (4) balcão: cartões de oferta com o tipo e a página Parcerias (D166);
    (5) formulário de oferta: data e hora no design system e "Quem pode usar" com caixas de seleção (D167); (6) admin: filtros,
    abas da instituição e botão de atualizar (D168); (7) Mostrar PIN (D169); (8) fotos pelo celular (D170);
    (9) endereços das páginas, Membros e Moderação (D171); (10) número de versão e novidades (D172); (11) página Sistema e registros (D173); (12) coleta das métricas (D174). Segundo responsável por instituição e loja: D165.
    **Falta decidir (D43, com o advogado):** quando apagar o login depois de um encerramento concluído. A LGPD não fixa um número
    de dias para apagar (art. 16 e 18); os 15 dias do art. 19 são para pedido de acesso. O Marco Civil (art. 15) manda guardar os
    registros de acesso por 6 meses. Proposta: apagar o login 30 dias depois de concluir, se a conta não tiver outro uso, e manter
    só o aceite do contrato, a auditoria e os registros de acesso.

**O que falta para cumprir o PRD** está no [PRD.md](PRD.md) §0.4: cobrança (Asaas), revisão jurídica e os itens menores
(impersonação, offline, vitrine). Push, os outros tipos de oferta, MRR, health score, NPS e PDF saíram com D149–D153.

**Sugestões do assistente:** revisão jurídica dos textos legais (D43); uma segunda pessoa com acesso às contas;
teste automático do balcão de ponta a ponta no Playwright; a escola ver quais lojas os alunos mais usam
(argumento de venda para renovar a parceria).

O restante está em [BACKLOG.md](BACKLOG.md), com as portas já prontas no código (D73): MFA, Upstash,
Turnstile, API do Resend, cobrança (Asaas), push, modo offline do balcão, impersonação, módulos por escola,
vitrine pública, dono da loja cancela registro de qualquer atendente, os outros tipos de promoção e o PR #4 do
Dependabot (postgres 4), testado primeiro no `izcool-teste`.
