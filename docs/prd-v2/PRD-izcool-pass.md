# izcool pass: Documento de Requisitos de Produto (PRD) v2.0

**Carteirinha digital de estudante e de colaborador + rede verificada de lojas parceiras**

| Campo | Valor |
|---|---|
| Versão | 2.0, 05/12/2026 |
| Situação | Em vigor. Piloto em produção desde 22/11/2026 (1 unidade KNN Idiomas, cerca de 50 alunos) |
| Dono do produto | Caio (product owner, aprova regras novas) |
| Substitui | PRD v1.1 (29/11/2026, `izcool-system/docs/PRD.md`) como visão consolidada. O log de decisões continua sendo a fonte da verdade |
| Fonte da verdade, em ordem | `SPECKS/` (arquitetura, dados, achados de segurança V01–V34) → `docs/DECISIONS.md` (D01–D157) → este PRD |
| Conferido contra | código do branch `main` + `feat/impersonation` (D157), mapa de rotas `src/shared/config/routes.ts`, motor do balcão `src/modules/counter/domain/verdict.ts`, índice CodeGraph do repositório |
| Diagramas | pasta [`diagramas/`](diagramas/): cada figura tem um SVG (embutido aqui) e uma versão HTML interativa, com zoom, busca e tema escuro |

**Como ler.** As seções 1 a 5 explicam o porquê do produto e para quem ele existe. As seções 6 e 7 mostram como o sistema se organiza e quais telas existem. A seção 8 traz as regras de negócio, módulo por módulo. Cada regra tem um código **RN-xxx** e aponta para a decisão de origem (**Dnnn**). As seções 9 a 16 cobrem os requisitos não funcionais, os dados, a monetização, os riscos, o roadmap e as questões em aberto. Quando este texto divergir do `DECISIONS.md`, vale o `DECISIONS.md`.

**Legenda de situação:** ✅ entregue · 🟡 parcial · ⏳ backlog decidido · ⛔ fora de escopo

---

## Sumário

