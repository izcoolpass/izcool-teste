# Backlog

Trabalho identificado, decidido que vale a pena, mas ainda não feito. Cada item
diz **por que existe**, **o que trava** e **como validar** — para quem pegar
depois (inclusive uma IA numa sessão nova) não precisar redescobrir o contexto.

---

## 🧱 Reconstrução v3: backlog com as portas já prontas (D73)

Cada item abaixo ficou fora do MVP por decisão do PO, mas o código já tem a **porta** (interface) e o
ponto de chamada. Ligar significa escrever o adaptador e configurar a variável. Não exige refatoração.

| Item | Porta / ponto já pronto | Para ligar |
|---|---|---|
| **MFA obrigatório (TOTP, aal2)** para network_admin, school_admin e partner_owner | D154 já oferece a verificação como opção em Minha conta e exige o código de quem ativou; o super admin já é obrigado (D120) | Trocar a regra em `seams.ts` para exigir por papel e levar quem não ativou para `/verificacao/ativar` |
| **Limitador na borda (Upstash)** (decidido em 2026-11-30: não precisa no piloto; o limitador no Postgres basta até a carga crescer) | `RateLimiter` (shared/infrastructure/ratelimit), adaptador de banco em uso | Adaptador Upstash + `UPSTASH_REDIS_REST_*`. Auth falha fechado se os dois limitadores caírem |
| **Turnstile** (desafio progressivo) | `BotChallenge`, contadores de falha já registrados | Adaptador Cloudflare + `TURNSTILE_*` + widget nas telas de login/ativar/esqueci-senha |
| **API do Resend** (templates próprios) | `EmailSender` + outbox; hoje os e-mails saem pelo Supabase Auth | Adaptador Resend + `RESEND_API_KEY`/`EMAIL_FROM` |
| **Cobrança (Asaas)**: pacote de dependentes, planos, painel financeiro | Tabelas `subscriptions`/`payments`/`webhook_events`, módulo `billing` (stub), rota `/api/webhooks/asaas` reservada, vagas pagas mostram "EM BREVE" | Adaptador Asaas, webhook idempotente, régua de cobrança (2 lembretes → suspende só os pagos) |
| **Modo offline do balcão** (D19) | Colunas reservadas em `redemptions`, veredito como função pura | Cache de HMACs + sincronização + aviso de invalidação |
| **Impersonação** (super admin, 30 min, banner, auditoria) | `role_assignments` + auditoria em transação | Caso de uso privilegiado + banner |
| **Módulos por escola** (D47) | — | Tabela `school_modules` + checagem no servidor e na navegação |
| **Vitrine pública `/e/[slug]`** e mapa de calor | — | — |
| **Configurações da escola: campos extras da tela Stitch 18** (decidido em 2026-10-18, fora do piloto) | `/escola/config` (D91) | **Nome de exibição e subtítulo** (decidir onde cada nome aparece) · **"Mostrar economia acumulada"** (com a Fase 9) · **economia somada da família** (com dependentes) · **valor estimado para benefício sem preço** (com a Fase 8, por loja, não por escola) · **e-mail e horário de atendimento**. Nunca: demonstrativo de economia de exemplo, QR/NFC (D01, D69), selo "ICP-Brasil" (não temos essa certificação) |

## 📋 Pedidos do dono, para depois

### 📊 Métricas, gráficos e histórico (próximo PR de código, pedido do dono em 2026-12-16)

- **Por que existe:** as Estatísticas mostram totais e comparam dois períodos, mas nenhuma tela mostra a evolução no tempo. E parte
  dos dados nunca é gravada ou é sobrescrita: motivo da recusa no balcão com internet, ofertas abertas, buscas sem resultado, acessos
  por dia e execuções das tarefas diárias. O que não é gravado hoje não dá para recuperar depois.
- **O que trava:** nada no código. Pela D158, vem depois de o dono validar e enviar a D137 a D173. Antes de programar, o dono responde às
  perguntas do fim deste item. A decisão recebe o próximo número livre em [DECISIONS.md](DECISIONS.md).

#### A base: uma tabela e uma lista

1. **Uma tabela de totais por dia**, `app.metric_daily`: dia (fuso de São Paulo), métrica, alcance (plataforma, instituição, loja ou
   oferta), detalhe (por exemplo, o motivo da recusa) e valor. Uma linha por combinação. **Nunca** guarda pessoa, conta, CPF,
   código, IP ou texto digitado. Sem acesso pelas sessões: só o caminho privilegiado lê, com o alcance conferido no servidor.
2. **Uma lista única no código**, `src/modules/statistics/domain/metrics.ts`. Cada métrica diz: chave, nome em português, unidade
   (número, reais, porcentagem, tempo), tipo (soma do dia ou situação no fim do dia), detalhes permitidos, quem vê (super admin,
   rede, instituição, loja) e o gráfico.
