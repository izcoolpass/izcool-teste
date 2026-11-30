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
| **Push + limite semanal**, promoções | `notifications.is_push`, `notification_kind`, limites em `school_settings` | Service worker de push + `push_subscriptions` + job de envio |
| **Modo offline do balcão** (D19) | Colunas reservadas em `redemptions`, veredito como função pura | Cache de HMACs + sincronização + aviso de invalidação |
| **Impersonação** (super admin, 30 min, banner, auditoria) | `role_assignments` + auditoria em transação | Caso de uso privilegiado + banner |
| **Módulos por escola** (D47) | — | Tabela `school_modules` + checagem no servidor e na navegação |
| **Vitrine pública `/e/[slug]`**, relatórios em PDF, mapa de calor, NPS | — | — |
| **Dono da loja cancela registro de qualquer atendente** (D67) | `cancel_redemption` já recebe o ator | Regra + motivo obrigatório + auditoria |
| **Configurações da escola: campos extras da tela Stitch 18** (decidido em 2026-10-18, fora do piloto) | `/escola/config` (D91) | **Nome de exibição e subtítulo** (decidir onde cada nome aparece) · **"Mostrar economia acumulada"** (com a Fase 9) · **economia somada da família** (com dependentes) · **valor estimado para benefício sem preço** (com a Fase 8, por loja, não por escola) · **e-mail e horário de atendimento**. Nunca: demonstrativo de economia de exemplo, QR/NFC (D01, D69), selo "ICP-Brasil" (não temos essa certificação) |
| **Tipos de promoção restantes** (decidido em 2026-10-18) | Enum `offer_type` já tem os 9 | Fase 7b entrega permanente, relâmpago, aniversário e primeira visita; ficam estoque limitado, evento, reconquista, horário morto e progressiva |

## ✅ Entregue (pedido do dono, 2026-11-28)

Os cinco itens das "Próximas evoluções" saíram do backlog; os detalhes estão na decisão de cada um em
[DECISIONS.md](DECISIONS.md).

1. Balcão do balconista: link da loja e código pessoal (D139, PR #33).
2. Aluno em duas escolas com a mesma loja parceira (D140, PR #34).
3. Estatísticas do super admin (D141, PR #35), da escola e da loja (PR #36); a rede já tinha D94–D96.
4. Histórico de pausas das parcerias, com BI (D142).
5. Nomenclatura por tipo de cliente, Escola ou Empresa (D143).

Depois vieram dependentes (D144), caixa de avisos (D145) e as redes pelo super admin (D146).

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
