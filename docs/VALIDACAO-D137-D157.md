# Validação de D137 a D181 no site de testes

Atualizado em 17/12/2026. Lista do dono para liberar D137 a D181 para a produção (D158). Nenhuma delas está na produção ainda. Tudo no site de testes,
https://izcool-teste-alpha.vercel.app, com os logins do seed (`login.txt`). Abra cada tela no celular e
no computador. Marque `[x]` no que passou; anote ao lado o que falhou e mande para o assistente.

Quando tudo estiver marcado: troque a etiqueta para `validado` e siga o [OPERACAO.md](OPERACAO.md) §4
(migrations de produção primeiro, depois `git push producao main`).

## GENERAL ADJUSTMENTS
- [] quando dentro das informações dos membros (/instituicao/membros/[id]), não mostra o email do aluno para as contas admin da instituição, mesmo que a conta dele esteja ativa e ele mesmo confirmou o email. Fix it. Contas admin da instituição devem conseguir ver as informações de contato do membro, para quando necessário podem assim o fazer. Se a LGPD tiver algo contra isso, ou que pode vir a ser um problema, fazer como do CPF em que tem o botão 'Mostrar Completo' e registra as infos.
> ↳ **Assistente:** feito na D176, já no `main` (PR #87): o e-mail aparece escondido, com "Mostrar" e registro na auditoria, como o CPF. Teste na seção D176.
- [] ainda sobre informações dos membros (instituicao/membros/[id]), em Matrícula deixar uma tag de aviso que os dados ainda não foram informados completamente. Em mouse-hover mostrar mensagem de que esses dados ajudam em agrupamento de membros, e faciliam em encontrar eles nas tabelas e listas. Não obrigatório, mas importante.
> ↳ **Assistente:** feito na D176, já no `main` (PR #87): etiqueta "Dados incompletos" em Matrícula, com a explicação ao passar o mouse ou tocar. Teste na seção D176.
- [] 


### Legenda

- `[X]` / `[x]`: validado pelo dono. Não mexi em nenhum.
- `[~]`: feito pelo assistente (com a decisão D### ou o commit), aguardando o dono testar no site de testes. Quando só parte foi feita, a etiqueta diz `parcial: falta …`.
- `[ ]`: o código está pronto, mas falta o dono testar pela primeira vez.
- `Como testar`: os passos e o que deve aparecer. Se aparecer outra coisa, escreva `>>` embaixo do item.
- Linhas `> ↳ **Assistente:**` respondem a uma nota `>>` do dono; o texto do dono ficou intacto.
- Os itens do dono que valem como solicitação ao assistente (bloco abaixo) foram agrupados por assunto, sem perder nenhuma linha.
- O que não consegui conferir no código está dito na própria etiqueta. As decisões D162 a D169 já estão no `main` (PRs #67 a #75). A D170 (PR #76), a D171 (PRs #77 e #78), a D172 (PR #79), a D173 (PR #80) e a D174 (PR #82) também, assim como a D175 (PR #86) e a D176 (PR #87): teste tudo no site de testes. A D177 está no PR #88; a D178, a D179, a D180 e a D181 estão em branches no GitHub, ainda sem PR.

## Situação em 17/12/2026

- **Suas notas `>>`:** todas as que pediam mudança no sistema têm código pronto (D175 a D181). A única pergunta aberta era o JPEG XL, respondida abaixo: não agora.
- **No site de testes:** até a D176. A D177 (foto) espera a sua validação no PR #88. D178 (balcão), D179 (encerramento), D180 (vaga) e D181 (redes) vêm depois, um PR cada, nesta ordem.
- **Falta você testar:** os itens `[ ]` e `[~]` da tabela "Contagem".
- **Para você confirmar:** em "Por onde começar" você escreveu CHECKED nos passos 1 a 3, mas as caixas das seções D174 (5), D171 (2), "Reteste das correções" (12) e "Novidades de 15 e 16/12" (6) continuam vazias. Se testou tudo, marque, ou peça ao assistente.
- **Ainda não testado, segundo as suas notas:** foto no iPhone (D170) e avisos antigos em conta nova (D145).
- **Nada disso está na produção.**

### Por onde começar

1. Teste a D174 e os 2 itens que faltam da D171 (Moderação e Modo suporte) no site de testes.
>> CHECKED
2. Teste as fotos num Samsung e num Motorola (D170).
>> CHECKED
3. Teste o que é novo: os itens `[~]` dos pedidos gerais, "Novidades de 15 e 16/12" e "Reteste das correções".
>> CHECKED
4. Faça as seções que faltam agrupadas por login, para não entrar e sair toda hora:
| Login (senhas em `login.txt`) | Seções |
|---|---|
| Super admin (`seed-admin`) | D137, D142, D146, D155, D163, D165 |
| Dono da loja (`seed-loja`) | D149, D153, D154, D167 |
| Coordenação (`seed-coordenacao`) | D144, D145, D149 (aprovar), D153, D155 |
| Aluno (`seed-aluno`, `seed-multi`) | D140, D145, D150, D152 |
| Conta criada para o teste | D148, D163 (concluir) |
| Celular de verdade | D150, D155 (push), D156, D170 |


5. Só depois: "Antes de enviar à produção", no fim do arquivo.

### Contagem

| Seção | Validado `[x]` | Feito, aguardando teste `[~]` | Falta o primeiro teste `[ ]` |
|---|---|---|---|
| GENERAL ADJUSTMENTS | 0 | 0 | 3 |
| SOLICITAÇÕES GERAIS PARA VOCÊ CLAUDE ARRUMAR NO SISTEMA | 16 | 1 | 0 |
| D137 | 4 | 0 | 0 |
| D138 | 3 | 0 | 0 |
| D139 | 8 | 0 | 0 |
| D140 | 0 | 0 | 5 |
| D141 | 4 | 0 | 0 |
| D142 | 2 | 0 | 0 |
| D143 | 4 | 0 | 0 |
| D144 | 10 | 0 | 0 |
| D145 | 5 | 0 | 1 |
| D146 | 4 | 0 | 4 |
| D147 | 3 | 0 | 0 |
| D148 | 0 | 0 | 6 |
| D149 | 0 | 0 | 5 |
| D150 | 1 | 0 | 4 |
| D151 | 3 | 0 | 0 |
| D152 | 3 | 0 | 1 |
| D153 | 0 | 0 | 4 |
| D154 | 2 | 0 | 4 |
| D155 | 3 | 0 | 5 |
| D156 | 0 | 0 | 7 |
| D157 | 6 | 0 | 0 |
| D171 | 8 | 0 | 2 |
| D172 | 3 | 0 | 0 |
| D173 | 2 | 0 | 2 |
| D174 | 0 | 0 | 5 |
| D175 | 0 | 0 | 8 |
| D176 | 0 | 0 | 5 |
| D177 | 0 | 0 | 6 |
| D178 | 0 | 0 | 7 |
| D179 | 0 | 0 | 3 |
| D180 | 0 | 0 | 4 |
| D181 | 0 | 0 | 5 |
| Reteste das correções que você pediu | 0 | 0 | 12 |
| Novidades de 15 e 16/12 sem item próprio | 0 | 0 | 6 |
| Antes de enviar à produção (assistente prepara, dono executa) | 0 | 0 | 3 |
| **Total** | **94** | **1** | **117** |

### O que só dá para testar com celular, e-mail ou produção

Só o dono consegue conferir, porque dependem do aparelho, da caixa de e-mail ou do ambiente de produção:

- E-mails reais: código de 6 números da exclusão (D148), convite de dependente adulto (D144), convite de administrador de rede (D146), pedido de encerramento ao contato@ e ao `ALERT_EMAIL_TO` (D161, D163) e e-mails de cancelamento e conclusão (D163).
- Push no celular: permissão, oferta relâmpago, teto semanal (D150, D155).
- Cron na Vercel: `push` diário, `monthly-report` em 01/01 (D150, D153).
- Chaves de produção: `VAPID_*` e `RESEND_API_KEY` (veja o fim deste arquivo) e as migrations de produção.
- Balcão offline no celular em modo avião (D156) e câmera e galeria no celular (D170).
- Verificação em duas etapas com app autenticador (D154) e o modo suporte com MFA no `admin-teste` (D157).

---

---
## SOLICITAÇÕES GERAIS PARA VOCÊ CLAUDE ARRUMAR NO SISTEMA
### Buscas e geral
- [x] Nas telas que temos campos de busca, eles já devem ir atualizando enquanto é digitado os dados sem precisar clicar em enter; confirmar se todos estão funcionando assim já.; — _parcial: busca ao vivo (com atraso curto) no FilterBar, no catálogo e na busca de contas, commit 3709648; falta conferir as demais telas com busca; falta o dono testar_
>> CHECKED OKAY

### Alunos
- [x] Acrescentar ordenação nas colunas da tabela da página Alunos — _feito: commits 67206a7 e 3709648; falta o dono testar_
>> CHECKED OKAY
- [x] Acrescentar filtros de Foto, Acesso, na tabela da página Alunos — _feito: filtros de Foto e Acesso, commits 67206a7 e 3709648; falta o dono testar_
>> CHECKED OKAY
- [x] Acrescentar alguma forma de também conseguir pesquisar curso e turma na tabela da página Alunos — _feito: busca por curso e turma, commit 67206a7; falta o dono testar_
>> CHECKED OKAY

### Menu lateral
- [x] No menu lateral, deixar a barra de scroll não visível. Criar recolher e expandir para o menu, para que as tabelas possam ocupar mais espaço da tela quando assim feito; ao recolher trocar o logo para apenas 'iz'; Melhorar a visualização do nome da empresa junto a logo no topo do menu, pois hoje o izcool é muito maior que o nome da loja, e precisamo ficar olhando na parte inferior do menu para saber quando esta logado e sobre o que; no bottom do menu, em que mostra 'minha conta' e 'sair', fica fixado, e o restante do menu, se precisar fazer scrool, "passa por baixo"; lembrando que recolher recolher também 'minha conta' e 'sair'; — _parcial: recolher/expandir e rodapé com Minha conta e Sair no trilho recolhido, commit 6a89e2c (D143); não conferi: barra de scroll oculta, logo só 'iz' e o nome da instituição junto ao logo; falta o dono testar_
>> CHECKED OKAY

### Contas e exclusão (zona perigosa)
- [X] Remover 'Sou responsável por um aluno' de contas de Admin(RH/Coordenação) de Empresas/Escolas, já que eles não podem ser responsáveis por nenhum usuário até mesmo pois eles não tem carteirinha — _feito: D161, commit e688a8e (só o perfil de aluno vê o pedido de responsável); falta o dono testar_
>> CHECKED OKAY
- [X] Contas de Admin(RH/Coordenação) de Empresas/Escolas precisam ter um botão que envia um email no momento de solicitação de exclusão da conta para o administrador de todo o sistema, assim ele entra em contato com este usuário, os dados para entrar em contato devem ser enviados pelo usuário pedindo essa exclusão, assim como as informações principais do usuário para identificação, contrato primário de assinatura de contrato, etc (revisar muito bem sobre esta parte). Assim como também esta parte de exclusão deve ser tratato como 'zona perigosa', com cores vermelhas como principais, e confirmações de exclusão; — _feito: D161 (e-mail ao contato@ e ALERT_EMAIL_TO, commit 5fca357), D162 (e-mail em seções, 8e62a1d) e D163 (fila /admin/encerramentos, PR #68); falta o dono testar, inclusive o e-mail_
>> CHECKED OKAY
- [X] Sessões de 'Sair' e 'Exclusão' de contas, devem ser danger zones, consequentemente cores vermelhas. — _feito: D161, commit e688a8e; falta o dono testar_
>> CHECKED OKAY

Fluxo do pedido de encerramento (D161 e D163):

```mermaid
flowchart TD
  A["Admin RH/Coordenação, equipe, loja ou rede<br/>Minha conta → Zona perigosa (vermelha)"] --> B["Envia pedido de encerramento<br/>contato, mensagem de 10 a 1000 caracteres"]
  B --> C["E-mail ao contato@izcool.com.br e ao ALERT_EMAIL_TO<br/>conta, papéis, contrato aceito, parcerias (sem CPF e sem IP)"]
  B --> D["Fila /admin/encerramentos<br/>Novo"]
  D --> E["Super admin entra em contato<br/>Em contato"]
  E --> F{"Decisão"}
  F -->|"Concluir: motivo + senha do super admin"| G["Remove acessos de equipe e encerra sessões<br/>avisa por e-mail; não apaga alunos, lojas nem o login"]
  F -->|"Cancelar com motivo"| H["Pessoa recebe o motivo por e-mail; conta não muda"]
  B -->|"A própria pessoa retira"| H
  G -.->|"Trava: único ativo na coordenação, loja ou rede"| I["Não conclui, salvo instituição cancelada, rede cancelada ou loja bloqueada"]
```


15/12/2026
### Admin: links, filtros e instituição
- [x] mudar os links, exemplo "*/admin/escolas" leva para página de instituições pelo login de Administrador do sistema; faça mapeamento de tudo isso, dos links e como funcionam, e traga uma tabela de como esta hoje, o que o link representa, e sua sugestão de mudança. — _parcial: o mapeamento está na seção 'Mapa de links' abaixo; feito na D171: links novos, e os antigos levam a eles; falta o dono testar_
>> Yes, follows the new links mapping.
>> CHECKED OKAY 
> ↳ **Assistente:** feito na D171. Os testes estão em "D171 — Links novos, Membros e Moderação".
- [x] em "*/admin/escolas" (link atual), não temos como filtrar a tabela pela colunas: Tipo, Prefixo, Rede, Membros; — _feito: D168: filtros de Tipo e Rede, busca pelo prefixo e ordem por Membros; falta o dono testar_
  - **Como testar:** login do super admin → Instituições. Filtre por Tipo e por Rede; busque por um prefixo de carteirinha; clique na coluna "Membros" e depois mude um filtro. A lista muda sem recarregar a página, e a ordem por Membros continua.
>> CHECKED OKAY 
- [x] já dentro da página individual de cada instituição ("*/admin/escolas/b86c2a2c-ac2b-4cc8-84d9-4211f5be923b" (link atual)) separar cada sessão em abas, para ficar mais organizado; colocar a tabela de alunos e funcionários com melhor filtros e mais organizados, ela também ter paginação com 25 em 25 alunos, mas opção de escolher quantos mostrar por vez; na separação por abas, colocar Geral (onde mostra: membros, dados da instituição, Coordenação e secretaria), Contas (Alunos e funcionários), Ações (Dependentes), Notificações (Push por semana), Alterações (Alterações); — _feito: D168: cinco abas e 25, 50 ou 100 por página; falta o dono testar_
  - **Como testar:** super admin → Instituições → abra uma. Passe pelas cinco abas. Em Contas, escolha 50 por página e filtre por Funcionário; abra um cadastro e volte por "Instituição": você cai de novo na aba Contas.
>> CHECKED OKAY

Abas da página da instituição (D168):

```mermaid
flowchart TD
  I["Instituição /admin/escolas/[id]"] --> G["Geral<br/>membros, dados da instituição, coordenação e secretaria"]
  I --> C["Contas<br/>alunos e funcionários, filtros e paginação de 25 em 25"]
  I --> A["Ações<br/>dependentes"]
  I --> N["Notificações<br/>push por semana"]
  I --> H["Alterações<br/>histórico de alterações"]
```

### Balcão e atendentes
- [x] Na página de balcão das lojas, o site aceitar o pin ser escrito também com o teclado numérico não apenas clicando nos botões da tela; os botões da tela devem aceitar toque de tablet, celular, etc; — _feito: D162, commit 8e62a1d (teclado físico sem foco; toque nos botões já existia); falta o dono testar_
>> CHECKED OKAY
- [x] na página 'https://teste.izcool.com.br/parceiro/equipe' em 'Atendentes' mostrar já o botão de 'Editar' e 'Trocar PIN', e acrescentar o botão 'Mostrar PIN' (sei que isto vai de desencontro, mas agora que apenas o ADMIN da loja que pode acessar essa página de parceiro, ele pode ver os PIN gerados anteriormente, assim não precisa ficar gerando novos PINs toda hora quando não se lembrar; gera dados para auditoria e segurança); deixar o botão 'Suspender' para ser mostrado ao clicar nas 3 bolinhas '...'; — _parcial: 'Editar' e 'Trocar PIN' à vista e 'Suspender' no menu '...', D162, commit 8e62a1d; 'Mostrar PIN' feito na D169 (trocar uma vez os PINs antigos): falta o dono testar_
>> CHECKED OKAY
- [x] Criar uma nova página em BALCÃO do parceiro: Parcerias. Nesta página, o atendente consegue ver todos as parcerias e melhor descrição/mais detalhada de cada benefícios consedido pela empresa dele com as instituições que eles tem parcerias. É uma página de leitura mesmo, para novos funcionários e velhos também; quando tem mudanças/aterações/acréscimos/retirada de benefícios, fica com notificação e em destaque dentro da página para que ele saiba o que esta acontecendo. — _feito: D166 (PR #71); falta o dono testar_
  - **Como testar:** (1) como dono da loja, edite uma oferta (e aprove como escola, se ela pedir aprovação); (2) abra o balcão e o turno: o menu mostra um número em Parcerias; (3) abra Parcerias: a oferta está em "O que mudou nos últimos 14 dias", e o número some; (4) pause a oferta: ela aparece como "Saiu", com o motivo. Repita pelo link da loja (`/balcao/<código>`), que ainda não foi conferido no navegador.
>> CHECKED OKAY

### Notificações e toasts
- [x] O SISTEMA COMO UM TODO NÃO TEM 'toast messages' de erros, conclusão, alertas; FAÇA UMA PESQUISA EM TODO SISTEMA PARA QUE TENHAMOS ISSO ORGANIZADO E DE FORMA ORGANIZADA. — _feito: D164 (PR #69): erros curtos com "Mais informações", toda recusa de formulário também aparece em toast, no topo no celular e embaixo no computador_
>> CHECKED OKAY

### Moderação e fotos
- [x] na página */moderacao para fotos, ter um botão de atualização sem precisar clicar em F5; faça uma lista de outros links que também precisem dessa atualização por botão. — _feito: D168: botão Atualizar em Fotos e nas outras telas listadas em DECISIONS.md, D168; falta o dono testar_
  - **Como testar:** login da coordenação → Fotos → "Atualizar": aparece "Página atualizada". O mesmo botão está em Solicitações, Dependentes, Ofertas e Lojas parceiras; na loja, em Histórico, Ofertas, Instituições parceiras e Meus registros; no admin, em Segurança, Auditoria e Encerramentos; e nas caixas de Notificações.
- [~] Computadores Sansung ou Motorola que tenham acesso ao google fotos como principal, ai escolher a foto eles não aparecem fotos antigas. Nossos sistema tem como fazer com que o acesso as fotos sejam da galeria do celular e não outros sistemas? Assim o usuário acessa o que tem no celular dele. Também permitir que o usuário tire uma foto diretamente do Izcool.; Provavelmente teremos que pedir acesso as funções do celular, o usuário confirmação a permissão. — _feito: D170, botões "Tirar foto" e "Escolher da galeria" na página Foto; falta o dono testar num Samsung e num Motorola_
>> READ BELLOW
  - **Como testar:** abra o site de testes num Samsung e num Motorola, entre como aluno e vá em Foto. (1) "Tirar foto" abre a câmera e volta com a prévia; >> CHECKED (2) "Escolher da galeria" (ou "Escolher outra", se já houver prévia) mostra as fotos antigas do aparelho; >> CHECKED (3) escolher um vídeo mostra "Este arquivo não é uma foto". >> CHECKED, BUT THE ERROR SHOWS 2 TIMES, AS A TOAST AND THE ERROR CARD, ROMEVE THE ERROR CARD, SHOW ONLY THE TOAST ON THIS.  No iPhone, repita 1 e 2. >> NOT CHECKED
> ↳ **Assistente:** o cartão de erro repetido saiu, fica só o aviso: D177 (PR #88). Falta o iPhone.
>> Precisamos de processamento de imagem, para reduzir tamanho em bytes. Processar imagens para .webp, que esta atualmente é o formato mais utilizado, mas também estamos vendo uma crescente uso do JPEG XL (JXL) como nova alternativa. Look into this, what would cost us, in time for the end user and processes, to implement  jpegxl for default and fallback to webp, when not supported. also what are the benefits, if any.
> ↳ **Assistente:** as fotos já são convertidas para WebP no servidor (35 KB em média no teste). JPEG XL: não agora. A biblioteca de imagens que usamos ainda não grava esse formato, e o WebP teria de continuar como reserva, então seriam dois arquivos por foto para economizar poucos KB. Fica no [BACKLOG.md](BACKLOG.md) para rever.
>> Na aba de imagens, precisamos também de um botão de cancelar novo envio de imagem. O sistema fica mostrando a foto escolhida mesmo trocando de tela e se fizer logoff. Logoff e +1min sem envio deve já cancelar automaticamente. se ainda dentro do app botão de cancelamento. Você pode dar sugestões.
> ↳ **Assistente:** feito na D177 (PR #88): botão "Cancelar"; sair da conta apaga a prévia; sem envio, ela vence em 10 minutos. Usei 10 minutos, e não 1, para dar tempo de a pessoa conferir a foto.

---

## Mapa de links (revisado em 16/12/2026)

Conferido com as rotas que existem no código. **Programado na D171**, que muda a D143 (ela deixava `/escola` igual para escola e empresa).
>> CHECKED OKAY

### Links que mudam (44 de 140)

Lista gerada a partir das rotas do código e conferida por script: nenhuma rota ficou de fora, nenhum link novo repete um link antigo, nenhum redirecionamento passa por dois passos, e não sobra nenhum `/escola/`.
>> CHECKED OKAY

**Super admin**

| Link antigo | Link novo |
|---|---|
| `/admin/auditoria` | `/admin/seguranca/auditoria` |
| `/admin/avisos` | `/admin/notificacoes` |
| `/admin/documentos` | `/admin/seguranca/documentos` |
| `/admin/documentos/[tipo]` | `/admin/seguranca/documentos/[tipo]` |
| `/admin/documentos/[tipo]/[versao]` | `/admin/seguranca/documentos/[tipo]/[versao]` |
| `/admin/escolas` | `/admin/instituicoes` |
| `/admin/escolas/[id]` | `/admin/instituicoes/[id]` |
| `/admin/escolas/[id]/editar` | `/admin/instituicoes/[id]/editar` |
| `/admin/escolas/[id]/membros/[memberId]` | `/admin/instituicoes/[id]/membros/[memberId]` |
| `/admin/escolas/[id]/membros/[memberId]/editar` | `/admin/instituicoes/[id]/membros/[memberId]/editar` |
| `/admin/escolas/nova` | `/admin/instituicoes/nova` |
| `/admin/marca` | `/admin/site?aba=icones` |
| `/admin/planos` | `/admin/financeiro/planos` |
| `/admin/planos/[id]` | `/admin/financeiro/planos/[id]` |
| `/admin/planos/novo` | `/admin/financeiro/planos/novo` |
| `/admin/retencao` | `/admin/seguranca/retencao` |

**Instituição (escola ou empresa)**

| Link antigo | Link novo |
|---|---|
| `/escola` | `/instituicao` |
| `/escola/alunos` | `/instituicao/membros?tipo=student` |
| `/escola/alunos/[id]` | `/instituicao/membros/[id]` |
| `/escola/alunos/[id]/editar` | `/instituicao/membros/[id]/editar` |
| `/escola/alunos/importar` | `/instituicao/membros/importar?tipo=student` |
| `/escola/alunos/importar/modelo` | `/instituicao/membros/importar/modelo?tipo=student` |
| `/escola/alunos/novo` | `/instituicao/membros/novo?tipo=student` |
| `/escola/avisos` | `/instituicao/avisos` |
| `/escola/codigos` | `/instituicao/codigos` |
| `/escola/config` | `/instituicao/configuracoes` |
| `/escola/conta` | `/instituicao/conta` |
| `/escola/dependentes` | `/instituicao/dependentes` |
| `/escola/dependentes/[id]` | `/instituicao/dependentes/[id]` |
| `/escola/estatisticas` | `/instituicao/estatisticas` |
| `/escola/estatisticas/relatorio` | `/instituicao/estatisticas/relatorio` |
| `/escola/funcionarios` | `/instituicao/membros?tipo=employee` |
| `/escola/funcionarios/[id]` | `/instituicao/membros/[id]` |
| `/escola/funcionarios/[id]/editar` | `/instituicao/membros/[id]/editar` |
| `/escola/funcionarios/importar` | `/instituicao/membros/importar?tipo=employee` |
| `/escola/funcionarios/importar/modelo` | `/instituicao/membros/importar/modelo?tipo=employee` |
| `/escola/funcionarios/novo` | `/instituicao/membros/novo?tipo=employee` |
| `/escola/moderacao` | `/instituicao/fotos` |
| `/escola/notificacoes` | `/instituicao/notificacoes` |
| `/escola/ofertas` | `/instituicao/ofertas` |
| `/escola/parceiros` | `/instituicao/parceiros` |
| `/escola/solicitacoes` | `/instituicao/solicitacoes` |
| (página nova) | `/instituicao/moderacao` |

**Loja**

| Link antigo | Link novo |
|---|---|
| `/parceiro/escolas` | `/parceiro/instituicoes` |
| `/api/lojas/[partnerId]/[file]` (logo do parceiro, interno) | `/api/parceiros/[partnerId]/[file]` |

`?tipo=student` abre a lista só com alunos; `?tipo=employee`, só com funcionários. São os mesmos valores que a aba Contas do admin já usa.
>> CHECKED OKAY

### Links que ficam iguais (96 de 140)

- **Super admin:** `/admin`, `/admin/conta`, `/admin/contas`, `/admin/contas/[id]`, `/admin/encerramentos`, `/admin/encerramentos/[id]`, `/admin/estatisticas`, `/admin/financeiro`, `/admin/parceiros`, `/admin/parceiros/[id]`, `/admin/parceiros/[id]/editar`, `/admin/redes`, `/admin/redes/[id]`, `/admin/redes/nova`, `/admin/seguranca`, `/admin/seguranca/[id]`, `/admin/site`, `/admin/suporte/encerrar`, `/admin/verificacao`, `/admin/verificacao/ativar`, `/admin/verificacao/recuperar`
- **Loja:** `/parceiro`, `/parceiro/balcao`, `/parceiro/balcao/foto/[token]`, `/parceiro/balcao/parcerias`, `/parceiro/balcao/registros`, `/parceiro/conta`, `/parceiro/enderecos`, `/parceiro/equipe`, `/parceiro/estatisticas`, `/parceiro/estatisticas/relatorio`, `/parceiro/historico`, `/parceiro/historico/exportar`, `/parceiro/notificacoes`, `/parceiro/ofertas`, `/parceiro/ofertas/[id]`, `/parceiro/ofertas/nova`, `/parceiro/perfil`
- **Rede:** `/rede`, `/rede/conta`, `/rede/notificacoes`, `/rede/relatorio`, `/rede/unidades/[id]`
- **Membro:** `/carteirinha`, `/carteirinha/beneficios`, `/carteirinha/beneficios/[id]`, `/carteirinha/conta`, `/carteirinha/dados`, `/carteirinha/dependentes`, `/carteirinha/foto`, `/carteirinha/historico`, `/carteirinha/notificacoes`
- **Balcão por link:** `/balcao/[codigo]`, `/balcao/[codigo]/foto/[token]`, `/balcao/[codigo]/parcerias`, `/balcao/[codigo]/registros`. Este link já está salvo nos aparelhos das lojas.
- **Site de apresentação:** `/site`, `/site/[...rest]`, `/site/alunos`, `/site/contato`, `/site/escolas`, `/site/lojas`, `/site/seguranca`. No endereço do site eles aparecem sem `/site`; `/escolas` continua sendo a página para escolas.
- **Entrada e páginas comuns:** `/`, `/aceite`, `/acesso-negado`, `/ativar`, `/ativar/concluir`, `/auth/confirm`, `/avisos`, `/conta/senha`, `/convite`, `/convite/pendente`, `/design-system`, `/escolher-perfil`, `/esqueci-senha`, `/favicon.ico`, `/link-expirado`, `/login`, `/manutencao`, `/muitas-tentativas`, `/redefinir-senha`, `/sentry-tunnel`, `/termos`, `/termos/proxima`, `/verificacao`, `/verificacao/ativar`, `/verificacao/recuperar`
- **Internos, que ninguém digita:** `/api/brand-icon/[slot]/[size]`, `/api/cron/[job]`, `/api/error-report`, `/api/fotos/[photoId]`, `/api/health`, `/api/logos/[schoolId]/[file]`, `/api/push/signal`, `/api/site-assets/[file]`

### Páginas que mudam junto (aprovado em 16/12)

**Membros, em `/instituicao/membros`**

- **Escola:** alunos, funcionários e dependentes aprovados numa lista só, com o filtro Tipo.
>> CHECKED
- **Empresa:** a mesma página, chamada "Colaboradores", com o filtro Tipo em Colaboradores e Dependentes.
>> CHECKED
- **Estatísticas separadas por tipo:** Alunos, Funcionários e Dependentes, cada um com ativos, total e com acesso ativo.
>> CHECKED
- **Limite do plano:** um cartão à parte, que diz "Dependentes não contam no limite". É a regra de hoje (D144): só alunos e funcionários ativos contam.
>> CHECKED
- **Dependentes na lista:** a linha mostra de quem a pessoa é dependente e abre a ficha em `/instituicao/dependentes/[id]`. Não há cadastro nem planilha de dependentes, porque quem pede é o titular. Pedidos ainda não aprovados ficam só na Moderação.
>> 
- **Cadastrar e importar:** na escola, a pessoa escolhe antes aluno ou funcionário, porque os campos e a planilha são diferentes.
>> CHECKED

**Moderação, em `/instituicao/moderacao`**

- É a página principal das análises: mostra quantos pedidos esperam em cada fila e leva a cada uma.
- As filas continuam em páginas próprias: `/instituicao/fotos`, `/instituicao/solicitacoes` (correção de dados e pedido de responsável) e `/instituicao/dependentes` (pedidos, aprovados, vagas e histórico).
- As quatro páginas têm as mesmas abas no topo, com os números, para passar de uma fila a outra.
- No menu fica uma entrada, "Moderação", com o total esperando. Ofertas das lojas continua separada, porque é sobre lojas.
>> CHECKED

### Como foi feito

- **Os links antigos continuam funcionando:** cada um leva ao novo, com filtros e abas. Isso cobre favoritos, e-mails enviados e avisos já gravados no banco.
- O redirecionamento começa como temporário e só vira definitivo depois da sua validação e de a produção ficar estável (item importante do [BACKLOG.md](BACKLOG.md)), porque o navegador guarda o definitivo e fica difícil voltar atrás.
- A busca por CPF guarda um dado temporário preso ao endereço `/escola`; ele muda junto, senão essa busca pararia de funcionar.
- Tudo está num PR só: separar criaria endereços provisórios para alunos e funcionários.
- Uma migration troca os links que o banco escreve nos avisos novos de parceria.
- No menu do admin, "Página do site" e "Ícones do site e do app" viram uma entrada só, "Site e marca". Documentos e Retenção continuam em "Segurança e conformidade".
- Avisos e Notificações continuam separados na instituição: em Avisos ela escreve, em Notificações ela recebe. O super admin não tem caixa de entrada, então lá fica só Notificações.

---

## D137 — Alertas verificados, primeiros passos, Termos do cadastro

- [X] `/admin/seguranca` → um evento → "Marcar como verificado" com motivo (10 a 300) → sai dos contadores de `/admin`
>> Preciso que você gere um erro para eu poder testar isso.
> ↳ **Assistente:** dá para gerar pela tela, sem mexer no banco. (1) Para o contador de críticos: entre como dono da loja e ative a verificação em duas etapas (o mesmo teste da D154); isso registra um evento crítico. (2) Entre como super admin: `/admin` mostra o alerta em "Pede atenção". (3) Abra o evento em Segurança → "Marcar como verificado" → escreva um motivo de 10 letras ou mais: o contador diminui. Para um evento comum, use "Enviar ao suporte" em qualquer mensagem de erro que mostre "Mais informações".
>> CHECKED
- [X] Escola e loja com todos os passos feitos → o cartão "Primeiros passos" some
>> Primeiros passos sumiram, mas agora a página de Painel fica sem informações, basicamente uma tela morta; vamos trazer algumas informações resumos para esta tela, assim as principais informações que o Dono da Loja precisa fica de fácil visualização e acesso; e uma forma dele também ir visualizar os dados completos nas páginas correspondentes.
> ↳ **Assistente:** resumo na tela de Painel da loja e da escola feito, commits b5bbe10 e 2d8a578; falta o dono testar.
>> CHECKED
- [X] Link "Ler os Termos" do formulário de senha → `/termos?origem=cadastro` sem o link "Entrar"
- [X] Escola → Configurações → trocar a cor e salvar → a cor nova continua no formulário

## D138 — Validade obrigatória para aluno

- [X] Cadastrar aluno sem validade → recusa "Informe a validade da carteirinha"; o campo já vem com 31/12
>> Essa cadastro é com importação de planilha; O campo ao cadastrar individualmente já vem com 31/12
>> Se eu tentar cadastrar um aluno com CPF errado, todas as informações já digitadas no formulário somem; consertar!
>> Na mesma tela de cadastro, mostrar um botão de 'Cancelar', que também volta para a tela de 'Alunos'; é um complemento ao breadcrumbs que já temos nesta tela.
> ↳ **Assistente:** campos preservados em 34 formulários (D162, 8e62a1d; antes 3709648) e botão 'Cancelar' no formulário de aluno (member-form, 3709648); falta o dono testar.
>> CHECKED
- [X] Funcionário continua sem validade
>> Sim pois a validade dele é indefinida, e é pausada ou cancelada pela empresa/escola quando ele sai; Então é um trabalho manual realmente das empresas/escolas;
- [X] Planilha com aluno novo sem validade → recebe 31/12; aluno existente mantém a sua
>> Na tela de importação, criar accordion com as sessões, 'Ajustes automáticos', 'Linhas que não serão importadas', e outras sessões que surgiram, assim as informações fica mais organizadas e não ocupam muito espaço; crie também tableas com paginação se passarem de 25 itens;
>> Colocar a 'Linhas que não serão importadas' como principal da tela;
>> Quando estiver na etapa 2, de prévia, troque nome para "Revisão", e nesta tela, não mostrar o card de importação de documento, ele deve ficar apenas na etapa 1 'Arquivo'; acrescentar botão voltar.
>> Também ajustar a tela da etapa 3, 'Importação', para condizer com informações que fazem sentido para esta etapa do processo
> ↳ **Assistente:** importação com seções recolhíveis (Ajustes automáticos, Linhas que não serão importadas), etapas Arquivo, Revisão e Importação e botão Voltar, commit 3709648; falta o dono testar. Conferi no código em 16/12: as listas mostram 25 linhas por vez, com "Anterior" e "Próxima".
>> CHECKED

## D139 — Balcão por link da loja + código pessoal

- [X] Dono da loja → Atendentes → o link `/balcao/<código>` aparece e pode ser copiado
- [X] Abrir o link num aparelho novo (aba anônima) → pede o código pessoal → código certo abre o turno
- [X] No mesmo aparelho, outro dia: o turno abre só com o PIN de 4 números
>> Só de clicar em F5 para atualizar a pagina, já voltou apenas no PIN; mesmo sendo janela anônima.
>> Mensagem de erro de PIN tem textos errônios, pois fala de escola e coordenação, sendo que é para falar com o responsável da loja que tem acesso para informar PIN ou gerar novo PIN para o usuário; mensagem também deve ser ajustar para quando em telas de computador, ele esta mostrando, mesmo no computador, como se fosse em um celular;
> ↳ **Assistente:** mensagens do balcão reescritas apontando para o responsável da loja (D159, d5dce85 e be73cde); não conferi o caso do F5 voltando só ao PIN nem o layout de computador; falta o dono testar.
>> CHECKED
- [X] "Outro atendente? Use o seu código" funciona no mesmo aparelho
>> A tela abre para informar o código de ativação novamente.
>> Testei PIN errado no computador que tava registrado com código de ativação; o usuário recebeu mensagem genérica de não poder acessar, CONSERTAR ISSO, ele precisa saber com clareza o que aconteceu;
> ↳ **Assistente:** recusas explicadas (aparelho não liberado, PIN errado com tentativas que restam, bloqueio com horário), D159; falta o dono testar.
>> CHECKED
>> Quando coloca novo código de ativação, todos os PIN funcionaram para acesso, isso esta certo! Os códigos de ativação devem ativar o computador, e os PIN são usados no dia a dia; com isso, acho que podemos ter apenas 01 Código de Ativação, que é do Admin da loja, e ele que ativa os computadores para poderem acessar, e o Atendente fica apenas com o seu PIN para decorar como código. 
> ↳ **Assistente:** um código de ativação por loja, atendente só com PIN: D159, commits d5dce85 e be73cde.
>> CHECKED
- [X] "Trocar link" → o link antigo deixa de abrir e o aparelho sai
- [X] Gerar o código de novo → o aparelho daquele atendente sai
- [X] Loja pausada → o link não abre o balcão
>> Link realmente fica inválido, não da para acessar. Só que a mensagem de aviso de erro que esta muito genérica e não informa que a loja esta Pausada. E não pode oferecer descontos ao clientes; Acrescentar também um texto de como pode informar ao cliente o problema que aconteceu. Deixar em tom leve, e de fácil entendimento para que não passe constrangimento no atendimento. Sugerir até mesmo ainda ofertar o desconto, mas que o cliente deve confirmar no aplicativo se a parceria ainda esta valendo, e que se não, no próximo atendimento não terá esse desconto (melhore meu texto acima). O atendimento precisa saber com clareza os 'próximos passos' dele
> ↳ **Assistente:** tela própria de loja pausada com o que dizer ao cliente: D159; conferi o texto em 16/12: diz o que falar ao cliente e que dar ou não o desconto hoje é decisão da loja, sem registro no izcool pass; falta o dono testar.
>> Não consegui achar onde fazer esse teste. E quando errei a com um aluno (KPR-RRHQX), https://teste.izcool.com.br/balcao/9rkxa5zkap, de propósito ele não acusou nada, só uma frase genérica para o atendente. "Foto ainda não aprovada. Não conceder o desconto. A pessoa envia a foto pelo app e a instituição aprova."; Seria bom revermos também os casos de conceder o desconto por 'cortesia' e com direcionamento do que o balcão falar ao cliente, e também envia um aviso/notificação para a instituicao sobre este problema com esse usuário em específico, para que seja tomadas as devidas medidas com o membro, ensinando ele o que deve fazer.
> ↳ **Assistente:** feito na D178 (branch, ainda sem PR): o balcão diz se a foto não foi enviada, espera aprovação ou foi recusada, com uma frase para dizer ao cliente e o próximo passo; a pessoa e a instituição recebem um aviso, no máximo um a cada 7 dias. Cortesia sem foto aprovada continua impossível, porque a foto é a única prova de quem está no balcão. A tela de loja pausada: super admin → Parceiros → a loja → pausar, e abra o link do balcão.

```mermaid
flowchart TD
  L["Link da loja /balcao/código"] --> S{"Loja pausada ou link trocado?"}
  S -->|"Sim"| X["Tela própria explicando a recusa<br/>e o que dizer ao cliente"]
  S -->|"Não"| D{"Aparelho já liberado?"}
  D -->|"Não"| K["Pede o código de ativação da loja (XXXX-XXXX)<br/>gerado pelo dono da loja em Atendentes"]
  K -->|"Código certo"| P["Aparelho liberado para a loja"]
  K -->|"Errado"| KE["Mostra as tentativas que restam ou o bloqueio"]
  D -->|"Sim"| P
  P --> N["Atendente digita o PIN de 4 números<br/>(teclado ou toque)"]
  N -->|"PIN certo"| T["Turno aberto"]
  N -->|"Errado"| NE["Tentativas que restam; do 5º erro mostra<br/>falar com o responsável da loja (limite de 20 em 15 min)"]
  G["Gerar o código de novo ou trocar o link"] -.->|"desconecta todos os aparelhos"| D
```

Proposta do dono já implementada pela D159: um único código de ativação por loja (do dono da loja) libera os aparelhos, e o atendente só decora o PIN.

- [X] Pelo link não se chega a nenhuma tela do painel do dono
>> CHECKED

## D140 — Aluno em duas escolas

> **Como testar:** use um CPF com carteirinha ativa e foto aprovada em duas escolas, e uma loja com parceria ativa nas duas. O login `seed-multi` tem mais de um perfil; se ele não tiver duas carteirinhas, cadastre o mesmo CPF como aluno na segunda escola.

Use um CPF com carteirinha em duas escolas.
- [ ] App → Benefícios mostra as ofertas das duas escolas, cada uma com o nome da escola
- [ ] Balcão → busca por CPF → aparece a lista para escolher a carteirinha
- [ ] Escolher uma → veredito normal; "Trocar carteirinha" volta para a lista
- [ ] Busca pelo código da carteirinha vai direto, sem a lista
- [ ] O histórico da loja mostra a escola certa

## D141 — Estatísticas do super admin

- [X] `/admin/estatisticas` abre com 30 dias; 7 dias, 90 dias e "este mês" trocam os números
- [X] Os blocos Clientes, Uso e economia (com variação), Ranking e Parcerias aparecem
- [X] Página de uma escola, de uma loja e de uma rede → "Ver estatísticas" → a tela filtrada só por ela
- [X] Nenhum nome, CPF ou código de aluno aparece

## D142 — Histórico de pausas das parcerias

- [X] Escola → pausar uma parceria e depois reativar
>> Funcionou, mas a Loja não recebe uma informação da pausa; motivos, ou mesmo texto na página de painel ao entrar no login, o sistema só volta a mostrar o card de primeiros passos, que quando clico para aceitar convite, mostra que estamos pausados de parceria com a instituição; isso precisa de um fluxo melhor, e informações mais claras;
> ↳ **Assistente:** aviso de pausa ou fim com motivo e faixa no painel da loja: D142, commits 1c39b01 e 2d8a578; falta o dono testar.
- [x] (coordenação pausa uma parceria, espera alguns minutos e reativa; depois abra como super admin) `/admin/estatisticas` → bloco "Pausas das parcerias" conta a volta e mostra a lista das pausadas agora com "desde"
>> Revisar no códigos se todos os registros estão sendo capturados. Se os tipos de estatísticas que queremos estão sendo enviados para os ADMIN, e se os textos dos cards explicam com clareza realmente o que esta sendo mostrado.
> ↳ **Assistente:** revisão das estatísticas de pausa: commit 1c39b01; falta o dono conferir os textos dos cards.
>> CHECKED

```mermaid
flowchart LR
  P["Escola pausa ou encerra a parceria<br/>com motivo"] --> H["Histórico de pausas<br/>estatísticas do admin: lista das pausadas agora, com 'desde'"]
  P --> L["Loja: aviso com motivo e faixa no painel<br/>(deixa de ver só o cartão de primeiros passos)"]
  P --> E["Escola: situação da parceria como pausada"]
  P --> A["Super admin: bloco 'Pausas das parcerias' em /admin/estatisticas"]
  P --> B["Balcão: a loja pausada não abre o turno<br/>(tela de loja pausada, D159)"]
```

## D143 — Escola ou Empresa
>> OKAY, CHECKED

- [X] Super admin → editar um cliente → tipo "Empresa" (pede motivo)
- [X] Entrar como coordenação dessa empresa → as telas dizem "colaborador", "RH", "gestor de RH", e o menu mostra "Colaboradores"
- [X] Voltar para "Escola" → as palavras voltam
- [X] Admin e loja falam "instituição"

## D144 — Dependentes

- [X] Super admin → liberar dependentes numa escola (edição de suporte, com motivo)
- [X] Titular → `/carteirinha/dependentes` → pedir um dependente menor (nome, CPF, nascimento, parentesco)
- [X] Pedir um dependente de 18 anos ou mais → o formulário pede o e-mail
- [X] Vagas pagas mostram "EM BREVE"
>> Design para telas grandes destes cards é confuso e corta as informações.
> ↳ **Assistente:** corrigido em 17/12 (branch, ainda sem PR). Esta nota tinha ficado sem resposta. Em tela grande os cartões se dividiam em duas colunas estreitas; agora é um por linha, e a data e os textos cabem.
- [X] Coordenação → fila → aprovar o menor → ele aparece na troca de perfil do titular
>> Aprovação escola funciona;
>> Aparece na troca de perfil
- [x] Aprovar o adulto → chega o convite de login no e-mail dele
  - **Como testar:** como titular, peça um dependente de 18 anos ou mais com um e-mail seu que ainda não tem conta. Como coordenação, aprove em Dependentes. O convite chega nesse e-mail, e o link nunca aparece na tela. 
>> CHECKED
- [X] Recusar exige motivo
>> Recusar e remoção pediram motivo.
>> A tela de aprovação de dependentes, não mostra em nenhum momento histórico da instituição; PRECISAMOS acrescentar isso! Assim a escola consegue ter um controle mais fácil de como estão acontecendo as coisas na instituição.
> ↳ **Assistente:** histórico da instituição na tela de dependentes: D160, commits 6600fd1 e 75b2981; falta o dono testar.
>> CHECKED
>> [X] Usuário principal não receber notificação da remoção, e motivo, do dependente dele por parte da instituição.
> ↳ **Assistente:** aviso ao titular com motivo e quem removeu (o papel): D160; falta o dono testar.
>> CHECKED
- [X] O mesmo CPF não pode ser pedido duas vezes na mesma escola
>> [X] Erro aparece quando solicitado com mesmo cpf, tudo certo; problema: o aviso é genérico e não explica o que o usuário deve fazer e qual foi exatamente o erro;
> ↳ **Assistente:** erro curto de CPF repetido junto ao campo (D160 e D162, 8e62a1d); falta o dono testar.
>> CHECKED
- [X] Remover dependente (titular ou escola) com motivo → a vaga fica travada
>> [X] Funciona; mas o admin global e admin escola/empresa podem receber um parecer e pedido para que a vaga volte. Pense em critérios para isso; eles também decidem se esta opção fica liberada para os usuários enviarem o pedido; mas a opção individual para eles já existe, seria só liberar o usuário de visualizar o formulário de pedido para enviar ele.
> ↳ **Assistente:** pedido para liberar vaga, desligado por padrão, só a partir de 30 dias, a instituição decide: D160; falta o dono testar.
>> CHECKED, MAS VAMOS TROCAR DE 30 DIAS PARA 7 DIAS. E ELE SÓ PODE FAZER ESSE PEDIDO 1 VEZ A CADA X MESES (HOJE 6 MESES) EM QUE A INSTITUIÇÃO CONFIGURAR COMO PADRÃO. INSTITUIÇÃO TAMBÉM PODE CONFIGURAR OS 7 DIAS DE TROCA PARA OUTROS. O que acha? Qual sua sugestão? Qual melhor regra de negócios?
> ↳ **Assistente:** feito na D180 (branch, ainda sem PR): espera de 7, 15 ou 30 dias (padrão 7) e uma liberação aprovada por titular a cada 1, 3, 6 ou 12 meses (padrão 6). Recusa não gasta o limite. A instituição escolhe.
- [X] Suspender o titular → o dependente é suspenso junto; reativar → volta junto

## D145 — Caixa de notificações do membro

> **Como testar:** deixe duas janelas abertas, uma como coordenação e outra (anônima) como aluno. Faça cada decisão na primeira e atualize Notificações na segunda. Para o limite, mande 3 avisos pela coordenação: o 4º deve ser recusado com explicação. Os avisos chegam de verdade a todas as contas de teste do público escolhido.

- [X] `/carteirinha/notificacoes` lista os avisos com o número de não lidos no menu
>> Problema: contas novas mostram notificações antigas envidas.
>> Melhorar sistema com regras de negócios já usadas pela maioria dos aplicativos, e o que é usado como standard!!
> ↳ **Assistente:** caixa de notificações passou a seguir o perfil ativo (5de7a89); conferi no código em 16/12: no perfil de um dependente ou filho, a pessoa só vê avisos gerais posteriores ao início do vínculo; falta o dono testar.
>> not checked
> ↳ **Assistente:** continua na lista "Reteste das correções", item Notificações (D145).
- [X] "Marcar como lida" e "Marcar todas como lidas" funcionam
>> [x] Aparece botão abrir nas notificações, e esse botão não faz nada. Remover ele.
> ↳ **Assistente:** botão 'Abrir' removido, commit 5de7a89; falta o dono testar.
>> CHECKED
- [x] Aprovar ou recusar a foto, a correção, o dependente e suspender ou reativar → chega o aviso automático
- [X] Carteirinha de menor → o responsável também recebe ("Carteirinha de <nome>")
- [X] Coordenação → mandar um aviso para todos, só alunos, só funcionários ou só dependentes → mostra a contagem antes
- [ ] O 4º aviso da escola na mesma semana é recusado

## D146 — Redes (super admin)

> **Como testar:** super admin → Redes. Use e-mails seus, como `voce+rede1@…`, para ver os convites chegarem. "Reenviar convite" e "Corrigir e-mail" só aparecem enquanto a pessoa não ativou a conta.

- [X] `/admin/redes` lista as redes com nome, situação, unidades e administradores
- [] "Nova rede": nome, identificador e e-mail da primeira administradora → a rede aparece na lista
>> O email da primeira administradora não esta aparecendo na primeira tabela em */admin/redes; a lista de administradores apenas aparece dentro das informações */admin/redes/[id];
> ↳ **Assistente:** feito na D181 (branch, ainda sem PR): o e-mail aparece na lista.
>> Aproveitando que estamos olhando sobre as redes, configurar mais infos relevantes para Admin nas páginas. Faça suas sugestões
> ↳ **Assistente:** feito na D181: membros contra o limite, instituições com problema, convites pendentes e as 10 últimas mudanças.
- [ ] O e-mail novo recebe o convite; com o e-mail de uma conta já ativa, só ganha o papel (sem convite)
>> Realmente hoje acontece isso. Mas acho que você me entendeu errado, a pessoa já tem uma conta ela não recebe o convite de ativação, mas precisamos de um email de aceite de convite para ser administrador da rede. E a lista de convite também pode ser revogada depois de enviada, pois o email pode acabar sendo enviado errado.
> ↳ **Assistente:** feito na D175, já no `main` (PR #86): quem já tem conta recebe um convite por e-mail e só administra depois de aceitar; o convite pode ser cancelado ou reenviado. Teste na seção D175.
- [x] Identificador repetido → erro no campo
>> CHECKED. Mas ela mostra 3 mensagens de erros, uma form-inline, toast e card de erro; retirar o card de erro, deixar o form-inline e toast também.
> ↳ **Assistente:** o cartão saiu, ficam o erro no campo e o aviso: D177 (PR #88), em todos os formulários com dado repetido.
- [x] `/admin/redes/[id]` → renomear com motivo (mínimo 10 caracteres) → o nome muda
- [ ] Adicionar administrador, reenviar convite e corrigir e-mail (só enquanto convidado)
>> revisar acima, não esta acontecendo
> ↳ **Assistente:** resolvido pela D175: "Reenviar convite" e "Cancelar convite" valem também para quem já tem conta.
- [ ] Remover administrador com motivo; **a última administradora não pode ser removida**
- [x] A administradora convidada entra e vê o painel da rede

>> Pergunta: O ADMIN de Rede recebe NOTIFICAÇÕES DE TUDO, que acontece? Precisamos criar algumas coisa para que ele possa escolher quais tipos notificações ele quer receber.
> ↳ **Assistente:** hoje a rede recebe só os comunicados da plataforma. Com a D181 (branch, ainda sem PR) ela passa a receber três avisos e liga ou desliga cada um: instituição pausada, reativada ou encerrada; limite de membros perto do fim; resumo do mês.

## D147 — Dono da loja cancela uso

> **Como testar:** abra o balcão, registre um uso e entre como dono da loja em Histórico. Para o último item, procure um uso de ontem ou antes: ele não pode ter "Cancelar".

- [x] Registre um uso no balcão e entre como dono da loja → histórico → "Cancelar" aparece nesse uso
- [x] O motivo é obrigatório (3 a 280 caracteres); depois de cancelar, o limite ou o estoque volta
- [x] Um uso com mais de 24 h não mostra "Cancelar"

## D148 — Excluir a própria conta
Use uma conta criada só para isso, porque a exclusão não tem volta.

> **Como testar:** crie um aluno com um e-mail seu, ative a conta e entre nela. Em Minha conta → "Excluir conta", peça o código (vale 15 minutos e só 3 códigos por hora) e teste primeiro um número errado. Para as duas recusas, entre como coordenação e como um aluno menor de 18 anos: nenhum deles consegue excluir.

- [ ] Membro → Minha conta → "Excluir conta" explica o que sai
- [ ] "Enviar código" → chega um e-mail com 6 números
- [ ] Código errado → recusa; código certo → a conta sai e a sessão termina
- [ ] Depois disso, o login com esse e-mail não funciona
- [ ] Coordenação/loja (conta com papel) → a exclusão é recusada com explicação
>> PEDI EXCLUSÃO DA CONTA DE LOJA [PARCEIRO], E O ENVIO DA SOLICITAÇÃO FOI ACEITO.! Essa informação chega apenas para o Admin do sistema. Mas a informação de que ele precisa de outra pessoa para exclusão deveria vir para o usuário também, e se mesmo assim ele solicitar o cancelamento, ai chega no Admin com essa informação, com os dados para entrar em contato por email/e no sistema, e então fazer a confirmação da solicitação de exclusão. // Na página do admin, eu consigo cancelar a solicitação e enviar o motivo. E email é enviado para o usuário sobre o motivo de cancelar a solicitação de exclusão de conta. Não confirmei se tem email confirmando a exclusão propriamente dita.
> ↳ **Assistente:** hoje o aviso "é a única pessoa responsável" aparece só para o super admin, na página do pedido, junto com o contato. Mostrar também para a pessoa, antes de ela enviar, ainda não existe: entrou no [BACKLOG.md](BACKLOG.md). Sobre o e-mail: ao **concluir**, o sistema envia um e-mail à pessoa (D163). Para conferir, conclua o pedido de uma conta criada só para o teste.
> ↳ **Assistente (17/12):** feito na D179 (branch, ainda sem PR): a pessoa vê o aviso em Minha conta antes de enviar, e ainda pode enviar.
- [ ] Carteirinha de menor de 18 → a exclusão é recusada


## D149 — 5 tipos novos de oferta

> **Como testar:** dono da loja → Ofertas → Nova oferta, uma de cada tipo. Entre como coordenação → Ofertas das lojas para aprovar. Teste o uso no balcão. Em "Reconquista", o mínimo é 30 dias sem voltar: confira pelo menos que quem usou a loja hoje **não** vê a oferta. Em "Progressiva", use N = 2 e registre usos até o atendente ver o aviso de desconto maior. Publicar avisa os alunos de teste; pause as ofertas depois.
Entre como dono da loja e crie uma oferta de cada tipo; depois aprove como escola.

- [ ] **Evento**: exige início e fim, com no máximo 31 dias
- [ ] **Estoque limitado**: com N = 1, após 1 uso aparece "esgotado"; cancelar o uso devolve a unidade
- [ ] **Reconquista**: só aparece para quem já usou a loja e não volta há X dias
- [ ] **Horário morto**: exige menos de 7 dias ou uma faixa de horário; mostra a caixa "Avisar os membros"
- [ ] **Progressiva**: a cada N usos, o próximo mostra "desconto maior" para o atendente

## D150 — Push no celular

> **Como testar:** use um celular de verdade. No iPhone, instale o izcool pass na tela inicial antes. Entre como aluno → Avisos → "Ativar avisos no celular" → permita. Depois publique uma oferta relâmpago pela loja (e aprove, se precisar). Para o teto, coloque 1 em Escola → Configurações e publique duas ofertas: só a primeira manda push.

- [ ] Membro → Avisos → "Ativar avisos no celular" → o celular pede permissão
- [x] Publicar uma oferta relâmpago → chega o push no celular do membro
- [ ] Escola → Configurações → o teto semanal de push (0 a 7) pode ser editado
- [ ] Depois de atingir o teto, não chega mais push naquela semana (a oferta continua no catálogo)
- [ ] Aniversário e reconquista dependem do cron diário: confira nos logs de Cron da Vercel que o `push` rodou sem erro

## D151 — Bloco Negócio e health score

- [X] `/admin/estatisticas` mostra o bloco Negócio ("Cobrança ainda não ligada" + "Previsto pelos planos")
- [X] O ranking das escolas em risco aparece com Saudável, Atenção e Risco
- [X] O detalhe de um cliente mostra a nota de 0 a 100

## D152 — NPS depois do uso

> **Como testar:** registre um uso aprovado no balcão (cortesia não conta), entre como esse aluno → Notificações e responda com uma nota de 0 a 10. Para a loja ver a nota, são precisas 5 respostas de contas diferentes; com menos, o certo é **não** aparecer.

- [x] Após um uso aprovado, o membro recebe "Você indicaria <loja>?" na caixa de avisos
- [x] Responder com 1 toque funciona; não dá para responder de novo
- [x] Um novo uso na mesma loja em menos de 30 dias não pergunta de novo
- [ ] A loja vê o NPS só a partir de 5 respostas

## D153 — Relatório mensal em PDF

> **Como testar:** entre como coordenação e depois como dono da loja → Estatísticas. Baixe o mês atual e um anterior, abra o PDF no celular e no computador e procure nomes e CPFs: não pode ter nenhum.

- [ ] `/instituicao/estatisticas` → "Baixar relatório do mês" → o PDF abre sem nome nem CPF
- [ ] `/parceiro/estatisticas` → mesmo botão → o PDF abre
- [ ] É possível escolher os meses anteriores
- [ ] O aviso do dia 1 vem do cron `monthly-report`: confira em 01/01 (caixa + e-mail)

## D154 — Verificação em duas etapas opcional

> **Como testar:** comece pelo dono da loja (serve também para o alerta da D137). Guarde os 10 códigos de recuperação. Para desligar depois, me peça: não há botão para isso.

- [ ] Coordenação → Minha conta → "Verificação em duas etapas" → "Ver como funciona e ativar" mostra o guia
- [X] Leitura do QR code no Google/Microsoft Authenticator → primeiro código → 10 códigos de recuperação
- [X] Sair e entrar de novo → pede o código
- [ ] `/verificacao/recuperar` com um código de recuperação → pede para cadastrar o app de novo
- [ ] O mesmo vale para a loja e para a rede; aluno e responsável **não** veem a opção
- [ ] Para desligar depois do teste: `reset-mfa.mjs` (peça ao assistente)

## D155 — Central de avisos do super admin

> **Como testar:** entre como coordenação, rede e dono da loja para ver o sino. Para pausar um tipo, use um celular com avisos ativados: super admin → Avisos → pause "Comunicados" → mande um Comunicado (chega só na caixa) e um Sistema (chega no celular). Religue no fim.

- [X] `/admin/notificacoes` → escolher o público (todos, escola, rede, loja, papel, uma conta) → mostra quantas contas e aparelhos antes de enviar
- [X] Aviso **Sistema** → chega push mesmo acima do teto
- [X] Aviso **Comunicado** → respeita o teto e a preferência da pessoa
- [ ] Coordenação, rede e dono de loja têm o sino e a página "Avisos" na própria área
- [ ] Escola → aviso com "Enviar também no celular" → só 1 por semana
- [ ] Pausar o push de um tipo → nada sai desse tipo; Sistema continua saindo
- [ ] Teto da plataforma e trava do teto de uma escola (a escola deixa de editar)
- [ ] Os números do envio aparecem (contas, entregues, falhas, clicados)

## D156 — Balcão offline

> **Como testar:** use um celular como balcão. Ligue o modo offline na loja **antes** de abrir o turno, espere a lista baixar e coloque em modo avião. Use o código da carteirinha, não o CPF. Para a pendente recusada, suspenda a carteirinha **antes** de registrar o uso no aparelho sem internet. No fim, reative a carteirinha e desligue o modo offline.

- [ ] `/admin/parceiros/[id]` → ligar o modo offline da loja
- [ ] Abrir o link do balcão → abrir o turno com internet (a lista é baixada)
- [ ] Desligar a internet do aparelho → o **código** da carteirinha funciona, o CPF não; o uso fica "pendente"
- [ ] Religar a internet → o pendente vira uso aprovado no histórico
- [ ] Pendente de uma carteirinha inválida → é recusado e o dono da loja e a coordenação recebem aviso
- [ ] Encerrar o turno → a lista some do aparelho
- [ ] Desligar o modo offline no admin → o balcão deixa de ter a lista

```mermaid
sequenceDiagram
  participant A as Super admin
  participant T as Aparelho (turno)
  participant S as Servidor
  A->>S: liga o modo offline da loja
  T->>S: abre o turno com internet
  S-->>T: lista mínima (código, primeiro nome, tipo, validade), até 24 h
  Note over T: sem internet: só o código da carteirinha vale (CPF não)
  T->>T: registra uso como pendente (até 50 no turno)
  T->>S: internet volta: sincroniza, assinado pelo turno
  S-->>T: pendente vira uso aprovado no histórico
  S-->>S: carteirinha inválida: recusa e avisa dono da loja e coordenação
  T->>T: encerrar o turno apaga a lista do aparelho
```

## D157 — Modo suporte (ver como a pessoa)

- [X] `/admin/contas/[id]` → "Ver como esta pessoa" → perfil + motivo (10+) + senha
- [X] Aparece a faixa vermelha com o nome, até que horas e o botão "Encerrar"
- [X] Navegar pela área da pessoa funciona; **qualquer ação de salvar é recusada**
- [X] Depois de 30 min a sessão termina sozinha; "Encerrar" termina na hora
- [X] Outro super admin, conta suspensa ou convidada → a opção não existe
- [X] `/admin/seguranca/auditoria` mostra o início com o motivo, as páginas vistas e o fim

```mermaid
sequenceDiagram
  participant A as Super admin
  participant S as Sistema
  participant P as Área da pessoa
  A->>S: /admin/contas/[id], 'Ver como esta pessoa' (perfil, motivo, senha)
  S-->>A: sessão de suporte de 30 minutos, faixa vermelha com 'Encerrar'
  A->>P: navega pelas telas (só leitura)
  P-->>S: página vista vai para a auditoria
  A->>P: tenta salvar algo
  P-->>A: recusado (guard e transação só leitura); vira evento de segurança
  A->>S: Encerrar (ou passam 30 min)
  S-->>A: sessão termina; fim registrado em /admin/seguranca/auditoria
```

---

## D171 — Links novos, Membros e Moderação

Use o site de testes. Se um link antigo não abrir a página certa, anote o link.

- [x] **Links antigos:** como coordenação, abra `/escola`, `/escola/alunos`, `/escola/moderacao` e `/escola/config`. Cada um abre a página nova, e o endereço na barra muda para `/instituicao/…`. Em `/escola`, o item Painel fica destacado no menu.
- [x] **Links antigos do admin:** abra `/admin/escolas`, `/admin/avisos`, `/admin/planos`, `/admin/retencao` e `/admin/marca`. Abrem em `/admin/instituicoes`, `/admin/notificacoes`, `/admin/financeiro/planos`, `/admin/seguranca/retencao` e a aba Ícones de `/admin/site`.
- [x] **Link antigo da loja:** `/parceiro/escolas` abre `/parceiro/instituicoes`. O link do balcão (`/balcao/<código>`) continua o mesmo.
- [x] **Membros, escola:** a lista mostra alunos, funcionários e dependentes juntos. No topo, cada tipo tem os seus números, e o limite do plano diz que dependentes não contam.
- [x] **Membros, filtro:** em Tipo, escolha Dependentes. Cada linha diz de quem a pessoa é dependente, e o nome abre a página do dependente.
- [x] **Membros, cadastrar e importar:** com Tipo em "Todos", os dois botões perguntam antes se é aluno ou funcionário. Com o filtro em Alunos, vão direto.
- [x] **Membros, CPF:** busque por um CPF completo. A pessoa aparece, e o CPF não fica no endereço.
- [x] **Colaboradores, empresa:** entre como RH de uma empresa. A página se chama "Colaboradores", e o filtro Tipo tem Colaboradores e Dependentes.
- [ ] **Moderação:** com uma foto e um pedido de dependente esperando, o menu mostra a soma em Moderação. A página mostra cada fila, e as abas levam a Fotos, Solicitações e Dependentes.
- [ ] **Modo suporte:** como super admin, use "Ver como esta pessoa" numa coordenação. As páginas `/instituicao/…` abrem, e nada pode ser salvo.
>> CHECKED OKAY

## D172 — Número de versão e novidades

Já está no `main` (PR #79): teste no site de testes.

- [x] **Minha conta:** como coordenação, loja e aluno, o fim da página mostra "Versão 2026.12.1".
- [x] **Super admin:** em Minha conta aparecem também "Teste" e o código do commit.
- [x] **Novidades:** leia o [CHANGELOG.md](../CHANGELOG.md) e anote com `>>` aqui o que quiser mudar no texto.

## D173 — Página Sistema e registros

Já está no `main` (PR #80, merge em 16/12/2026): teste no site de testes. As tarefas diárias rodam lá uma vez por dia.

- [x] **Sistema:** super admin → Sistema mostra a versão, os e-mails, os erros da semana e as 6 tarefas diárias.
- [x] **Um dia depois do merge:** as tarefas aparecem "Em dia", e Retenção de dados aparece "Desligada". Antes disso é normal ver "Ainda não rodou" ou "Atrasada".
- [ ] **Código do erro (só na produção, depois do envio):** em Segurança, abra um erro novo, copie o `trace` de "Detalhes técnicos" e busque por ele em "Código do erro": o mesmo evento aparece. No site de testes não há `trace`, porque o Sentry está ligado só na produção.
>> Não vi na produção ainda
- [ ] **UptimeRobot (só na produção, depois do envio):** crie o monitor de `/api/health/jobs`, passo 8 do [OPERACAO.md](OPERACAO.md) §4. Criado antes do envio, ele dá alarme falso.
>> Não vi na produção ainda

## D174 — Métricas e quem vê o quê

Já está no `main` (PR #82, merge em 16/12/2026): teste no site de testes.

- [ ] **O que é coletado:** super admin → Estatísticas → "Métricas e quem vê". Abra os grupos: cada métrica mostra o valor e desde quando existe.
- [ ] **Quem vê:** na aba Dono da loja, desmarque uma métrica e um detalhe de outra, salve e recarregue: a escolha continua. "Voltar ao padrão" e Salvar desfaz. Em Auditoria aparece "Métricas de um perfil alteradas".
- [ ] **Recusa no balcão:** consulte uma carteirinha sem foto aprovada, duas vezes. Em "Balcão", "Recusas no balcão" sobe 1, não 2, e "Turnos abertos" conta o turno.
- [ ] **Interesse:** como aluno, busque algo que não existe e abra uma oferta. Em "Acesso e interesse", os números sobem 1.
- [ ] **Um dia depois do merge:** o valor de ontem aparece nas métricas, e em Sistema a tarefa "Limpeza do banco" está "Em dia".

## D175 — Aceite do convite de administrador

Vem da sua nota da D146. Teste no preview do PR, antes do merge. Use um e-mail seu que **já tem conta ativa** no site de testes.

- [ ] **Convite:** super admin → Redes → uma rede → "Adicionar administrador" com esse e-mail. Aparece "Convites aguardando resposta", e a pessoa ainda **não** vê a rede.
- [ ] **E-mail:** chega "Convite para administrar <rede>", com o prazo de 7 dias. "Ver o convite" pede o login e abre `/convites`.
- [ ] **Aceitar:** depois de "Aceitar convite", a rede aparece em "Como você quer entrar?".
- [ ] **Recusar e cancelar:** em outro convite, recuse. Em mais um, cancele como super admin: `/convites` mostra "Nenhum convite pendente".
- [ ] **Reenviar:** "Reenviar convite" manda outro e-mail e renova o prazo.
- [ ] **Instituição e loja:** o mesmo em "Adicionar coordenação" e "Adicionar responsável".
- [ ] **Loja nova convidada pela instituição:** coordenação → Lojas parceiras → convide uma loja com o e-mail de uma conta ativa que não tem carteirinha, loja nem outro acesso (por exemplo, alguém removido de uma rede). A pessoa só entra no painel da loja depois de aceitar. E-mail já usado em outro acesso continua recusado.
- [ ] **E-mail novo errado:** cadastre uma rede com um e-mail sem conta. "Cancelar convite" funciona mesmo sendo a única administradora.

## D176 — E-mail do membro e "Dados incompletos"

Vem das suas notas em "GENERAL ADJUSTMENTS". Teste no preview do PR, com o login da coordenação.

- [ ] **E-mail escondido:** Membros → alguém com "Acesso ativo". Aparece "E-mail (login da pessoa)" escondido, como `an***@gmail.com`.
- [ ] **Mostrar completo:** o e-mail aparece, com "Esta consulta fica registrada na auditoria.", e some depois de 30 segundos. Como super admin, a Auditoria mostra "E-mail consultado".
- [ ] **Quem ainda não ativou:** continua o e-mail que a instituição digitou, aberto, ou "—" se não há.
- [ ] **Editar:** em quem já ativou, o campo "E-mail (login da pessoa)" não fica mais vazio.
- [ ] **Dados incompletos:** um aluno sem matrícula, curso ou turma mostra a etiqueta em Matrícula. No computador, passe o mouse; no celular, toque. Preencha tudo: a etiqueta some.

## D177 — Foto: cancelar, prévia de 10 minutos e erros

Vem das suas notas sobre a foto. Teste no preview do PR, com o login de um aluno.

- [ ] **Cancelar:** Foto → escolha uma foto → "Cancelar". A prévia some e aparece "Foto cancelada."; a foto aprovada continua na carteirinha.
- [ ] **Dez minutos:** a prévia diz até que horas vale. Deixe a página aberta até lá: ela some sozinha, com um aviso.
- [ ] **Sair da conta:** com uma prévia aberta, saia e entre de novo. A prévia não está mais lá.
- [ ] **Foto recusada:** envie uma foto muito pequena. O motivo aparece no aviso, sem cartão vermelho na página.
- [ ] **Rede nova:** como super admin, crie uma rede com um identificador que já existe. O erro fica no campo e no aviso, sem o cartão.
- [ ] **Planilha recusada:** Membros → Importar, com um arquivo que não serve. O motivo aparece junto do arquivo.

## D178 — Recusa no balcão por falta de foto

Vem das suas notas sobre o balcão. Teste no preview do PR, com o balcão da loja, um aluno e a coordenação.

- [ ] **Nunca enviou:** no balcão, consulte alguém sem foto. Aparece "Foto ainda não enviada", a frase para dizer à pessoa e o próximo passo.
- [ ] **Esperando:** a pessoa envia a foto; consulte de novo. Aparece "Foto esperando aprovação".
- [ ] **Recusada:** recuse a foto como coordenação; consulte de novo. Aparece "A escola pediu outra foto", sem o motivo.
- [ ] **Aviso à pessoa:** em Avisos, "Envie a foto".
- [ ] **Aviso à instituição:** em Notificações, "Desconto recusado por falta de foto aprovada"; "Abrir ficha" leva à pessoa certa.
- [ ] **Sem repetição:** consulte a mesma pessoa várias vezes. Não chega outro aviso por 7 dias.
- [ ] **Cortesia:** sem foto aprovada, o botão de cortesia não aparece.

## D179 — Encerramento: a única pessoa responsável

Teste no preview do PR.

- [ ] **Única responsável:** entre como dono de uma loja sem outro responsável → Minha conta → Encerrar a conta. O aviso com o nome da loja aparece antes do formulário.
- [ ] **Com outra pessoa:** numa instituição com duas pessoas ativas na coordenação, o aviso não aparece.
- [ ] **Secretaria:** o aviso nunca aparece.

## D180 — Liberar vaga de dependente

Teste no preview do PR, com a coordenação e um titular.

- [ ] **Regras:** Dependentes → Pedidos de vaga. Ligue, escolha a espera (7, 15 ou 30 dias) e o limite (1, 3, 6 ou 12 meses) e salve. Recarregue: continua como você deixou.
- [ ] **Super admin:** na edição da instituição, as mesmas regras pedem um motivo e aparecem em Alterações.
- [ ] **Espera:** como titular, remova um dependente aprovado. Na vaga travada aparece a data a partir da qual pode pedir.
- [ ] **Secretaria:** não vê o formulário das regras.

## D181 — Redes: informações e avisos

Teste no preview do PR, como super admin e como quem administra uma rede.

- [ ] **Lista:** super admin → Redes. Aparecem o e-mail de quem administra, os membros contra o limite e as instituições com problema.
- [ ] **Página da rede:** cada instituição mostra membros e limite; "Mudanças recentes" mostra o que você acabou de mudar.
- [ ] **Escolher avisos:** entre como a rede → Notificações → "O que você quer receber". Desligue um, salve e recarregue: continua desligado.
- [ ] **Instituição pausada:** como super admin, suspenda uma instituição da rede e depois reative. A rede recebe os dois avisos, com o nome da instituição e nenhum nome de pessoa.
- [ ] **Limite e resumo do mês:** saem nas rotinas diárias (o resumo, no começo do mês); não dá para testar na hora.

## Reteste das correções que você pediu

Estes pontos saíram das suas notas `>>`. O item original já está marcado, mas a correção veio depois: confira só a correção.

- [ ] **Painel da loja e da escola (D137):** com os primeiros passos concluídos, o Painel mostra um resumo com links para as páginas completas.
- [ ] **Cadastro de aluno (D138):** digite um CPF errado e salve. Nada do que foi digitado some, e há um botão "Cancelar" que volta para Alunos.
- [ ] **Importação (D138):** envie uma planilha com uma linha errada. As etapas são Arquivo, Revisão e Importação; o cartão de envio só aparece na primeira; "Voltar" funciona; as listas abrem e fecham, com 25 linhas por vez.
- [ ] **Código único da loja (D159):** em Atendentes, gere o código da loja e abra o link do balcão numa janela anônima. Um código libera o aparelho, e cada atendente entra só com o PIN.
- [ ] **PIN errado (D159, D162):** erre o PIN. A tela diz quantas tentativas restam e, depois de 5 erros seguidos, manda falar com o responsável da loja, nunca com a escola. Não passe de 20 erros em 15 minutos, ou o aparelho fica bloqueado por um tempo.
- [ ] **Loja pausada (D159):** pause a loja como super admin e abra o link do balcão. A tela diz que a loja está pausada, o que falar ao cliente e os próximos passos. Reative depois.
- [ ] **Parceria pausada (D142):** como coordenação, pause uma parceria com motivo. No Painel da loja aparecem uma faixa e um aviso com esse motivo. Reative depois.
- [ ] **Dependentes, histórico (D160):** coordenação → Dependentes → aba Histórico mostra pedidos, aprovações, recusas e remoções.
- [ ] **Dependentes, remoção (D160):** remova um dependente como coordenação. O titular recebe um aviso com o motivo e "a coordenação", sem o nome da pessoa.
- [ ] **Dependentes, CPF repetido (D160, D162):** peça um dependente com um CPF já usado. O erro aparece no campo, explica o que conferir, e nada é apagado.
- [ ] **Dependentes, liberar vaga (D160):** a opção começa desligada. Ligue como coordenação ou super admin: a espera agora é a da D180 (7, 15 ou 30 dias), então confira que a opção liga e que a tela explica o prazo.
- [ ] **Notificações (D145):** não há mais o botão "Abrir" que não fazia nada, e o perfil de um dependente novo não mostra avisos gerais antigos.

## Novidades de 15 e 16/12 sem item próprio

- [ ] **D163, encerramentos:** como secretaria, envie um pedido em Minha conta e depois use "Retirar o pedido". Com outra conta, envie um pedido; como super admin, abra Encerramentos, mude a situação, escreva uma nota e cancele com motivo: a pessoa recebe o motivo por e-mail.
- [ ] **D163, concluir:** use **só uma conta criada para o teste**, porque concluir remove o acesso de verdade. Com a única pessoa responsável por uma loja, aparece "Ainda não dá para concluir".
- [ ] **D165, segundo responsável:** super admin → Instituições → uma instituição → "Adicionar coordenação", com um e-mail seu. Depois, Parceiros → uma loja → "Adicionar responsável". O convite chega; repetir o mesmo e-mail mostra o erro no campo.
- [ ] **D165, loja bloqueada:** uma loja bloqueada sem nenhum responsável com conta ativa não pode voltar a ficar ativa.
- [ ] **D167, formulário de oferta:** dono da loja → Ofertas → Nova oferta. Marque, por exemplo, Alunos e Dependentes de alunos, escolha as datas no calendário e salve. Ao editar, tudo continua marcado. Sem nenhum grupo, aparece "Escolha ao menos um grupo.". No balcão, quem está fora dos grupos não consegue usar a oferta. Publicar avisa os alunos de teste.
- [ ] **PR #75, recarregar sozinha:** esse erro é raro e difícil de provocar. Basta confirmar que as telas abrem normalmente, sem recarregar sozinhas.

---

## Antes de enviar à produção (assistente prepara, dono executa)

- [ ] As 45 migrations de `20261128000100` (D139) a `20261217000700` (D181), na ordem dos nomes, aplicadas na produção **antes** do código (PILOTO §7)
- [ ] Chaves novas na Vercel de produção: `VAPID_*` (D150) e `RESEND_API_KEY` (D148)
- [ ] Dados criados só para estes testes apagados no banco de teste (skill `test-data`)