3. **Duas formas de preencher:**
   - **Calculada:** uma consulta sobre as tabelas que já existem, rodada na tarefa diária `maintenance`. Refaz os últimos 3
     dias sem duplicar, porque um uso pode ser cancelado em até 24 h e o balcão offline sincroniza depois.
   - **Contada na hora:** `countMetric(chave, alcance, detalhe)` soma 1 no momento do fato, para o que não fica gravado em lugar nenhum.
     Uma falha na contagem nunca derruba a ação da pessoa.
4. **Telas que leem a lista:** um componente de gráfico (linha ou barras, com tabela equivalente para leitor de tela e botão CSV) e uma
   página que mostra cada métrica permitida para aquele perfil.

**Para acrescentar uma métrica no futuro:** uma entrada na lista e uma consulta (ou uma chamada de `countMetric`). Sem migration,
sem tela nova. Um teste falha se uma métrica da lista não tiver como ser preenchida, ou se uma chave gravada não estiver na lista.

#### As métricas

**Calculada** = os dados já existem. **Na hora** = começa a contar só depois de publicado.

| Grupo | Métricas | Origem |
|---|---|---|
| **Uso e economia** | usos aprovados; economia; valor das compras, quando informado; desconto dado; cortesias, por motivo; usos por tipo de pessoa (aluno, funcionário, dependente), por CPF ou código, por tipo de oferta, por dia da semana e hora, por endereço da loja | Calculada (`redemptions`) |
| **Cancelamentos** | usos cancelados e taxa; tempo até cancelar | Calculada (`redemptions`) |
| **Pessoas que usam** | pessoas diferentes por semana e por mês; primeira vez; voltaram; pararam de usar há 60 dias; usos por pessoa | Calculada (`redemptions`) |
| **Balcão** | consultas; não encontrados; registros offline aprovados e recusados, por motivo; atendentes e aparelhos ativos | Calculada (`redemption_attempts`, `offline_sync_receipts`, `redemptions`, `partner_staff`, `counter_devices`) |
| **Recusas no balcão** | recusas por motivo, por loja e por oferta, com internet; turnos abertos; PIN errado; tempo entre a consulta e o registro | Na hora |
| **Carteirinhas** | cadastradas, ativadas, encerradas; ativas no fim do dia; vencidas e vencendo em 30 dias; uso do limite do plano; tempo entre cadastro e ativação | Calculada (`members`) |
| **Funil de ativação** | cadastrada → ativada → foto aprovada → primeiro uso → segundo uso | Calculada (`members`, `member_photos`, `redemptions`) |
| **Fotos** | enviadas, aprovadas, recusadas, por motivo; tempo até a decisão; fila no fim do dia | Calculada (`member_photos`) |
| **Solicitações e dependentes** | correções pedidas e decididas; dependentes pedidos, aprovados, recusados e removidos; tempo até a decisão; fila no fim do dia | Calculada (`change_requests`, `dependent_links`, `dependent_slot_requests`) |
| **Importações** | planilhas enviadas; linhas aceitas e com erro | Calculada (`import_jobs`, `import_job_errors`) |
| **Acesso** | contas que entraram no dia, por perfil; semanais e mensais; celular ou computador; app instalado | Na hora (`accounts.last_seen_at` guarda só o último acesso) |
| **Ofertas** | criadas, aprovadas, recusadas; tempo até a aprovação; ativas no fim do dia; vencendo em 7 dias; sem nenhum uso em 30 dias | Calculada (`benefits`, `redemptions`) |
| **Interesse nas ofertas** | vezes em que a oferta foi aberta; aberturas → usos; filtro de categoria usado; buscas feitas e buscas sem resultado (só a quantidade) | Na hora |
| **Parcerias** | novas, pausadas, retomadas, encerradas; dias em pausa; parcerias sem uso em 30 dias | Calculada (`partnerships`, `partnership_status_history`, `redemptions`) |
| **Satisfação** | NPS, respostas e taxa de resposta, com o mínimo de respostas da D152 | Calculada (`nps_responses`) |
| **Avisos e push** | enviados, entregues, falhas, exibidos, clicados, lidos; aparelhos ativos; barrados pelo teto semanal | Calculada (`notification_sends`, `notifications`, `push_subscriptions`) |
| **Clientes** | instituições, lojas e redes ativas, novas e perdidas; health score por dia, para ver quem está caindo | Calculada (`schools`, `partners`, `networks`) |
| **Negócio** | previsto pelos planos; com a cobrança ligada: MRR, ARR, ARPU, churn, LTV, inadimplência e receita de pacotes | Calculada (`subscriptions`, `payments`, `plans`) |
| **Suporte e conta** | encerramentos pedidos e concluídos, com o tempo; contas excluídas; modo suporte usado | Calculada (`account_closure_requests`, `member_erasures`, `audit_logs`, `impersonation_sessions`) |
| **Segurança** | logins recusados, bloqueios, acessos negados, limites atingidos, eventos críticos; tempo até verificar | Na hora para a contagem por dia (`security_events` junta repetições e guarda 90 dias); tempo calculado |
| **Sistema** | erros do servidor e erros enviados por usuários; e-mails enviados, com falha e na fila; cada tarefa diária, com resultado e duração; tempo de resposta do banco | Na hora (`job_status` guarda só a última execução; a `outbox` apaga os enviados em 30 dias) |

