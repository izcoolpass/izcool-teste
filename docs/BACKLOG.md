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
| **MFA (TOTP, aal2)** para super_admin, network_admin, school_admin e partner_owner, com step-up para links de acesso e apagamento | `MfaPolicy` (identity), `accounts.mfa_required`, chamadas `requireAal2()` nos casos de uso privilegiados; TOTP já habilitado em `supabase/config.toml` | Tela de cadastro do fator + `MfaPolicy` real + ligar `mfa_required` por papel |
| **Limitador na borda (Upstash)** | `RateLimiter` (shared/infrastructure/ratelimit), adaptador de banco em uso | Adaptador Upstash + `UPSTASH_REDIS_REST_*`. Auth falha fechado se os dois limitadores caírem |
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

## 🚀 Próximas evoluções (pedido do dono, 2026-11-28)

Ainda sem D-number: cada uma ganha a sua decisão em [DECISIONS.md](DECISIONS.md) quando for implementada
(provavelmente D139 para o balcão e D140 para as duas escolas). Ordem em [ROADMAP.md](ROADMAP.md).

### 1. Feito (D139): Balcão do balconista: link da loja + código pessoal

**Por que existe.** Hoje o balcão só abre com a sessão do dono da loja (D104): quem está no balcão consegue chegar
ao painel inteiro (ofertas, equipe, histórico, dados da loja). Lojas com vários vendedores também não querem dividir
um único aparelho logado.

**Como fica.**
- **Link da loja com código aleatório**, nunca o nome: `app.izcool.com.br/balcao/az4D51xq` (10 ou mais
  caracteres). O dono vê e copia o link em "Equipe" e pode **trocar o link**: o antigo e os aparelhos ligados a ele
  deixam de funcionar.
- **Primeira vez num aparelho:** o balconista digita o **código pessoal** (6 a 8 caracteres, gerado pelo dono e
  mostrado uma vez só, guardado como HMAC). O aparelho fica lembrado para aquele balconista: um cookie só do balcão,
  preso ao link, por 30 dias.
- **No dia a dia:** só o **PIN de 4 números** abre o turno, como hoje. O código não é pedido de novo naquele
  aparelho. Cada vendedor pode usar o próprio celular, e um aparelho compartilhado continua trocando de pessoa pelo
  PIN. Os dois juntos não frustram porque cada um aparece num momento diferente.
- **Sem painel:** a sessão do balcão não é uma conta de login e só abre `/balcao/<código>`.
- **O dono nunca fica travado:** o login dele não muda, o balcão continua dentro do painel dele, e ele desliga um
  aparelho ou um balconista a qualquer momento. As estatísticas (item 3) continuam só no painel do dono.
- **Segurança:** limites por link, por aparelho e por IP; trava por balconista e por aparelho, não a loja toda (quem
  tenta adivinhar não derruba o balcão inteiro); alerta para o dono e para o super admin; auditoria de aparelho
  liberado e revogado. Os limites de busca de D66 e D104 continuam valendo por balconista e por loja.

**O que trava.** Nova decisão, migration (código do link da loja, aparelhos do balcão, HMAC do código pessoal em
`partner_staff`), revisão de segurança (Opus) e entrada no mapa de acesso às rotas.

**Como validar.** Abrir o link em dois celulares com balconistas diferentes; o código pessoal é pedido só na
primeira vez; o PIN abre o turno; `/parceiro` recusa o aparelho do balcão; trocar o link derruba os aparelhos;
tentativas erradas travam o aparelho e geram alerta, e o dono continua entrando normalmente.

### 2. Feito (D140): Aluno em duas escolas com a mesma loja parceira

**Por que existe.** Um aluno da escola X que também estuda na escola de inglês Y tem duas carteirinhas. Se as duas
escolas têm a mesma loja parceira, a loja precisa saber de qual parceria é o benefício usado naquele momento.

**O que já existe.** D49 já permite uma carteirinha por escola na mesma conta ("Trocar perfil"), e o código de
ativação da escola Y já liga o cartão novo à conta existente (D80). O balcão já encontra até 10 cartões pelo CPF
(`src/modules/counter/infrastructure/counter-facts.ts`), mas a tela escolhe sozinha o primeiro utilizável (função
`lead` em `src/modules/counter/ui/counter-screen.tsx`).

