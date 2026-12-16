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
