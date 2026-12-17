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

### Notas da validação de 17/12/2026: planos aprovados, um PR cada, nesta ordem

O item 1 (aceite do convite de administrador) é a D175.

- **2. E-mail do membro na ficha.** Ativar pelo código liga a conta, mas não copia o e-mail para `members.email`. Mostrar o e-mail da conta,
  escondido, com "Mostrar" registrado na auditoria, como o CPF. Junto: etiqueta "Dados incompletos" em Matrícula, com a explicação também
  por toque e teclado. Incluir na revisão jurídica (D43).
- **3. Foto: cancelar e mensagens.** Botão "Cancelar"; sair da conta apaga o rascunho; rascunho não enviado vence em 10 minutos. A foto
  aprovada nunca muda. Recusa de arquivo só como toast. Corrigir: quando o servidor recusa a foto, o motivo não aparece ("Confira os campos
  destacados"). Na rede nova, erro no campo e toast, sem o cartão.
- **4. Recusa no balcão.** Dizer se a foto nunca foi enviada, espera aprovação ou foi recusada; frase para dizer ao cliente e próximo passo;
  aviso à instituição (com link para o membro) e ao membro, no máximo um por membro a cada 7 dias. Cortesia nunca sem foto aprovada.
- **5. Encerramento: avisar quem é a única pessoa responsável.** Ver o item abaixo.
- **6. Liberar vaga de dependente** (muda a D160). Espera de 7 dias (a instituição escolhe 7, 15 ou 30); uma liberação **aprovada** por
  titular a cada 6 meses (3, 6 ou 12); pedido recusado não gasta o limite, mas espera o mesmo prazo. Continua desligado por padrão.
- **7. Redes: mais informações e avisos.** Lista com e-mail de quem administra, convites pendentes, membros ativos e instituições com
  problema; na página, membros contra o limite e mudanças recentes. Avisos que a rede liga e desliga: instituição pausada ou reativada,
  limite perto do fim e resumo do mês. Só números, nunca nomes (D99).
- **Não fazer agora: JPEG XL.** As fotos já são WebP (35 KB em média no teste). Rever quando a biblioteca de imagens (sharp) aceitar o formato.

### 📊 Métricas: gráficos e histórico (as 4 etapas depois da coleta, pedido do dono em 2026-12-16)

- **Por que existe:** a D174 já coleta os totais por dia. Falta mostrar a evolução no tempo: as Estatísticas ainda só comparam dois
  períodos, e o que cada perfil pode ver já se escolhe em **Admin → Estatísticas → Métricas e quem vê**, mas nenhuma tela de cliente usa.
- **O que trava:** nada no código. Pela D158, vem depois de o dono validar a D174. Quanto mais dias coletados, mais úteis os gráficos.
- **O que já existe:** a lista `src/shared/domain/metrics.ts`, as tabelas `metric_daily`, `metric_days` e `metric_visibility`, e
  `visibleTo(perfil, linhas)` em `src/modules/statistics/domain/metric-visibility.ts`, que diz o que o perfil vê.

#### As etapas, em PRs separados (D158)

1. **Gráficos do super admin:** evolução em `/admin/estatisticas`, funil (cadastrada → ativada → foto aprovada → primeiro uso → segundo
   uso), health score no tempo e histórico em `/admin/sistema`.
2. **Gráficos dos clientes:** instituição, loja (ofertas abertas → usos, recusas por motivo) e rede, e a evolução no relatório mensal.
   Aqui a escolha de "quem vê" passa a valer: a tela só recebe do servidor as métricas e os detalhes liberados.
3. **Para o membro:** economia do mês, do ano e por mês, e lojas preferidas em `/carteirinha/historico`; em Benefícios, "Acaba em
   breve", "Novas", "Mais usadas na sua instituição" e favoritas. A economia de cada um vem de `redemptions`, só para a própria pessoa,
   e nunca vai para `metric_daily`.
4. **Resumo semanal por e-mail** para o dono: o que subiu, o que caiu e quem está em risco.

#### Cuidados

- **Pessoas diferentes não se somam.** Quem usou na segunda e na terça é 1 pessoa na semana, não 2. Pessoas por semana e por mês são
  calculadas direto de `redemptions`, que guarda o histórico. Por isso não estão em `metric_daily`.
- **Grupos pequenos (dono, 2026-12-16):** para os clientes, esconder um detalhe com menos de 5 pessoas. Muitos membros são menores.
- **Médias:** dividir a soma da métrica pela soma da outra (`per` na lista), nunca a média das médias.
- **Zero ou sem coleta:** `metric_days` diz em que dias a situação do fim do dia foi coletada. O gráfico diz "desde dd/mm/aaaa".
- **Gráficos:** sem biblioteca nova. O `Bars` de `own-blocks.tsx` já resolve barras; a linha é um SVG pequeno, com as cores do design
  system, com tabela equivalente para leitor de tela e botão CSV.

#### Ainda não coletado

- **App instalado:** o navegador não avisa o servidor; precisa de um sinal da tela.
- **MRR, churn e inadimplência por dia:** entram junto com a cobrança (Asaas).
- **Tempo de resposta do banco e velocidade das páginas:** a Vercel e o Sentry já medem.

#### Como validar

- A soma dos dias de um mês é igual ao total do mesmo mês nas Estatísticas.
- A coordenação da escola A nunca recebe um número da escola B, nem a loja A um da loja B.
- Desmarcar uma métrica para a loja faz o gráfico sumir para a loja, e o servidor não envia mais o número.

### Encerramento: avisar quem é a única pessoa responsável (2026-12-16)

- **Por que existe:** o dono da loja pediu o encerramento e o pedido foi aceito sem nenhum aviso. Só o super admin vê que ele é a única
  pessoa responsável e que o pedido não pode ser concluído assim (D163).
- **O que trava:** nada.
- **Como fazer:** em Minha conta, antes do envio, dizer que a loja, a instituição ou a rede precisa de outra pessoa responsável e como
  pedir (D165). A pessoa ainda pode enviar, e o pedido chega ao super admin com essa informação e o contato, como já acontece hoje. A
  regra já existe em `soleAdminOfSql` (`src/modules/support/infrastructure/closure-sql.ts`); os textos atuais falam com o super admin,
  então a pessoa precisa de textos próprios.
- **Como validar:** o único responsável por uma loja vê o aviso e consegue enviar; com um segundo responsável ativo, o aviso não aparece.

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