**Como fica.**
- **App do aluno:** "Benefícios" reúne as ofertas de todas as carteirinhas ativas da conta, cada uma com o nome e a
  cor da escola. A carteirinha e o histórico continuam por perfil (D105).
- **Balcão:** a busca por CPF com mais de um cartão mostra os cartões lado a lado (escola, foto, validade,
  benefícios de cada um). O aluno diz qual quer e o **atendente toca nele**. O código da carteirinha continua indo
  direto ao cartão dele.
- **Registro:** o uso fica no cartão escolhido (já é assim), e o histórico da loja mostra a escola.

**O que trava.** Nova decisão; conferir que escolher entre os cartões não conta como uma nova busca nos limites de
D66. Não deve precisar de migration.

**Como validar.** Seed com uma pessoa em duas escolas parceiras da mesma loja: o app mostra os benefícios das duas,
o balcão mostra as duas carteirinhas, o uso registrado aparece no histórico da escola escolhida e não no da outra.

### 3. Feito: Estatísticas (super admin D141; escola e loja na branch `feat/client-statistics`; rede já tinha D94–D96)

**Por que existe.** O dono da loja, a escola e a rede precisam de números para renovar parcerias e vender o
produto.

**Como fica.** Loja: usos e economia por período, por dia da semana e horário, benefício e balconista mais usados.
Escola: alunos ativos, carteirinhas com foto, economia dos alunos e as lojas mais usadas. Rede: o mesmo por unidade.
**Super admin** (`/admin`): a visão geral de todos os clientes (escolas, lojas e redes ativas, carteirinhas ativas,
usos e economia no período, crescimento mês a mês, parcerias novas e encerradas) e a mesma tela **filtrada por um
cliente** (uma escola, uma loja ou uma rede), aberta pela lista de escolas e de parceiros. Números agregados, sem
listar alunos; abrir um cliente fica registrado na auditoria.
Nunca CPF, nome ou foto de aluno para a loja (D105).

**O que trava.** Definir os números de cada perfil com o dono; consultas agregadas com índices (sem somar no JS).
A visão do super admin lê todas as escolas, então passa pelo caminho privilegiado já usado pelo admin, com
revisão de segurança.

**Como validar.** Os totais batem com o histórico (D105) no mesmo período; a soma das telas individuais do super
admin bate com a visão geral; escola, loja e rede não veem números de outro cliente.

### 4. Feito (D142): Histórico de pausas das parcerias, com BI

**Por que existe.** O dono quer saber quando uma parceria foi pausada, quando voltou, por quanto tempo ficou parada e se
a loja está pausada em todas as escolas ou só em algumas.

**O que já existe.** Toda mudança de status de parceria já vai para a auditoria (`partnership.status`, com antes, depois,
quem fez e a escola); a loja pausada ou bloqueada pelo admin também é auditada.

**Como fica.** Tabela própria de histórico de status (parceria e loja), gravada na mesma transação de cada mudança e
preenchida com o que a auditoria já tem. Nas estatísticas do admin: pausadas agora com "desde quando", quantas voltaram
no período, tempo médio de pausa, lojas pausadas em todas as escolas e lojas pausadas só em algumas.

**O que trava.** Migration (tabela, RLS, índices, carga a partir da auditoria) e nova decisão D142.

**Como validar.** Pausar e retomar no TESTE: o histórico tem as duas linhas e as estatísticas mostram a pausa e a volta.

### 5. Feito (D143): Nomenclatura neutra por tipo de cliente

**Por que existe.** Vender o izcool pass para empresas e fábricas, não só escolas ("izcool" também lembra "is cool").

**Como fica.** Cada cliente tem um tipo, Escola ou Empresa. As telas usam as palavras do tipo: Escola → alunos e
funcionários; Empresa → colaboradores e dependentes. No admin e no site, "instituição". As escolas atuais não mudam.
Só o texto da tela muda; código e endereços (`/escola`) ficam como estão.

**Tamanho.** Cerca de 530 textos com "escola" em 175 arquivos e 230 com "aluno". A troca mecânica dos textos vai para o
Haiku (pedido do dono); o tipo do cliente, a função de rótulos e a revisão ficam com Opus/Sonnet.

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