**Fica fora:** velocidade das páginas (a Vercel e o Sentry já medem), gravação de tela, localização e qualquer número ligado a uma
pessoa. O texto das buscas não é gravado: alguém pode digitar um nome ou um CPF.

#### Cuidados

- **Pessoas diferentes não se somam.** Quem usou na segunda e na terça é 1 pessoa na semana, não 2. Essas métricas são calculadas
  para a semana e o mês inteiros, nunca pela soma dos dias. O mesmo vale para NPS, taxas e tempos: guardar as partes e calcular no fim.
- **Grupos pequenos:** esconder um detalhe com menos de 5 pessoas, para ninguém ser reconhecido. Muitos membros são menores.
- **Recusas:** consultar a mesma carteirinha três vezes não são três recusas. Contar uma por carteirinha, oferta e dia, sem guardar
  qual carteirinha.
- **Passado:** as calculadas de soma são preenchidas com o histórico existente. As de situação no fim do dia e as contadas na hora começam no
  dia da publicação, e o gráfico diz "desde dd/mm/aaaa".
- **Modo suporte (D157):** as visitas do super admin como outra pessoa não contam.
- **Tarefa diária:** usar a `maintenance`. Uma tarefa nova exigiria `vercel.json`, `DAILY_JOBS` e `job_status`, e sem a linha em
  `job_status` o monitor avisaria atraso.
- **Gráficos:** sem biblioteca nova. O `Bars` de `own-blocks.tsx` já resolve barras; a linha é um SVG pequeno, com as cores do design system.

#### Entrega, em PRs separados (D158)

1. **Coleta:** a tabela, a lista, `countMetric`, as consultas e o preenchimento do passado. Primeiro, porque cada semana sem
   ele é dado perdido.
2. **Gráficos do super admin:** evolução em `/admin/estatisticas`, funil, health score no tempo e histórico em `/admin/sistema`.
3. **Gráficos dos clientes:** instituição, loja (ofertas abertas → usos, recusas por motivo) e rede, e a evolução no relatório mensal.
4. **Para o membro:** economia do mês, do ano e por mês, e lojas preferidas em `/carteirinha/historico`; em Benefícios, "Acaba em
   breve", "Novas", "Mais usadas na sua instituição" e favoritas. A economia de cada um vem de `redemptions`, só para a própria pessoa,
   e nunca vai para `metric_daily`.
5. **Resumo semanal por e-mail** para o dono: o que subiu, o que caiu e quem está em risco.

#### Como validar

- A soma dos dias de um mês é igual ao total do mesmo mês nas Estatísticas. Cancelar um uso corrige o dia.
- Rodar a tarefa duas vezes no mesmo dia não muda nenhum número.
- A coordenação da escola A nunca recebe um número da escola B, nem a loja A um da loja B.
- Nenhuma coluna ou detalhe de `metric_daily` aceita texto livre: só chaves da lista.
- Acrescentar uma métrica de teste pede só a entrada na lista e a consulta, e ela aparece na página.

#### Perguntas para o dono antes de programar

1. Por quanto tempo guardar os totais por dia? Sugestão: 5 anos, porque não têm dado pessoal.
2. A loja pode ver as recusas por motivo, como "carteirinha vencida", só em quantidade? Sugestão: sim.
3. A instituição pode ver quantas vezes cada oferta foi aberta? Sugestão: sim; a loja vê só as dela.
4. O mínimo de 5 pessoas para mostrar um detalhe está bom? Sugestão: sim.

### ⚠️ Importante: tornar definitivos os links antigos da D171 (2026-12-16)

- **Por que existe:** os endereços antigos (`/escola/…`, `/admin/escolas`…) levam aos novos com um redirecionamento temporário
  (307). O definitivo (308) fica guardado no navegador, que passa a abrir direto o endereço novo.
- **O que trava:** três condições, nesta ordem: o dono valida a D171; a D171 vai para a produção; a produção fica de uma a
  duas semanas sem precisar voltar de versão. Antes disso, um rollback deixaria quem usou um link antigo numa página que não
  existe na versão anterior, e não há como limpar o navegador da pessoa.