1. [Resumo executivo](#1-resumo-executivo)
2. [Problema e oportunidade](#2-problema-e-oportunidade)
3. [Objetivos e métricas de sucesso](#3-objetivos-e-métricas-de-sucesso)
4. [Público, personas e papéis](#4-público-personas-e-papéis)
5. [Escopo](#5-escopo)
6. [Visão do sistema](#6-visão-do-sistema)
7. [Mapa de rotas](#7-mapa-de-rotas)
8. [Requisitos funcionais e regras de negócio](#8-requisitos-funcionais-e-regras-de-negócio)
9. [Requisitos não funcionais](#9-requisitos-não-funcionais)
10. [Modelo de dados](#10-modelo-de-dados)
11. [Monetização e modelo de negócio](#11-monetização-e-modelo-de-negócio)
12. [Integrações e dependências externas](#12-integrações-e-dependências-externas)
13. [Riscos](#13-riscos)
14. [Situação e roadmap](#14-situação-e-roadmap)
15. [Critérios de aceite e definição de pronto](#15-critérios-de-aceite-e-definição-de-pronto)
16. [Questões em aberto](#16-questões-em-aberto)
17. [Glossário](#17-glossário)
18. [Referências](#18-referências)

---

## 1. Resumo executivo

O izcool pass é uma **rede de benefícios verificada, vendida como SaaS multi-tenant** para escolas e empresas. Cada instituição cadastra seus alunos ou colaboradores. Cada pessoa recebe uma carteirinha digital com foto, e as lojas parceiras da instituição dão descontos a quem apresenta essa carteirinha.

**A carteirinha é a interface. O ativo do negócio é o log de validações.** Cada uso no balcão vira dado para a instituição ("nossos alunos economizaram R$ 38.400 este ano") e para a loja (clientes únicos, recorrência, horários).

**A decisão que define o produto: não há QR code (D01).** O atendente digita o CPF ou o código da carteirinha (ex.: `KNN-7F4K2`), o servidor decide e a tela mostra a foto grande para o atendente conferir o rosto. O aluno não precisa de celular, bateria nem internet para usar o benefício.

| Para quem | Valor entregue |
|---|---|
| **Aluno / colaborador** | Carteirinha no celular, catálogo de descontos reais, contador "Você já economizou R$ X", até 4 pessoas da família cobertas |
| **Escola / empresa (RH)** | Argumento de matrícula e retenção (ou benefício para colaboradores) sem custo operacional, com dados de uso |
| **Loja parceira** | Base verificada de clientes, sem pagar nada, com dados de quem realmente veio |
| **Rede / franqueadora** | Visão consolidada das unidades, comparação e alertas |

**Onde estamos (05/12/2026):** o circuito principal está em produção (a escola cadastra → o aluno ativa e envia a foto → a loja cria o benefício → o balcão valida → os históricos mostram a economia). Desde a v1.0 entraram funcionários, responsáveis, cliente Empresa, dependentes, push com teto semanal, os 9 tipos de oferta, NPS, relatório mensal em PDF, modo offline do balcão e modo suporte (impersonação só leitura). **O que falta para o modelo de negócio funcionar é a cobrança** (pacote de dependentes e planos), que depende da escolha do provedor de pagamento.

---

## 2. Problema e oportunidade

### 2.1 Problemas

| Quem | Problema hoje |
|---|---|
| Escola | Precisa de argumentos de matrícula e de retenção que não custem dinheiro nem trabalho da secretaria |
| Aluno | Carteirinhas de papel se perdem, e descontos "para estudante" dependem da boa vontade do caixa |
| Loja | Dá desconto sem saber se a pessoa é mesmo aluna, e sem saber se a parceria traz cliente |
| Mercado | Soluções com QR exigem leitor ou câmera no balcão: atrito no lado mais frágil do marketplace, que é a loja |

### 2.2 Tese

1. **A escola é a fonte da verdade** sobre quem tem direito ao benefício. A loja confia na rede porque a escola cadastra, modera a foto e suspende.
2. **A validação sem QR remove o atrito do balcão.** O atendente já registra a venda de qualquer forma; digitar 5 caracteres é mais rápido que abrir a câmera.
3. **O log de validações é o fosso competitivo.** Ele permite ofertas que ninguém mais tem (aniversário, primeira visita, reconquista, progressiva), relatórios mensais e NPS por loja.
4. **A loja nunca paga (D22).** É a contrapartida do desconto, e é o que faz a rede crescer sem esforço comercial.

### 2.3 Diferenciais

- Validação por CPF **ou** código, com foto grande e decisão no servidor.
- Carteirinha **white-label**: marca da escola em destaque, "by izcool pass" no rodapé (D35).
- Uma loja atende várias escolas (parcerias N:N), e uma pessoa pode ser aluna de uma escola e funcionária de outra (D49, D140).
- LGPD por desenho: a loja nunca vê o CPF completo, o e-mail ou o telefone (D39). O CPF é guardado cifrado, com HMAC para busca (D72).

---

## 3. Objetivos e métricas de sucesso

### 3.1 Objetivos de negócio

| # | Objetivo | Como se mede | Situação |
|---|---|---|---|
| O1 | Provar o circuito no piloto (1 escola, cerca de 50 alunos) | Roteiro de aceite (`docs/ACEITE.md`) aprovado em produção | ✅ No ar desde 22/11/2026 |
| O2 | Ativação alta: o aluno abre e usa a carteirinha | Taxa de ativação (carteirinhas ligadas a uma conta ÷ carteirinhas ativas) | Medido em `/escola/estatisticas` e no health score |
| O3 | Uso recorrente no balcão | Usos por carteirinha em 30 dias; MAU | Medido (D141, D151) |
| O4 | Rede de lojas viva | Parcerias com uso em 30 dias; lojas com zero uso | Medido (D96, D141) |
| O5 | Receita recorrente | MRR, ARR, ARPU, receita de pacotes de dependentes, churn, inadimplência | 🟡 Painel pronto (D151); mostra "Cobrança ainda não ligada" até a cobrança existir |
| O6 | Retenção de escola | Health score por escola (0 a 100) | ✅ D151 |

### 3.2 Indicadores de produto e onde aparecem

| Indicador | Definição | Onde |
|---|---|---|
| **Health score da escola** | 0 a 100, com 25 pontos para cada pilar: ativação, MAU, parcerias com uso e usos por carteirinha em 30 dias (2 usos por carteirinha valem os 25). **Saudável ≥ 70 · Atenção 40–69 · Risco < 40** | `/admin/estatisticas`, ranking das 10 escolas em maior risco (D151) |
| Economia gerada | Soma, em centavos, dos usos aprovados não cancelados | Histórico do membro, painéis da escola, da rede e do admin (D105) |
| Taxa consultou → confirmou | Consultas no balcão que viraram uso | `redemption_attempts` × `redemptions` (base pronta) |
| NPS por loja | Nota de 0 a 10 depois do uso, exibida com 5 respostas ou mais | Estatísticas da loja, da escola e do admin (D152) |
| Entrega de push | Contas, aparelhos-alvo, entregues, falhas, exibidos, clicados e lidos na caixa | `/admin/avisos` (D155) |

### 3.3 Metas numéricas

As metas (ex.: ativação em 30 dias, usos por carteirinha) **ainda não foram definidas pelo dono do produto**. Ficam como questão em aberto [Q1](#16-questões-em-aberto). As faixas do health score (70/40) são a única régua já decidida.

---

## 4. Público, personas e papéis

### 4.1 Estrutura de tenancy

```
Plataforma (super admin)
 └── Rede / franqueadora        ← opcional: some da interface quando não existe (D02)
       └── Instituição (TENANT): Escola ou Empresa (D143)
             ├── Titulares: alunos e funcionários/colaboradores
             │     ├── Dependentes: até 4 (vagas grátis da escola + pacote pago de 2)
             │     └── Responsáveis: até 2 por aluno menor (D134)
             └── Parcerias ──────┐ (N:N)
Loja parceira (fora do tenant) ──┘
 ├── Endereços (um principal)
 └── Atendentes (PIN de 4 números; sem conta)
```

**A loja vive fora do tenant** e se liga às escolas por parcerias. É isso que permite ao mesmo restaurante atender várias escolas da cidade.

### 4.2 Personas

| Persona | Quem é | O que mais importa | Onde trabalha |
|---|---|---|---|
| **Aluno** | Estudante, muitas vezes menor de idade | Mostrar a carteirinha rápido, achar descontos, ver quanto economizou | `/carteirinha` (PWA no celular) |
| **Funcionário / colaborador** | Equipe da escola ou empregado de cliente Empresa | O mesmo que o aluno, com ofertas para "funcionários" | `/carteirinha` |
| **Dependente** | Familiar indicado pelo titular | Usar os benefícios com carteirinha própria | `/carteirinha` (adulto) ou dentro do perfil do titular (menor) |
| **Responsável** | Pai, mãe ou responsável legal de aluno menor | Abrir a carteirinha do filho, enviar a foto, pedir correção | Perfil "Carteirinha de <nome>" |
| **Coordenação (school_admin) / RH** | Decide pela escola | Cadastrar rápido, aprovar fotos e ofertas, mostrar números aos pais | `/escola` |
| **Secretaria (school_staff)** | Operação do dia a dia | Cadastro, importação, moderação, filas | `/escola` (sem configurações comerciais) |
| **Dono da loja (partner_owner)** | Comerciante parceiro | Criar ofertas, cuidar dos atendentes, ver o retorno | `/parceiro` |
| **Atendente / balconista** | Caixa da loja, sem conta | Validar em 2 segundos com o cliente na frente | `/parceiro/balcao` (aparelho do dono) ou `/balcao/<código>` |
| **Administrador da rede (network_admin)** | Franqueadora | Comparar unidades, achar a unidade que pede atenção | `/rede` (só leitura) |
| **Super admin** | Equipe izcool | Criar clientes, dar suporte, segurança, conformidade | `admin.izcool.com.br` |

### 4.3 Papéis de conta e permissões

Os papéis de conta são `super_admin`, `network_admin`, `school_admin`, `school_staff` e `partner_owner` (D64). **Aluno, funcionário e dependente não são papéis:** são carteirinhas (`members`) ligadas a uma conta. **O atendente é um PIN, não uma conta** (D104, D139). Uma mesma conta pode ter vários perfis e escolhe com qual vai agir em `/escolher-perfil`.

| Capacidade | Super admin | Rede | Coordenação / RH | Secretaria | Dono da loja | Atendente | Membro |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Criar escolas, redes, planos | ✅ | — | — | — | — | — | — |
| Editar qualquer cadastro, com motivo | ✅ | — | — | — | — | — | — |
| Ver consolidado das unidades | ✅ | ✅ só contagens | — | — | — | — | — |
| Cadastrar e importar membros | — | — | ✅ | ✅ | — | — | — |
| Moderar fotos, filas de pedidos | — | — | ✅ | ✅ | — | — | — |
| Aprovar ou recusar ofertas | — | — | ✅ | — | — | — | — |
| Configurações da escola (logo, cor, teto de push) | — | — | ✅ | só vê | — | — | — |
| Avisos da escola | — | — | ✅ | — | — | — | — |
| Convidar loja, pausar ou encerrar parceria | — | — | ✅ | — | — | — | — |
| Perfil da loja, ofertas, atendentes | — | — | — | — | ✅ | — | — |
| Validar no balcão | — | — | — | — | ✅ | ✅ | — |
| Cancelar uso em 24 h | — | — | — | — | qualquer um da loja | só os próprios | — |
| Carteirinha, catálogo, histórico, dependentes | — | — | — | — | — | — | ✅ |
| Modo suporte (ver como a pessoa) | ✅ só leitura | — | — | — | — | — | — |

**Regra transversal:** ninguém da equipe da escola edita ou decide pedidos da própria família (D99).

---

## 5. Escopo

### 5.1 Dentro do escopo (entregue)

Contas e perfis · instituições Escola e Empresa · redes · cadastro e importação de alunos, funcionários e responsáveis · códigos de ativação · primeiro acesso com termos versionados · foto com moderação · carteirinha white-label e carteirinha salva sem internet · dependentes · responsáveis · lojas, parcerias e ofertas (9 tipos) · balcão com veredito no servidor, cortesia e cancelamento · balcão do balconista por link · modo offline do balcão · históricos e economia · caixa de avisos, avisos da escola e da plataforma · push com teto semanal · NPS · relatório mensal em PDF · estatísticas da escola, da loja, da rede e da plataforma · health score · ferramentas de suporte, segurança, auditoria, documentos legais, retenção · site de apresentação editável · demonstração comercial · MFA (obrigatório no admin, opcional nas outras áreas) · exclusão da própria conta · modo suporte só leitura.

### 5.2 Backlog decidido (⏳)

| Item | Por que ainda não | Porta pronta no código |
|---|---|---|
| **Cobrança** (pacote de dependentes, planos, inadimplência, "escola adimplente" no balcão) | Provedor ainda não escolhido (Asaas era a escolha da v1.0) | Tabelas `subscriptions`, `payments`, `webhook_events`; módulo `billing`; vagas pagas mostram "EM BREVE" |
| Revisão jurídica dos textos legais | Antes do lançamento comercial (D43) | Editor de documentos com versões (D126) |
| Ações no modo suporte (gravar em nome da pessoa) | D157 começou só leitura; cada ação entra num PR próprio | Sessão de impersonação auditada |
| MFA obrigatório por papel | Opcional no piloto (D154) | Regra em `seams.ts` |
| Limitador na borda (Upstash), Turnstile, e-mails próprios pelo Resend | Não precisa na carga atual | Portas `RateLimiter`, `BotChallenge`, `EmailSender` |
| Vitrine pública `/e/[slug]`, Google Planilha (com botão "reler"), módulos por escola, toque extra "conferi a foto" a cada N usos | Prioridade menor | — |

### 5.3 Fora de escopo (⛔)

QR code ou NFC · pagamento no app e cashback · avaliações de lojas · chat aluno ↔ loja · app nativo nas lojas de aplicativos (o produto é PWA, D29) · marketplace de cupons vendidos · integração com catraca · carteirinha física · vários idiomas · gamificação · WhatsApp oficial via API da Meta (o produto usa links `wa.me` clicados pela pessoa, D38).

### 5.4 Não objetivos

- **A plataforma não decide nada no aparelho do cliente.** Toda decisão de validação é no servidor (D31).
- **A escola não cadastra a loja.** Ela convida, e a loja completa o próprio perfil (D102).
- **A escola não recebe comissão** do pacote de dependentes no v1 (D25), para quem aprova a fila não ter interesse no resultado.

---

## 6. Visão do sistema

![Visão do sistema](diagramas/arquitetura.svg)

*Versão interativa: [diagramas/arquitetura.html](diagramas/arquitetura.html)*

| Camada | O que faz | Regra |
|---|---|---|
| `src/app/` | Rotas e adaptadores finos | Sem consulta e sem regra de negócio |
| `src/modules/<m>/` | 19 módulos: `billing`, `brand`, `counter`, `dependents`, `feedback`, `guardianship`, `history`, `identity`, `membership`, `mfa`, `notifications`, `offers`, `partners`, `privacy`, `security`, `site`, `statistics`, `support`, `tenancy` | `domain/` puro e testado · `application/` com casos de uso e DTOs zod · `infrastructure/` com Drizzle e SQL · `ui/` |
| `db/schema/` | Espelho tipado do SQL (schema `app`, fora da Data API) | Conferido contra o banco por teste (D75) |
| `supabase/migrations/` | Fonte da verdade do banco (73 migrations) | Migration aplicada nunca é editada |

**Princípios de arquitetura:**

- **O navegador nunca fala com o Supabase** (D62). Só o servidor acessa o banco, via Drizzle.
- **RLS é a segunda tranca** (D63, D76, D78). Cada requisição roda numa transação com o papel `authenticated`, e as políticas consultam `role_assignments` e `members`.
- **O caminho privilegiado é restrito** ao Auth, ao balcão, à ativação, à retenção e ao outbox.
- **Um caso de uso é uma transação**, e a linha de auditoria é gravada dentro dela.
- **Efeitos externos saem pelo outbox** (D83): o e-mail é gravado na mesma transação e entregue depois do commit, com até 5 tentativas.

---

## 7. Mapa de rotas

O endereço decide o que abre (D119, D124): `izcool.com.br` serve o site, `app.izcool.com.br` serve o app e `admin.izcool.com.br` serve só `/admin/**` e as páginas de apoio da sessão. Dentro do app, **toda rota precisa estar no mapa único `ROUTE_ACCESS`**. Uma rota fora do mapa é negada, e um teste compara o mapa com as pastas de `src/app` (D82). O proxy faz a primeira checagem; cada página, ação e rota de API confere de novo com `requireActor`.

![Mapa de rotas por área](diagramas/rotas.svg)

*Versão interativa: [diagramas/rotas.html](diagramas/rotas.html)*

### 7.1 Níveis de acesso

| Nível | Quem passa | Exemplos |
|---|---|---|
| **Público** | Qualquer pessoa | `/login`, `/ativar`, `/esqueci-senha`, `/auth/confirm`, `/termos`, `/balcao/[codigo]`, `/site/**`, `/api/health`, `/api/cron/[job]` (com segredo `Bearer`) |
| **Sessão** | Qualquer conta logada, antes de escolher perfil | `/convite`, `/escolher-perfil`, `/aceite`, `/redefinir-senha`, `/conta/senha`, `/ativar/concluir`, `/avisos` |
| **Área** | Só o perfil ativo daquela área | `/admin` (admin), `/rede` (rede), `/escola` (escola), `/parceiro` (parceiro), `/carteirinha` (membro), `/verificacao` (rede, escola, parceiro, membro) |
| **API com área** | Perfil ativo + checagem no handler | `/api/fotos` (membro, escola), `/api/logos`, `/api/lojas` (todas as áreas) |

### 7.2 Rotas por área (135 páginas e rotas de API no código)

**Membro (`/carteirinha`)**

| Rota | Função |
|---|---|
| `/carteirinha` | Cartão white-label: foto, nome, escola, código em destaque, CPF mascarado, validade, situação; card "Instalar o app" |
| `/carteirinha/beneficios`, `/[id]` | Catálogo com busca e categoria; reúne as ofertas de todas as carteirinhas ativas da conta (D140) |
| `/carteirinha/historico` | "Você já economizou R$ X" e a lista de usos |
| `/carteirinha/notificacoes` | Caixa de avisos, pergunta de NPS, botão "Ativar avisos no celular" |
| `/carteirinha/foto` | Envio da foto com guia de enquadramento |
| `/carteirinha/dados` | Pedido de correção de nome, CPF ou nascimento |
| `/carteirinha/dependentes` | Pedido de dependentes e situação das vagas |
| `/carteirinha/conta` | Minha conta: e-mail, senha, "Sou responsável por um aluno", excluir conta |

**Escola (`/escola`)**

| Rota | Função |
|---|---|
| `/escola` | Painel com primeiros passos e pendências |
| `/escola/alunos` (+ `/novo`, `/importar`, `/importar/modelo`, `/[id]`, `/[id]/editar`) | Cadastro, planilha, ficha, responsáveis, suspender |
| `/escola/funcionarios` (mesma estrutura) | Funcionários ou colaboradores (Empresa) |
| `/escola/moderacao` | Fila de fotos |
| `/escola/solicitacoes` | Pedidos de correção e de responsável |
| `/escola/dependentes`, `/[id]` | Fila e ficha de dependentes |
| `/escola/parceiros` | Lojas parceiras: convidar, pausar, retomar, encerrar |
| `/escola/ofertas` | Ofertas das lojas para aprovar ou recusar |
| `/escola/estatisticas` (+ `/relatorio`) | Números do período e PDF mensal |
| `/escola/avisos`, `/escola/notificacoes` | Escrever avisos; caixa da equipe |
| `/escola/codigos` | Códigos de ativação em lote (PDF para imprimir) |
| `/escola/config` | Logo, cor, modo de economia, WhatsApp, teto de push, com prévia ao vivo |
| `/escola/conta` | Minha conta e MFA opcional |

**Loja (`/parceiro`) e balconista (`/balcao`)**

| Rota | Função |
|---|---|
| `/parceiro` | Painel e primeiros passos |
| `/parceiro/balcao` (+ `/registros`, `/foto/[token]`) | Balcão no aparelho do dono |
| `/parceiro/historico` (+ `/exportar`) | Usos da loja, CSV, cancelar em 24 h |
| `/parceiro/estatisticas` (+ `/relatorio`) | Números e PDF mensal |
| `/parceiro/ofertas` (+ `/nova`, `/[id]`) | Ofertas |
| `/parceiro/escolas` | Instituições parceiras, aceitar ou pausar |
| `/parceiro/perfil`, `/enderecos`, `/equipe` | Loja, endereços com horário, atendentes, PIN, link do balcão, aparelhos |
| `/parceiro/notificacoes`, `/conta` | Caixa e Minha conta |
| `/balcao/[codigo]` (+ `/registros`, `/foto/[token]`) | Balcão do balconista, sem conta e sem painel (D139) |

**Rede (`/rede`):** `/rede` (unidades, comparação, "Pede atenção"), `/rede/unidades/[id]`, `/rede/relatorio`, `/rede/notificacoes`, `/rede/conta`.

**Super admin (`/admin`):** `/admin` (visão geral e "Pede atenção"), `/escolas` (+ `/nova`, `/[id]`, `/editar`, `/membros/[memberId]`), `/redes` (+ `/nova`, `/[id]`), `/parceiros` (+ `/[id]`, `/editar`), `/contas` (+ `/[id]`, com modo suporte), `/avisos`, `/financeiro`, `/estatisticas`, `/planos` (+ `/novo`, `/[id]`), `/site`, `/marca`, `/seguranca` (+ `/[id]`), `/auditoria`, `/documentos` (+ `/[tipo]`, `/[versao]`), `/retencao`, `/verificacao` (+ `/ativar`, `/recuperar`), `/conta`, `/suporte/encerrar`.

**APIs:** `/api/fotos/[photoId]`, `/api/logos/[schoolId]/[file]`, `/api/lojas/[partnerId]/[file]`, `/api/site-assets/[file]`, `/api/brand-icon/[slot]/[size]`, `/api/cron/[job]` (jobs `outbox`, `maintenance`, `photos`, `retention`, `push`, `monthly-report`), `/api/push/signal`, `/api/health`.

---

## 8. Requisitos funcionais e regras de negócio

### 8.1 Contas, acesso e perfis

| Código | Regra | Origem |
|---|---|---|
| RN-001 | **Login único** por e-mail ou CPF + senha. O sistema descobre os perfis e leva cada um à própria área; com mais de um perfil, abre `/escolher-perfil` | D64 |
| RN-002 | O perfil ativo fica num cookie assinado e ligado à conta. Cada requisição confere se a sessão do Auth ainda existe; revogar é apagar a sessão | D81, D82 |
| RN-003 | Limites de login: 8 tentativas por conta e por IP a cada 15 min, 120 por IP, teto de 60 por conta. E-mail e CPF da mesma pessoa gastam o mesmo limite | D98 |
| RN-004 | Recuperação de senha: 3 por conta e 20 por IP por hora, teto global de 200 e-mails por hora. A resposta é sempre a mesma | D98 |
| RN-005 | **Links de e-mail abrem uma tela intermediária** (`/auth/confirm` com botão "Continuar"); a troca por sessão só acontece no POST | D79 |
| RN-006 | **Link de acesso nunca aparece para operador** (escola, admin). Convites saem por e-mail; o caminho sem e-mail é o código de ativação impresso | D71 |
| RN-007 | No Gmail, pontos e `+sufixo` não criam outra conta | D114 |
| RN-008 | A pessoa troca o próprio e-mail no máximo 1 vez a cada 30 dias, com a senha atual; o link vai só para o e-mail novo | D115 |
| RN-009 | Quem perdeu e-mail e senha pede troca assistida: a escola confere CPF e nascimento pessoalmente e pede ao super admin | D116 |
| RN-010 | **MFA (TOTP) obrigatório para o super admin**, com 10 códigos de recuperação de uso único; 5 tentativas de código por 15 min | D120 |
| RN-011 | MFA opcional para coordenação, rede e loja. Uma vez ativado, não há botão para desligar (só por script de suporte) | D154 |
| RN-012 | A pessoa exclui a própria conta com um código de 6 números enviado ao e-mail (vale 15 min, morre no 5º erro). Quem tem papel ativo ou carteirinha de menor não exclui por ali | D148 |
| RN-013 | Termos versionados: aceite com versão, data, IP, navegador e hash do texto. Texto novo pede novo aceite em `/aceite`, conforme escolhido na publicação | D42, D126 |

### 8.2 Instituições, redes e planos

| Código | Regra | Origem |
|---|---|---|
| RN-020 | Só o super admin cria instituições (com ou sem rede), escolhe o plano e o limite de membros, e cria a primeira coordenação. O convite sai pelo outbox na mesma transação | D83 |
| RN-021 | **Tipo do cliente: Escola ou Empresa.** Na Empresa, aluno e funcionário viram "colaborador" e a coordenação vira "RH". Só as palavras mudam; rotas e dados são os mesmos | D143 |
| RN-022 | A rede é opcional e some da interface quando não existe. O super admin cria a rede e a primeira pessoa administradora numa transação só | D02, D146 |
| RN-023 | **A rede só lê contagens por unidade**; não lê dados de pessoas pelo RLS | D99 |
| RN-024 | O super admin edita escolas e lojas com **motivo obrigatório** (10 a 500 caracteres). O limite de membros nunca fica abaixo dos ativos. Identificador e prefixo da carteirinha só mudam enquanto a escola não tem membros | D133 |
| RN-025 | Planos e valores são configurados em `/admin/planos` (nome, preço, limite, até 8 itens, "Mostrar no site"). Plano em uso não é apagado | D132 |
| RN-026 | Configurações da escola: só a coordenação altera (logo, cor, modo de economia, WhatsApp, teto semanal de push de 0 a 7). A secretaria vê sem salvar | D91, D150 |
| RN-027 | Liga e desliga por instituição, só pelo super admin: dependentes (`dependents_enabled`) e modo offline do balcão por loja | D144, D156 |

### 8.3 Cadastro de membros e importação

| Código | Regra | Origem |
|---|---|---|
| RN-030 | A escola cadastra **alunos e funcionários** como titulares. A mesma pessoa pode ser funcionária de uma escola e aluna de outra, **nunca as duas na mesma escola**. Conflito na planilha é recusado com aviso | D48, D49 |
| RN-031 | Cada membro tem um **código individual** (`PREFIXO-XXXXX`), inclusive dependentes | D05 |
| RN-032 | **CPF guardado cifrado (AES-GCM com id de chave) + HMAC** com chave própria para busca. Na tela, sempre mascarado. CPF digitado na busca não vai para a URL | D72, D77, D98 |
| RN-033 | **Validade obrigatória para aluno**, sugerida como 31/12 do ano letivo. Funcionário não tem validade | D138 |
| RN-034 | **Importação idempotente** pela chave (escola, CPF): reimportar atualiza, nunca duplica. Modos `upsert` e `full_sync`; no `full_sync`, quem sumiu da lista é **suspenso, nunca apagado**. Antes de confirmar, a escola vê o resumo ("12 novos, 180 atualizados, 7 serão suspensos") | D11 |
| RN-035 | A importação conserta o que o Excel estraga (ex.: `gmailcom` → `gmail.com`) e não bloqueia a linha por e-mail, que é opcional | D129 |
| RN-036 | A planilha de alunos aceita até 2 responsáveis (nome, e-mail, parentesco) | D135 |
| RN-037 | A escola edita matrícula, curso, turma, validade e celular a qualquer momento. **Nome, CPF, nascimento e e-mail só enquanto a pessoa não ativou a conta**; depois, só por pedido da própria pessoa | D128 |
| RN-038 | Pedido de correção: o membro pede em `/carteirinha/dados`; a escola aprova ou recusa (com motivo) em `/escola/solicitacoes`. O valor pedido vai cifrado | D88 |
| RN-039 | Códigos de ativação em lote: até 500 por vez, só para cartões ativos e sem conta, com turma opcional; só o HMAC do código é guardado | D87 |

### 8.4 Primeiro acesso, foto e moderação

![Primeiro acesso do membro](diagramas/ativacao.svg)

*Versão interativa: [diagramas/ativacao.html](diagramas/ativacao.html)*

| Código | Regra | Origem |
|---|---|---|
| RN-040 | Dois caminhos: **convite por e-mail** ou **código impresso**. Em `/ativar`, a pessoa informa código + CPF + nascimento | D12, D71 |
| RN-041 | **A ativação por código não liga na hora:** cria um vínculo pendente de 24 h e manda um link ao e-mail informado. A carteirinha só é ligada quando o dono da caixa abre o link. E-mail errado não captura a carteirinha | D80 |
| RN-042 | No primeiro acesso: senha + aceite dos Termos de Uso e da Política de Privacidade | D42 |
| RN-043 | **Sem foto aprovada, sem desconto.** A pessoa vê o catálogo, mas o balcão recusa com `foto_pendente` | D08 |
| RN-044 | Só o próprio membro (ou o responsável, para menor) envia a foto, e só com o cartão ativo. O servidor confere o tipo pelos bytes (JPEG, PNG, WebP), até 5 MB e 16 MP, 10 envios por hora, recorta 4:5 e regrava em WebP sem metadados | D89, D101, D134 |
| RN-045 | A escola aprova ou recusa com motivo (rosto não visível, foto de grupo, óculos escuros, boné, baixa qualidade, filtro, conteúdo impróprio, não é a pessoa). O membro é avisado na caixa | D09, D145 |
| RN-046 | Fotos ficam em bucket privado e são servidas só por `/api/fotos/<id>`, que confere login, limite (600 a cada 15 min) e acesso a cada pedido | D90 |

### 8.5 Carteirinha e carteirinha salva

| Código | Regra | Origem |
|---|---|---|
| RN-050 | Carteirinha **white-label**: logo e cor da escola, "by izcool pass" discreto; código em destaque | D35 |
| RN-051 | A carteirinha é uma "ilha clara" mesmo no tema escuro | D68 |
| RN-052 | **Carteirinha salva:** o aparelho guarda nome, escola, cor, código, validade e situação para mostrar sem internet, **nunca a foto nem o CPF**, com o aviso de que pode estar desatualizada. Apagada ao sair da conta e depois de 30 dias sem abrir online. Só para membros | D93 |
| RN-053 | PWA instalável, com início em `/login` e um service worker que só guarda a página offline estática | D92, D109 |
| RN-054 | Aluno em duas escolas: o catálogo reúne as ofertas de todas as carteirinhas ativas da conta, mostrando a escola de cada oferta | D140 |

### 8.6 Dependentes e responsáveis

![Ciclo de vida do dependente](diagramas/dependente.svg)

*Versão interativa: [diagramas/dependente.html](diagramas/dependente.html)*

| Código | Regra | Origem |
|---|---|---|
| RN-060 | Todo titular (aluno ou funcionário) pode pedir dependentes; dependente não tem dependente. **A função só existe na instituição em que o super admin a ligou** | D144 |
| RN-061 | **Até 4 dependentes:** as vagas grátis vêm da configuração da escola; o pacote pago tem 2 vagas e mostra "EM BREVE" até a cobrança | D07, D23, D144 |
| RN-062 | O pedido traz nome, CPF, nascimento, parentesco ("Outro" pede descrição) e, para 18 anos ou mais, e-mail. A lista de parentescos inclui "Amigo(a)" e "Outro" | D20, D144 |
| RN-063 | **A escola aprova todo dependente**; recusar exige motivo. A escola recebe e-mail e o titular vê um botão `wa.me` com a mensagem pronta | D04, D38 |
| RN-064 | **O CPF do dependente fica travado 6 meses após a aprovação, e a trava é da vaga**, não da pessoa: remover o dependente não libera a vaga antes do prazo | D10 |
| RN-065 | Aprovado: carteirinha com código próprio. **18 anos ou mais recebe convite de login próprio; menor aparece na troca de perfil do titular.** A foto passa pela moderação normal | D03, D144 |
| RN-066 | **Titular suspenso → dependentes suspensos juntos, inclusive os pagos, sem estorno.** O dependente volta só por decisão da escola, com o titular ativo | D18, D144 |
| RN-067 | O aviso da perda em cascata precisa aparecer no termo, na tela de pagamento (quando houver cobrança), na notificação ao titular e na notificação a cada dependente | PRD v1 §4.5, D145 |
| RN-068 | O público das ofertas do dependente segue o titular (dependente de aluno vê `todos` e `alunos`; de funcionário vê `todos` e `funcionarios`) | D144 |
| RN-069 | **Responsável:** conta ligada à carteirinha de um aluno menor, até 2 por aluno, sem carteirinha nem vaga. Só a escola liga (ou aprova um pedido feito em Minha conta, com resposta sempre igual). Vale enquanto o aluno tem menos de 18 anos e a carteirinha está ativa ou suspensa | D134–D136 |

### 8.7 Lojas parceiras e parcerias

![Ciclo de vida da parceria](diagramas/parceria.svg)

*Versão interativa: [diagramas/parceria.html](diagramas/parceria.html)*

| Código | Regra | Origem |
|---|---|---|
| RN-070 | **A escola convida, a loja se completa.** O convite tem 3 campos: nome, e-mail do responsável, categoria | D102 |
| RN-071 | E-mail novo cria a loja já ativa, a conta do responsável e a parceria ativa. E-mail de quem já é dono de uma loja cria só uma parceria pendente, que a loja aceita | D102 |
| RN-072 | **A resposta à escola é sempre a mesma** ("Convite enviado", "Aguardando a loja"), para a escola não descobrir quais e-mails são de lojistas. O convite expira em 30 dias; só a escola que enviou pode reenviar | D102, CONTEXT |
| RN-073 | A loja aceita ou pausa; a escola pausa, retoma ou encerra; o super admin pausa ou bloqueia a loja inteira. Toda mudança fica em `partnership_status_history` | D102, D142 |
| RN-074 | O dono escreve perfil (CNPJ só uma vez; site só https; ticket médio de R$ 0,01 a R$ 100.000,00), endereços com horário (sempre um principal) e atendentes | D102 |
| RN-075 | **PIN do atendente:** 4 números; repetidos, sequências e os mais comuns são recusados. Guardado só como HMAC(loja ‖ PIN), único entre os ativos. Atendente é suspenso, nunca apagado | D102 |
| RN-076 | **Link do balcão:** `/balcao/<código>` com 10 caracteres aleatórios (cerca de 50 bits), nunca o nome da loja. O dono troca o link quando quiser, e todos os aparelhos ligados saem | D139 |
| RN-077 | **Código pessoal do atendente:** 8 caracteres, mostrado uma vez só. Libera um aparelho por 30 dias depois do último turno; o dono vê e desliga aparelhos | D139 |
| RN-078 | **O parceiro nunca vê** CPF completo, e-mail ou telefone. Vê foto, nome, escola, situação, código, nascimento e as visitas naquela loja | D39 |

### 8.8 Ofertas

| Código | Regra | Origem |
|---|---|---|
| RN-080 | A loja cria ofertas para uma **parceria ativa**. Tipo de desconto: percentual, valor fixo, brinde ou combo | D103 |
| RN-081 | **Nove tipos de oferta:** | D103, D149 |

| Tipo | Regra | Push automático |
|---|---|---|
| `permanente` | Desconto base, não expira | Não |
| `relampago` | Início e fim obrigatórios, até 14 dias | Sim, ao publicar |
| `evento` | Início e fim obrigatórios, até 31 dias | Sim |
| `estoque_limitado` | Primeiros N (1 a 10.000); `esgotado` ao acabar; cancelar devolve a unidade | Sim |
| `aniversario` | Vale no mês do aniversário, 1 vez por ano por pessoa (limite fixo) | Dia 1 do mês, pelo cron |
| `primeira_visita` | 1 vez por pessoa, só para quem nunca usou a loja (limite fixo) | Sim, só para quem nunca usou |
| `reconquista` | Só quem já usou e não volta há N dias (30 a 180, padrão 60) | Pelo cron, 1 vez por ausência |
| `horario_morto` | Menos de 7 dias da semana ou uma faixa de horário | Opcional ("Avisar os membros") |
| `progressiva` | A cada N usos (2 a 10), o próximo tem desconto maior | Não |

| Código | Regra | Origem |
|---|---|---|
| RN-082 | **Regras de limite:** `per_day` (padrão, 1 por dia), `unlimited`, `per_week`, `per_month`, `per_semester`, `per_year`, `once_ever`, `cooldown` (1 a cada X horas), `total_pool`. Escopo `member` (padrão) ou `family`. Semana começa na segunda; semestres jan–jun e jul–dez, no fuso da escola | PRD v1 §6.1, D103, D104 |
| RN-083 | Público da oferta: `todos`, `alunos` ou `funcionarios` | D103 |
| RN-084 | **Aprovação:** segue o modo da plataforma (automático publica na hora; manual espera). Só a coordenação aprova ou recusa; **recusar exige motivo** (3 a 280 caracteres) que a loja lê | D16, D103 |
| RN-085 | **Oferta recusada volta para análise quando a loja a edita**, para uma recusa não ser contornada por uma edição mínima | D103 |
| RN-086 | **Teto mensal de promoções:** 4 por loja por mês (padrão), contando toda oferta que não é `permanente` | D16, D70 |
| RN-087 | O tipo não muda depois de criado. Datas valem no fuso da escola | D103 |
| RN-088 | Catálogo do membro: só ofertas ativas, aprovadas, não encerradas, de parceria e loja ativas | D103 |

### 8.9 Balcão: validação

![Fluxo do balcão](diagramas/balcao.svg)

*Versão interativa: [diagramas/balcao.html](diagramas/balcao.html)*

| Código | Regra | Origem |
|---|---|---|
| RN-090 | **O servidor decide, sempre.** O aparelho envia identificador + oferta e recebe aprovado ou negado. A mesma função pura roda na consulta e na confirmação | D31, D104 |
| RN-091 | **Turno por PIN:** o PIN sozinho identifica o atendente. O turno acaba com 30 min parado ou 12 h no total; loja pausada ou bloqueada não abre turno | D104 |
| RN-092 | Erros de PIN: 10 por loja e 20 por conta em 15 min travam o balcão, com alerta crítico. No link do balcão, 20 tentativas por aparelho em 15 min | D104, D139 |
| RN-093 | **Campo único aceita CPF ou código.** A busca procura só em escolas com parceria ativa com a loja; fora disso, responde "não encontrado" sem nome nem foto | D06, D104 |
| RN-094 | **Antivarredura:** por atendente, bloqueio após 5 buscas sem resultado em 15 min ou 120 buscas por hora; por loja, 20 sem resultado em 15 min ou 600 por hora. Alerta para a loja e para o super admin | D66, D104 |
| RN-095 | Cada consulta grava `redemption_attempts` com um HMAC próprio, que não pode ser cruzado com o cadastro | D104 |
| RN-096 | **Resposta:** nome, código, nascimento, tipo, escola, validade, Nª visita e o veredito de cada oferta. **Nunca o CPF.** A foto vem por link de 10 min, preso ao turno, sem cache | D39, D40, D104 |
| RN-097 | CPF com mais de uma carteirinha (aluno em duas escolas): uma lista para escolher antes do veredito | D140 |
| RN-098 | **Motivos de recusa** (exibidos sempre, apontando para a escola, sem acusar o cliente): `nao_encontrado`, `foto_pendente`, `dependente_nao_aprovado`, `aluno_suspenso`, `vinculo_encerrado`, `matricula_cancelada`, `carteirinha_vencida`, `escola_inativa`, `parceria_encerrada`, `promocao_encerrada`, `fora_do_horario`, `esgotado`, `limite_atingido` (com a data em que libera) e `offline_expired` | `verdict.ts` |
| RN-099 | **Confirmar** trava a linha da oferta e repete o veredito; se mudou, vira vermelho. O mesmo uso repetido pelo mesmo atendente em 10 s devolve o primeiro registro | D104 |
| RN-100 | **Modo de valor:** estimado (ticket médio) ou real (digitado, obrigatório, maior que zero, até o maior entre 10 × ticket médio e R$ 5.000,00). Economia em centavos inteiros; brinde e combo contam sem valor | D15, D104 |
| RN-101 | **Cortesia:** o atendente pode liberar uma vez por pessoa, só quando o único problema é administrativo (`aluno_suspenso` ou `carteirinha_vencida`), nunca a foto. A escola é avisada | D104 |
| RN-102 | **Cancelamento em 24 h** com motivo (3 a 280 caracteres): o atendente cancela só os usos que registrou; o dono cancela qualquer uso da loja pelo Histórico. Nada é apagado; o cancelamento devolve limite, estoque e cortesia | D13, D67, D147 |
| RN-103 | Tela de resultado legível em 2 segundos, a um metro: faixa de veredito saturada (menta ou vermelho) emoldurando cartões claros; a foto não desbota na recusa | D54, D108, D123 |

### 8.10 Balcão offline

![Balcão offline](diagramas/offline.svg)

*Versão interativa: [diagramas/offline.html](diagramas/offline.html)*

| Código | Regra | Origem |
|---|---|---|
| RN-110 | Só nos aparelhos do link do balcão e **só nas lojas em que o super admin ligou o modo** (desligado por padrão, auditado) | D156 |
| RN-111 | Com internet, o aparelho baixa a cada hora uma lista das carteirinhas válidas na loja: **só o HMAC do código (chave nova a cada lista), o primeiro nome, o tipo e a validade**, mais as ofertas. **Nunca CPF, nome completo ou foto** | D156 |
| RN-112 | A lista vale 24 h e é apagada quando a loja perde o modo, quando o link ou o aparelho é revogado, quando vence ou quando o turno acaba | D156 |
| RN-113 | Sem internet: **só o código funciona**, sem foto; o uso fica pendente, até 50 pendentes e até o fim do turno | D156 |
| RN-114 | Na volta: o servidor decide cada pendente com as mesmas regras (horário e validade pelo momento do uso; limites pelo histórico atual). Recusado vira `offline_invalidated`, sem penalidade, e **avisa a loja e a escola** sem nome nem CPF. Uso com mais de 24 h é recusado; reenviar não duplica | D156 |
| RN-115 | **Risco aceito pelo dono:** quem roubar o aparelho pode descobrir códigos ativos e primeiros nomes testando combinações | D156 |

### 8.11 Históricos e economia

| Código | Regra | Origem |
|---|---|---|
| RN-120 | **Membro:** só os usos do cartão em uso. O topo mostra "Você já economizou R$ X", calculado por consulta agregada; cancelados aparecem como cancelados e não somam; tentativas negadas não aparecem | D105 |
| RN-121 | Uso de loja ou oferta que deixou de existir continua na lista como "Loja parceira" e "Benefício que não está mais disponível", para o número mostrado aos pais não mudar | D105 |
| RN-122 | **Loja:** usos da própria loja por período (padrão 30 dias, no máximo 366), com código da carteirinha (nunca o CPF), exportação CSV e cancelamento em 24 h | D105, D147 |

### 8.12 Avisos, push e NPS

| Código | Regra | Origem |
|---|---|---|
| RN-130 | **Caixa de avisos** do membro: avisos automáticos gravados na mesma transação da decisão (foto, correção, dependente, suspensão). Menor: o responsável ou o titular recebe junto. Texto sem CPF nem nome completo | D145 |
| RN-131 | **Aviso da escola:** só a coordenação escreve (título 2–120, texto 2–500, sem link), para todos, só alunos, só funcionários ou só dependentes; no máximo 3 por semana, e no máximo 1 deles com push | D145, D155 |
| RN-132 | **Push com teto semanal global por pessoa**, somando todas as lojas: padrão 2, a escola edita de 0 a 7, até o teto máximo da plataforma. Estourou, o aviso não é gravado, mas a oferta continua no catálogo. Respeita a preferência da pessoa | D17, D150, D155 |
| RN-133 | **Avisos do super admin:** "Sistema" (manutenção, segurança) sempre envia push, sem teto; "Comunicado" respeita teto e preferência. Mostra antes quantas contas e aparelhos vão receber | D155 |
| RN-134 | O super admin pausa o push por tipo (ofertas, aniversário, reconquista, avisos da escola, comunicados) ou todos; "Sistema" nunca pausa | D155 |
| RN-135 | No máximo 10 aparelhos por conta; aparelho que responde 404/410 é apagado; só hosts de push conhecidos (contra SSRF) | D150 |
| RN-136 | **NPS de 1 toque** depois de um uso aprovado (não cortesia): "Você indicaria <loja>?" de 0 a 10, no máximo 1 pergunta por loja a cada 30 dias. **A nota nunca fica ligada à pessoa.** Exibido só com 5 respostas ou mais | D152 |

### 8.13 Estatísticas e relatórios

| Código | Regra | Origem |
|---|---|---|
| RN-140 | **Só números somados**, nunca a lista de pessoas, em todas as estatísticas | D105, D141 |
| RN-141 | Períodos: 7, 30 (padrão) ou 90 dias, ou "este mês" (desde o dia 1, fuso de São Paulo), com variação contra o período anterior | D95, D141 |
| RN-142 | **Rede:** por unidade, carteirinhas ativas contra o limite, ativação, validações, economia, fotos na fila (e quantas há mais de 48 h), lojas; comparação de unidades e "Pede atenção" | D94–D96 |
| RN-143 | **Super admin:** clientes e carteirinhas, uso e economia, ranking (5 escolas, 5 lojas, 5 ofertas), parcerias novas, encerradas e pausadas; filtro por escola, loja ou rede; bloco Negócio e health score | D141, D151 |
| RN-144 | **Relatório mensal em PDF** da escola e da loja (mês atual e os 12 anteriores). Nos dias 1 a 3, o cron avisa coordenação e donos de loja na caixa e por e-mail, uma vez por mês | D153 |

### 8.14 Super admin: suporte, segurança e conformidade

![Modo suporte](diagramas/suporte.svg)

*Versão interativa: [diagramas/suporte.html](diagramas/suporte.html)*

| Código | Regra | Origem |
|---|---|---|
| RN-150 | **Endereço próprio** (`admin.izcool.com.br`), com sessão própria e MFA obrigatório | D119, D120 |
| RN-151 | `/admin/contas`: busca por e-mail, nome, CPF (pelo HMAC, nunca exibido) ou código; ações de suporte (nova senha, sessões, e-mail, suspender, convite, desbloqueio) com senha da admin e limite por hora | D117 |
| RN-152 | **Modo suporte:** "Ver como esta pessoa" com motivo (10 a 500 caracteres) e a própria senha. **30 minutos fixos**, 1 por admin, faixa vermelha permanente. Nunca outro super admin, conta suspensa ou convidada. **Nada grava em nome do alvo** (proxy, guard e banco em modo só leitura). O alvo não é avisado. Auditoria do início, de cada página vista e do fim | D157 |
| RN-153 | `/admin/seguranca` lista eventos de segurança (inclusive erros de servidor com o código que a pessoa vê); o admin marca alertas como verificados com motivo | D118, D137 |
| RN-154 | `/admin/auditoria`: log imutável com indicador de integridade da cadeia | D118, D126 |
| RN-155 | `/admin/documentos`: Termos de Uso, Política de Privacidade, Contrato da escola e Termo do parceiro, com versão agendada e escolha de novo aceite | D126 |
| RN-156 | `/admin/site` e `/admin/marca`: textos e imagens do site (só texto, sem HTML) e ícones por endereço (App, Admin, Site, Teste) | D130, D131 |
| RN-157 | Demonstração comercial em `demo.izcool.com.br`: um botão por perfil, fotos fictícias, reset diário às 3h | D121, D122 |

### 8.15 LGPD, retenção e exclusão

| Código | Regra | Origem |
|---|---|---|
| RN-160 | **Retenção:** 12 meses depois do fim da matrícula (cancelada ou formada), o cadastro é apagado (**a linha, não os campos**) | D56, D57 |
| RN-161 | **O histórico de uso sobrevive** ao apagamento, sem nome nem código, e fica uma **lápide** com o HMAC do CPF | D58, D59, D100 |
| RN-162 | O expurgo é manual no piloto; o cron `retention` existe e fica desligado até `RETENTION_CRON_ENABLED=on` | D60 |
| RN-163 | Apagar um cadastro também apaga a conta de acesso que ficou sem uso | D101 |
| RN-164 | `redemptions` e `audit_logs` são particionadas por ano e guardadas por 5 anos | D97 |
| RN-165 | Logs passam pelo filtro de dados pessoais; métricas e erros vão sem dado pessoal | D111 |

---

## 9. Requisitos não funcionais

| Área | Requisito | Origem / verificação |
|---|---|---|
| **Desempenho** | Tela verde do balcão em menos de 2 s; Lighthouse ≥ 90 em 4G real na carteirinha | Aceite do dia 7 (PRD v1 §15) |
| | Estatísticas por consultas somadas com índices; nada de `COUNT(*)` ao vivo sem índice; sem N+1 | Regras de banco do projeto |
| **Segurança** | Isolamento entre escolas por RLS, com teste automatizado ("escola A não lê escola B") | D32, `rls-isolation.test.ts` |
| | Toda mutação confere o dono (anti-IDOR); acesso a variáveis de ambiente só por `serverEnv()` | Regras AppSec |
| | Rate limit em endpoints públicos, de autenticação e de formulário | D98, D104, D139 |
| | Upload: conferência dos bytes e reprocessamento; buckets privados | D89, D90 |
| | Sem `dangerouslySetInnerHTML`; CPF sempre mascarado | Regras AppSec |
| | Chaves de cookie e de PII em chaveiros com `kid`, sem cair para a chave de serviço | D74 |
| | Nova função SQL: guarda interna, `search_path` fixo, permissão revisada | Checklist do PR |
| **Disponibilidade** | `GET /api/health` (sem cache) para o monitor externo; tela `/manutencao` | D111 |
| | Outbox com 5 tentativas e espera exponencial; cron como rede de segurança | D83 |
| **Observabilidade** | Sentry (erros) e PostHog (métricas) pela própria origem, sem dado pessoal; eventos de segurança no admin | D111, D118 |
| **Acessibilidade** | HTML semântico, teclado e ARIA; alvos de toque de 44 px; um `<h1>` por rota; situação sempre com cor + ícone + texto | Regras de frontend |
| **Usabilidade** | Toda tela vazia diz por que está vazia e qual é o próximo passo | D55 |
| | Painéis no celular: barra superior com menu e barra inferior com as 4 páginas principais | D85 |
| **Compatibilidade** | PWA instalável em iPhone e Android; testado a 390 px e 1280 px | D92, definição de pronto |
| **Idioma** | Interface em pt-BR ("você", sem "!"); código em inglês | Regras do projeto |
| **Fuso** | Datas da escola no fuso da escola; períodos da plataforma no fuso de São Paulo | D103, D141 |
| **Manutenibilidade** | Componentes com menos de 120 linhas, arquivos com menos de cerca de 300; TypeScript estrito; `npm run boundaries` impõe as camadas | D36 |
| **Marca** | Identidade izcool pass v1.3 (cobalto `#1A4BFF`, menta `#2EC4B6` para sucesso); estilo só por tokens | D86, D123 |

---

## 10. Modelo de dados

A fonte da verdade são as migrations SQL (`supabase/migrations/`, 73 arquivos). O espelho tipado fica em `db/schema/`. Todas as tabelas ficam no schema `app`, fora da Data API do Supabase.

| Domínio | Tabelas principais | Observação |
|---|---|---|
| **Identidade e acesso** | `accounts`, `role_assignments`, `consents`, `legal_document_drafts`, `mfa_recovery_codes`, `account_deletion_codes`, `impersonation_sessions` | Conta + papéis (D64); aceites versionados |
| **Tenancy e comercial** | `networks`, `schools`, `school_settings`, `plans`, `platform_prices`, `subscriptions`, `payments`, `webhook_events` | `schools.network_id` pode ser nulo; `schools.kind` = school ou company |
| **Membros** | `members`, `student_details`, `employee_details`, `member_photos`, `activation_codes`, `change_requests`, `import_jobs`, `import_job_errors`, `member_erasures` | `members` é **uma tabela só** para titular e dependente (D30) |
| **Família** | `dependent_slots`, `dependent_links`, `guardianships`, `guardian_requests` | A trava de 6 meses é da vaga (`dependent_slots`) |
| **Lojas** | `partner_categories`, `partners`, `partner_locations`, `partner_staff`, `counter_links`, `counter_devices`, `counter_device_staff`, `partnerships`, `partnership_status_history`, `benefits` | Loja fora do tenant; parcerias N:N |
| **Operação do balcão** | `redemptions` (particionada por ano), `redemption_attempts`, `courtesy_grants`, `offline_sync_receipts` | `redemptions` é **somente acréscimo**: é o ativo do produto |
| **Comunicação** | `notifications`, `school_notices`, `notification_sends`, `push_subscriptions`, `platform_push_settings`, `outbox` | |
| **Feedback e relatórios** | `nps_asks`, `nps_responses`, `monthly_report_notices` | `nps_responses` não guarda o membro |
| **Segurança** | `audit_logs` (particionada), `security_events`, `rate_limit_hits` | |
| **Site** | `site_settings`, `brand_icons` | |

**Invariantes de dados que o banco garante** (constraints, gatilhos e RLS, não só o app): CPF único por escola · até 2 responsáveis por aluno · PIN único entre atendentes ativos · regras dos tipos de oferta (`benefits_enforce_rules`) · transições de parceria (`partnerships_guard`) · prefixo da carteirinha imutável depois do primeiro membro · FKs com `ON DELETE RESTRICT` por padrão e índice em toda FK.

---

## 11. Monetização e modelo de negócio

### 11.1 Instituição

Os planos são configurados em `/admin/planos` (D132). A tabela de referência da v1.0:

| Plano | Membros | Preço por mês |
|---|---|---|
| Essencial | até 200 | R$ 50 |
| Crescimento | até 500 | R$ 120 |
| Rede | até 1.000 | R$ 220 |
| Rede+ | acima de 1.000 | sob consulta |

**A loja nunca paga** (D22).

### 11.2 Pacote de dependentes, o modelo de negócio (D26)

| Ciclo | Preço | Desconto |
|---|---|---|
| Mensal | R$ 9,90 | — |
| Semestral | R$ 49,90 | 16% |
| Anual | R$ 89,90 | 24% |

- Vendido como **pacote de 2 vagas**, não por dependente (D23). O ciclo é escolhido pela escola (D24).
- O titular paga direto à plataforma; a escola não recebe comissão no v1 (D25).
- **Previsto, a construir com a cobrança:** 30 dias de teste grátis; assinatura → webhook confirma → dependentes entram na fila; inadimplência: 2 lembretes, depois suspende **só os dependentes pagos, nunca o titular**; ciência obrigatória da perda sem estorno na tela de pagamento.

### 11.3 A conta que orienta o produto

> Escola de 200 alunos: **R$ 50 por mês** de assinatura.
> Se 20% dos alunos comprarem o pacote: 40 × R$ 9,90 = **R$ 396 por mês** do mesmo cliente.
> **O pacote de dependentes vale 8 vezes a assinatura da escola.**

Consequência: o fluxo de compra do pacote precisa ser tão bom quanto a carteirinha, com um card permanente "traga sua família", e não uma tela escondida no perfil.

---

## 12. Integrações e dependências externas

| Serviço | Uso | Situação |
|---|---|---|
| **Supabase** (Postgres, Auth, Storage, Vault) | Banco, login, MFA, imagens, segredos | ✅ Projetos de teste, produção (São Paulo) e demo |
| **Vercel** | Hospedagem, cron, domínios | ✅ |
| **Cloudflare** | DNS de `izcool.com.br` | ✅ |
| **SMTP próprio no Supabase (Resend)** | Convites, recuperação, verificação | ⚠️ Pré-requisito: o e-mail embutido do Supabase só entrega para a equipe do projeto. Sem SMTP, o acesso de aluno funciona pelo código impresso |
| **Resend (API direta)** | Código de exclusão de conta, avisos de segurança | ✅ Parcial; templates próprios no backlog |
| **Web Push (VAPID)** | Avisos no celular | ✅ Só com as chaves configuradas |
| **Sentry, PostHog** | Erros e métricas, sem dado pessoal | ✅ |
| **UptimeRobot** | Monitor externo | ✅ |
| **Provedor de pagamento** (Asaas ou outro) | Cobrança | ⏳ Não escolhido |
| **Upstash, Cloudflare Turnstile** | Limitador na borda, desafio anti-robô | ⏳ Portas prontas |
| **API da KNN** | Sincronizar matrículas | ⏳ Se surgir; o schema já tem `external_id` e `source` |

---

## 13. Riscos

| # | Risco | Impacto | Probabilidade | Mitigação / situação |
|---|---|---|---|---|
| R1 | Atendente varre CPFs para colher nome e foto | Alto (vazamento com a nossa assinatura) | Média | Busca só em parcerias ativas, nunca devolve CPF, limites por atendente e por loja, alerta (RN-093 a RN-095) |
| R2 | Foto como único fator: atendente não confere o rosto | Médio | Média | Foto grande, moderação obrigatória, nascimento na tela; toque extra "conferi a foto" no backlog |
| R3 | Sem cobrança, o modelo de negócio não se prova | Alto | Certa até a escolha do provedor | Painel Negócio pronto (D151); vagas pagas em "EM BREVE" |
| R4 | Textos legais sem revisão jurídica | Alto no lançamento comercial | — | Revisão antes do lançamento (D43); editor com versões (D126) |
| R5 | Excesso de push faz o aluno desinstalar | Médio | Alta sem teto | Teto global por pessoa e pausas do admin (RN-132 a RN-134) |
| R6 | Aparelho do balcão offline roubado | Baixo/médio | Baixa | **Risco aceito** (D156): só HMAC do código e primeiro nome; modo desligado por padrão |
| R7 | Lojas param de usar a rede | Alto (a rede perde valor) | Média | Relatório mensal em PDF, NPS, tipos de oferta exclusivos, histórico de pausas |
| R8 | Riscos aceitos no piloto | Médio | — | Sem backup automático (cadastro reimportável por CSV), erros guardados por 1 hora na Vercel, uma única pessoa com acesso às contas |
| R9 | Dependência do e-mail do Supabase | Alto para ativação | Alta sem SMTP | SMTP próprio é pré-requisito; código impresso como alternativa |
| R10 | `npm audit` em dependência de desenvolvimento (esbuild via drizzle-kit) | Baixo | — | **Risco aceito**: só roda na máquina do desenvolvedor; o CI audita só produção |

---

## 14. Situação e roadmap

### 14.1 Entregue

| Fase | Entrega | Decisões |
|---|---|---|
| 1–2 | Base: schema `app`, RLS, grants, funções travadas, CI | D61–D63, D75–D78 |
| 3 | Contas, perfis, login, convite, ativação por código, mapa de rotas | D64, D71, D79–D82 |
| 4 | Super admin: escolas, convite pelo outbox | D83 |
| 5 | Cadastro, importação CSV, códigos de ativação, pedidos de correção | D87, D88 |
| 6 | Foto e moderação, carteirinha, configurações, PWA, carteirinha salva | D89–D93 |
| — | Painel da rede, partições anuais, auditoria de segurança, retenção LGPD | D94–D101 |
| 7a / 7b | Rede de parceiros; ofertas e catálogo | D102, D103 |
| 8 / 9 | Balcão; históricos | D104, D105 |
| Piloto | Ajustes de UX, admin próprio com MFA, demo, site, documentos legais, edição de cadastros | D106–D138 |
| Pós-piloto | Balcão por link, aluno em duas escolas, estatísticas, histórico de pausas, cliente Empresa, dependentes, caixa de avisos, redes, cancelamento pelo dono, exclusão de conta | D139–D148 |
| Pós-piloto | 9 tipos de oferta, push com teto, Negócio e health score, NPS, PDF mensal, MFA opcional, central de avisos, offline, modo suporte | D149–D157 |

### 14.2 Próximos passos, por impacto no negócio

1. **Cobrança:** escolher o provedor, pacote de dependentes, planos, inadimplência, "escola adimplente" no balcão ([Q2](#16-questões-em-aberto)).
2. **Revisão jurídica** dos textos legais, antes do lançamento comercial.
3. **SMTP próprio** em produção, para convites por e-mail chegarem a todos.
4. **Ações do modo suporte**, uma a uma, com a marca da impersonação na auditoria.
5. **Backup automático** e retenção de logs maior que 1 hora.
6. Backlog: vitrine pública `/e/[slug]`, Google Planilha, MFA obrigatório por papel, Turnstile, Upstash, toque extra "conferi a foto".

### 14.3 Ambientes e liberação

| Ambiente | Endereço | Regra |
|---|---|---|
| Teste | `izcool-teste` (Supabase) + site de testes da Vercel; `admin-teste.izcool.com.br` | **Toda correção passa primeiro pelo teste** e é conferida de ponta a ponta |
| Produção | `app.izcool.com.br`, `admin.izcool.com.br`, `izcool.com.br` | Migrations com `--production` e `git push producao main`, os dois pelo dono |
| Demonstração | `demo.izcool.com.br` | Reset diário às 3h, dados fictícios |

---

## 15. Critérios de aceite e definição de pronto

### 15.1 Roteiro de aceite do circuito (em produção)

1. O super admin cria escola com rede e sem rede; sem rede, a interface esconde o nível de rede.
2. A coordenação recebe o convite, define a senha e cai no painel certo.
3. A escola cadastra um aluno; o aluno ativa, envia a foto e aceita os termos.
4. Aluno com foto pendente vê o catálogo, mas o balcão recusa com `foto_pendente`.
5. A escola recusa a foto com motivo; o aluno é avisado, reenvia, a foto é aprovada e o desconto libera.
6. A loja completa o perfil, cria "20% seg–sex 11h–15h, 1 uso/dia" e cadastra um atendente com PIN.
7. Atendente digita o PIN e o CPF: tela verde com foto grande em menos de 2 s; confirma com valor.
8. A mesma validação funciona com o código da carteirinha.
9. O uso aparece no histórico da loja e no do aluno, com a economia calculada.
10. Mesmo aluno no mesmo dia: `limite_atingido` com a data de liberação.
11. Tentativa às 16h: `fora_do_horario`; aluno suspenso: `aluno_suspenso`.
12. O atendente A não cancela o registro de B; cancela o próprio dentro de 24 h.
13. 5 buscas sem resultado em 15 min: atendente bloqueado, alerta gerado.
14. Importação de 50 alunos; reimportar o mesmo arquivo não duplica nada.
15. Escola A não enxerga nenhum dado da escola B (teste automatizado).
16. A carteirinha instala na tela de início do iPhone e do Android.

Roteiro detalhado: `izcool-system/docs/ACEITE.md`.

### 15.2 Testes automatizados obrigatórios

Isolamento por RLS · motor do balcão (cada motivo de recusa, concorrência, link, offline, tipos de oferta) · idempotência da importação · cada regra de limite · trava de 6 meses da vaga · privilégios das funções SQL · drift do schema · mapa de rotas contra as pastas. Há 54 arquivos de teste de integração e testes de unidade em 24 áreas.

### 15.3 Definição de pronto de uma entrega

1. `npm run verify`, `npm run test:integration` e `npm run build` passam.
2. Cada tela alterada foi aberta a 390 px e 1280 px com os logins de teste, e as capturas foram olhadas.
3. Rodadas maiores passam por revisão (código e segurança) antes do PR.
4. Regra de produto nova vira a próxima decisão (Dnnn) no `DECISIONS.md`.
5. `ROADMAP.md` atualizado.
6. O relatório ao dono diz o que foi verificado e o que não foi.

---

## 16. Questões em aberto

| # | Questão | Quem decide | Bloqueia |
|---|---|---|---|
| Q1 | **Metas numéricas** de ativação, uso por carteirinha, lojas ativas por escola e NPS para o lançamento comercial | Dono do produto | Leitura de sucesso do piloto |
| Q2 | **Provedor de pagamento** (Asaas, como na v1.0, ou outro) e conta da empresa | Dono do produto | Cobrança inteira (§11) |
| Q3 | Os preços dos planos e do pacote da v1.0 continuam valendo para o lançamento? | Dono do produto | Página de preços do site |
| Q4 | Revisão jurídica: quem revisa e quando | Dono do produto | Lançamento comercial |
| Q5 | O teste grátis de 30 dias do pacote continua? | Dono do produto | Cobrança |
| Q6 | Quais ações liberar primeiro no modo suporte | Dono do produto | Próximo PR de suporte |
| Q7 | MFA deve ser obrigatório para coordenação e loja no lançamento comercial? | Dono do produto | Política de segurança |
| Q8 | Política de backup (frequência, onde, quem restaura) | Dono do produto | Risco R8 |
| Q9 | Aprovação de ofertas: a escola deve poder escolher o modo e o teto mensal? Hoje ficam com a plataforma | Dono do produto | Configurações da escola |

---

## 17. Glossário

| Termo (tela) | Significado |
|---|---|
| **Instituição** | Cliente que paga: Escola ou Empresa (D143) |
| **Membro / carteirinha** | Pessoa com carteirinha: aluno, funcionário/colaborador ou dependente |
| **Titular** | Aluno ou funcionário que pode ter dependentes |
| **Dependente** | Familiar indicado pelo titular e aprovado pela escola |
| **Responsável** | Conta que abre a carteirinha de um aluno menor, sem carteirinha própria |
| **Código da carteirinha** | Identificador curto e público (`KNN-7F4K2`) |
| **Loja parceira** | Comércio que dá benefícios aos membros das escolas com que tem parceria |
| **Parceria** | Ligação entre uma escola e uma loja; só a ativa libera os benefícios |
| **Benefício** | O que a loja oferece; no código, `benefits` (evitar "oferta" na interface) |
| **Promoção** | Benefício não permanente; conta no teto mensal |
| **Desconto** | Só o tipo de vantagem: percentual, valor fixo, brinde ou combo |
| **Balcão** | Tela de validação da loja |
| **Turno** | Período em que um atendente está identificado pelo PIN |
| **Uso / validação** | Registro em `redemptions` |
| **Cortesia** | Uso liberado uma vez por pessoa, com problema administrativo |
| **Carteirinha salva** | Cópia sem foto nem CPF para mostrar sem internet |
| **Outbox** | Fila de efeitos externos (e-mail) gravada na transação |
| **Lápide** | Registro mínimo (HMAC do CPF) que fica depois de apagar um cadastro |
| **Modo suporte** | Impersonação só leitura do super admin |

---

## 18. Referências

| Documento | Conteúdo |
|---|---|
| `izcool-system/docs/DECISIONS.md` | Todas as decisões D01–D157, com o motivo: **fonte da verdade das regras** |
| `izcool-system/docs/PRD.md` | PRD v1.1, com o texto original da v1.0 |
| `izcool-system/docs/ROADMAP.md` | Andamento por rodada |
| `izcool-system/docs/BACKLOG.md` | O que falta, com as portas prontas |
| `izcool-system/docs/ACEITE.md`, `PILOTO.md`, `OPERACAO.md` | Aceite, implantação e operação do dia a dia |
| `izcool-system/docs/SEGURANCA.md`, `SPECKS/` | Segurança, arquitetura e dados |
| `izcool-system/CONTEXT.md` | Glossário do domínio |
| `izcool-system/docs/design-system/` | Design system (fonte visual) |
| [`diagramas/`](diagramas/) | Diagramas deste PRD (SVG + HTML interativo) e os JSON de origem em `diagramas/src/` |

### Índice de diagramas

| Diagrama | Tipo | Arquivos |
|---|---|---|
| Visão do sistema | Arquitetura | [SVG](diagramas/arquitetura.svg) · [HTML](diagramas/arquitetura.html) |
| Mapa de rotas por área | Árvore | [SVG](diagramas/rotas.svg) · [HTML](diagramas/rotas.html) |
| Primeiro acesso do membro | Sequência | [SVG](diagramas/ativacao.svg) · [HTML](diagramas/ativacao.html) |
| Dependente | Ciclo de vida | [SVG](diagramas/dependente.svg) · [HTML](diagramas/dependente.html) |
| Parceria escola ↔ loja | Ciclo de vida | [SVG](diagramas/parceria.svg) · [HTML](diagramas/parceria.html) |
| Balcão | Fluxo | [SVG](diagramas/balcao.svg) · [HTML](diagramas/balcao.html) |
| Balcão offline | Sequência | [SVG](diagramas/offline.svg) · [HTML](diagramas/offline.html) |
| Modo suporte | Sequência | [SVG](diagramas/suporte.svg) · [HTML](diagramas/suporte.html) |

Para regenerar um diagrama depois de editar o JSON em `diagramas/src/`:

```bash
cd C:/dev/izcool-pass/PRD
node "C:/Users/Caio Pereira/.claude/skills/archify/bin/archify.mjs" finalize <tipo> diagramas/src/<nome>.<tipo>.json diagramas/<nome>.html --quality showcase --json
node "C:/Users/Caio Pereira/.claude/skills/archify/bin/export-svg.mjs" diagramas/<nome>.html diagramas/<nome>.svg light
```