- **Como fazer:** `permanent: true` em `src/shared/config/legacy-redirects.ts` e o último teste de
  `tests/unit/shared/legacy-redirects.test.ts`, que hoje exige o temporário.
- **Como validar:** no site de testes, cada endereço antigo responde 308 e abre a página certa, sem barra no fim.

### Atividade da instituição para a coordenação (2026-12-16)

- **Por que existe:** hoje só o super admin vê a auditoria. A coordenação ou o RH não consegue ver quem, na própria instituição,
  mudou um cadastro ou aprovou uma foto.
- **O que trava:** decidir o que aparece (só ações da própria equipe, sem IP e sem as ações do suporte) e quem vê (coordenação,
  ou também a secretaria).
- **Como validar:** a coordenação da escola A vê as mudanças da escola A e nenhuma da escola B.

### Liberar novidades por instituição (2026-12-16)

- **Por que existe:** hoje uma novidade chega a todos ao mesmo tempo. A ideia é liberar em grupos: o dono no site de testes; a
  escola do piloto e 1 ou 2 lojas; mais algumas instituições, cerca de uma semana depois; todos.
- **O que trava:** só vale a pena com a segunda ou terceira instituição em produção. Até lá basta a variável `FEATURE_<NOME>`
  da D158, que liga ou desliga para todos.
- **Como fazer:** uma chave "recebe novidades antes" em cada instituição, no admin, e um grupo por novidade grande. É por
  instituição, e não por uma parte dos acessos, para a coordenação e os alunos da mesma escola verem o mesmo sistema.
  Mudança de endereço, migration e correção de segurança continuam chegando a todos juntos.
- **Como validar:** com a novidade no grupo da escola A, uma pessoa da escola A vê e uma da escola B não vê; desligar some com
  ela sem publicar de novo.

### Parcerias do balcão: mostrar o que mudou na oferta (2026-12-15)

- **Por que existe:** na página Parcerias (D166), o selo "Mudou" diz que a oferta foi editada e quando, mas não o que era antes.
  O atendente precisa saber, por exemplo, que o desconto passou de 20% para 15%.
- **O que trava:** nada. Hoje a auditoria `benefit.update` (`updateBenefitSql` em `src/modules/offers/infrastructure/benefit-sql.ts`)
  grava só o título e a aprovação. Falta gravar em `before` e `after` os termos que mudaram (desconto, limite, dias, horários,
  datas, quem pode usar) e a página mostrar "antes → agora". Vale só para edições feitas depois da mudança: as antigas não têm
  o valor anterior.
- **Como validar:** o dono da loja muda o desconto de uma oferta aprovada; com a aprovação da instituição, o atendente vê o
  valor antigo e o novo em Parcerias.

## ✅ Entregue (pedido do dono, 2026-11-28)

Os cinco itens das "Próximas evoluções" saíram do backlog; os detalhes estão na decisão de cada um em
[DECISIONS.md](DECISIONS.md).

1. Balcão do balconista: link da loja e código pessoal (D139, PR #33).
2. Aluno em duas escolas com a mesma loja parceira (D140, PR #34).
3. Estatísticas do super admin (D141, PR #35), da escola e da loja (PR #36); a rede já tinha D94–D96.
4. Histórico de pausas das parcerias, com BI (D142).
5. Nomenclatura por tipo de cliente, Escola ou Empresa (D143).

Depois vieram dependentes (D144), caixa de avisos (D145), as redes pelo super admin (D146), o dono da loja
cancelando qualquer uso (D147), a exclusão da própria conta (D148) e, com D149–D153, push com teto semanal, os
cinco tipos de oferta restantes, bloco Negócio e health score, NPS e relatório mensal em PDF.

### ⚠️ Pré-requisito que não é backlog: SMTP próprio no Supabase

O e-mail embutido do Supabase **só entrega para endereços da equipe do projeto**. Convites, redefinição de
senha e verificação de e-mail só chegam a alunos e lojas com **SMTP próprio configurado no painel**
(Authentication → Emails → SMTP). O plano gratuito do Resend serve, sem código. Até lá, o acesso de aluno
funciona pelo código de ativação impresso.

### Risco aceito: `npm audit` (dev) — esbuild via drizzle-kit

`drizzle-kit` traz um `esbuild` antigo (GHSA-67mh-4wv8-2f99: servidor de desenvolvimento do esbuild aceita
requisições de qualquer site). Só roda na máquina do desenvolvedor para gerar migrations, e nunca sobe um
servidor. O CI audita só as dependências de produção (`npm audit --omit=dev`). Resolver quando o
drizzle-kit 1.0 sair do beta.
