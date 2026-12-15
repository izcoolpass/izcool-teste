# Validação de D137 a D157 no site de testes

Lista do dono para liberar D137 a D157 para a produção (D158). Nenhuma delas está na produção ainda. Tudo no site de testes,
https://izcool-teste-alpha.vercel.app, com os logins do seed (`login.txt`). Abra cada tela no celular e
no computador. Marque `[x]` no que passou; anote ao lado o que falhou e mande para o assistente.

Quando tudo estiver marcado: troque a etiqueta para `validado` e siga o [OPERACAO.md](OPERACAO.md) §4
(migrations de produção primeiro, depois `git push producao main`).

### Legenda

- `[X]` / `[x]`: validado pelo dono. Não mexi em nenhum.
- `[~]`: feito pelo assistente (com a decisão D### ou o commit), aguardando o dono testar no site de testes. Quando só parte foi feita, a etiqueta diz `parcial: falta …`.
- `[ ]`: não feito, não conferi ou depende do dono testar pela primeira vez.
- Linhas `> ↳ **Assistente:**` respondem a uma nota `>>` do dono; o texto do dono ficou intacto.
- Os itens do dono que valem como solicitação ao assistente (bloco abaixo) foram agrupados por assunto, sem perder nenhuma linha.
- O que não consegui conferir no código está dito na própria etiqueta. As correções de 15/12 (D162) estão no PR #67 e os encerramentos (D163) na branch `feat/d163-encerramentos`, com PR próprio: teste cada um no preview do seu PR.

## Resumo

| Seção | Validado pelo dono `[X]` | Feito, aguardando teste `[~]` | Pendente `[ ]` | Pedidos nas notas atendidos (↳) |
|---|---|---|---|---|
| SOLICITAÇÕES GERAIS PARA VOCÊ CLAUDE ARRUMAR NO SISTEMA | 0 | 12 | 5 | 0 |
| D137 | 3 | 0 | 1 | 2 |
| D138 | 3 | 0 | 0 | 2 |
| D139 | 8 | 0 | 0 | 4 |
| D140 | 0 | 0 | 5 | 0 |
| D141 | 4 | 0 | 0 | 0 |
| D142 | 1 | 0 | 1 | 2 |
| D143 | 4 | 0 | 0 | 0 |
| D144 | 9 | 0 | 1 | 4 |
| D145 | 4 | 0 | 2 | 2 |
| D146 | 2 | 0 | 6 | 0 |
| D147 | 0 | 0 | 3 | 0 |
| D148 | 0 | 0 | 6 | 0 |
| D149 | 0 | 0 | 5 | 0 |
| D150 | 0 | 0 | 5 | 0 |
| D151 | 3 | 0 | 0 | 0 |
| D152 | 0 | 0 | 4 | 0 |
| D153 | 0 | 0 | 4 | 0 |
| D154 | 2 | 0 | 4 | 0 |
| D155 | 3 | 0 | 5 | 0 |
| D156 | 0 | 0 | 7 | 0 |
| D157 | 6 | 0 | 0 | 0 |
| Antes de enviar à produção (assistente prepara, dono executa) | 0 | 0 | 3 | 0 |
| **Total** | **52** | **12** | **67** | **16** |

### Pendentes que dependem do dono

Só o dono consegue conferir, porque dependem do aparelho, da caixa de e-mail ou do ambiente de produção:

- E-mails reais: código de 6 números da exclusão (D148), convite de dependente adulto (D144), convite de administrador de rede (D146), pedido de encerramento ao contato@ e ao `ALERT_EMAIL_TO` (D161, D163) e e-mails de cancelamento e conclusão (D163).
- Push no celular: permissão, oferta relâmpago, teto semanal (D150, D155).
- Cron na Vercel: `push` diário, `monthly-report` em 01/01 (D150, D153).
- Chaves de produção: `VAPID_*` e `RESEND_API_KEY` (veja o fim deste arquivo) e as migrations de produção.
- Balcão offline no celular em modo avião (D156) e câmera ou galeria no celular (ainda não implementado).
- Verificação em duas etapas com app autenticador (D154) e o modo suporte com MFA no `admin-teste` (D157).

---

---
## SOLICITAÇÕES GERAIS PARA VOCÊ CLAUDE ARRUMAR NO SISTEMA
### Buscas e geral
- [~] Nas telas que temos campos de busca, eles já devem ir atualizando enquanto é digitado os dados sem precisar clicar em enter; confirmar se todos estão funcionando assim já.; — _feito: todas as telas com campo de busca filtram enquanto você digita, com um atraso curto: alunos, funcionários, instituições, parceiros e contas, catálogo de benefícios, ofertas e endereços da loja; falta o dono testar_

### Alunos
- [~] Acrescentar ordenação nas colunas da tabela da página Alunos — _feito: commits 67206a7 e 3709648; falta o dono testar_
- [~] Acrescentar filtros de Foto, Acesso, na tabela da página Alunos — _feito: filtros de Foto e Acesso, commits 67206a7 e 3709648; falta o dono testar_
- [~] Acrescentar alguma forma de também conseguir pesquisar curso e turma na tabela da página Alunos — _feito: busca por curso e turma, commit 67206a7; falta o dono testar_

### Menu lateral
- [~] No menu lateral, deixar a barra de scroll não visível. Criar recolher e expandir para o menu, para que as tabelas possam ocupar mais espaço da tela quando assim feito; ao recolher trocar o logo para apenas 'iz'; Melhorar a visualização do nome da empresa junto a logo no topo do menu, pois hoje o izcool é muito maior que o nome da loja, e precisamo ficar olhando na parte inferior do menu para saber quando esta logado e sobre o que; no bottom do menu, em que mostra 'minha conta' e 'sair', fica fixado, e o restante do menu, se precisar fazer scrool, "passa por baixo"; lembrando que recolher recolher também 'minha conta' e 'sair'; — _feito: recolher e expandir, logo 'iz' ao recolher, barra de rolagem oculta, nome da instituição ou loja em destaque logo abaixo do logo, e Minha conta e Sair fixos no rodapé, commit 6a89e2c; falta o dono testar_

### Contas e exclusão (zona perigosa)
- [~] Remover 'Sou responsável por um aluno' de contas de Admin(RH/Coordenação) de Empresas/Escolas, já que eles não podem ser responsáveis por nenhum usuário até mesmo pois eles não tem carteirinha — _feito: D161, commit e688a8e (só o perfil de aluno vê o pedido de responsável); falta o dono testar_
- [~] Contas de Admin(RH/Coordenação) de Empresas/Escolas precisam ter um botão que envia um email no momento de solicitação de exclusão da conta para o administrador de todo o sistema, assim ele entra em contato com este usuário, os dados para entrar em contato devem ser enviados pelo usuário pedindo essa exclusão, assim como as informações principais do usuário para identificação, contrato primário de assinatura de contrato, etc (revisar muito bem sobre esta parte). Assim como também esta parte de exclusão deve ser tratato como 'zona perigosa', com cores vermelhas como principais, e confirmações de exclusão; — _feito: D161 (e-mail ao contato@ e ALERT_EMAIL_TO, commit 5fca357), e-mail dividido em seções (8e62a1d) e D163 (fila /admin/encerramentos); falta o dono testar, inclusive o e-mail_
- [~] Sessões de 'Sair' e 'Exclusão' de contas, devem ser danger zones, consequentemente cores vermelhas. — _feito: D161, commit e688a8e; falta o dono testar_

Fluxo do pedido de encerramento (D161 e D163):

```mermaid
flowchart TD
  A["Admin RH/Coordenação, equipe, loja ou rede<br/>Minha conta → Zona perigosa (vermelha)"] --> B["Envia pedido de encerramento<br/>contato, mensagem de 10 a 1000 caracteres"]
  B --> C["E-mail ao contato@izcool.com.br e ao ALERT_EMAIL_TO<br/>conta, papéis, contrato aceito, parcerias (sem CPF e sem IP)"]
  B --> D["Fila /admin/encerramentos<br/>Novo"]
  D --> E["Super admin entra em contato<br/>Em contato"]
  D --> F{"Decisão"}
  E --> F
  F -->|"Concluir: motivo + senha do super admin"| G["Remove acessos de equipe e encerra sessões<br/>avisa por e-mail; não apaga alunos, lojas nem o login"]
  F -->|"Cancelar com motivo"| H["Pessoa recebe o motivo por e-mail; conta não muda"]
  B -->|"A própria pessoa retira"| R["Pedido cancelado; conta não muda<br/>novo pedido só 24 horas depois do primeiro"]
  G -.->|"Trava: único ativo na coordenação, loja ou rede"| I["Não conclui, salvo instituição cancelada, rede cancelada ou loja bloqueada"]
```


15/12/2026
### Admin: links, filtros e instituição
- [~] mudar os links, exemplo "*/admin/escolas" leva para página de instituições pelo login de Administrador do sistema; faça mapeamento de tudo isso, dos links e como funcionam, e traga uma tabela de como esta hoje, o que o link representa, e sua sugestão de mudança. — _parcial: o mapeamento está na seção 'Mapa de links' abaixo; nenhuma rota foi renomeada ainda_
- [ ] em "*/admin/escolas" (link atual), não temos como filtrar a tabela pela colunas: Tipo, Prefixo, Rede, Membros;
- [ ] já dentro da página individual de cada instituição ("*/admin/escolas/b86c2a2c-ac2b-4cc8-84d9-4211f5be923b" (link atual)) separar cada sessão em abas, para ficar mais organizado; colocar a tabela de alunos e funcionários com melhor filtros e mais organizados, ela também ter paginação com 25 em 25 alunos, mas opção de escolher quantos mostrar por vez; na separação por abas, colocar Geral (onde mostra: membros, dados da instituição, Coordenação e secretaria), Contas (Alunos e funcionários), Ações (Dependentes), Notificações (Push por semana), Alterações (Alterações); — _falta: abas Geral, Contas, Ações, Notificações e Alterações, paginação de 25 com escolha do total; hoje só a edição da escola usa abas (school-edit-tabs, 6a89e2c)_

Proposta de abas da página da instituição (ainda não implementada):

```mermaid
flowchart TD
  I["Instituição /admin/escolas/[id]"] --> G["Geral<br/>membros, dados da instituição, coordenação e secretaria"]
  I --> C["Contas<br/>alunos e funcionários, filtros e paginação de 25 em 25"]
  I --> A["Ações<br/>dependentes"]
  I --> N["Notificações<br/>push por semana"]
  I --> H["Alterações<br/>histórico de alterações"]
```

### Balcão e atendentes
- [~] Na página de balcão das lojas, o site aceitar o pin ser escrito também com o teclado numérico não apenas clicando nos botões da tela; os botões da tela devem aceitar toque de tablet, celular, etc; — _feito: D162, commit 8e62a1d (teclado físico sem foco; toque nos botões já existia); falta o dono testar_
- [~] na página 'https://teste.izcool.com.br/parceiro/equipe' em 'Atendentes' mostrar já o botão de 'Editar' e 'Trocar PIN', e acrescentar o botão 'Mostrar PIN' (sei que isto vai de desencontro, mas agora que apenas o ADMIN da loja que pode acessar essa página de parceiro, ele pode ver os PIN gerados anteriormente, assim não precisa ficar gerando novos PINs toda hora quando não se lembrar; gera dados para auditoria e segurança); deixar o botão 'Suspender' para ser mostrado ao clicar nas 3 bolinhas '...'; — _parcial: 'Editar' e 'Trocar PIN' à vista e 'Suspender' no menu '...', D162, commit 8e62a1d; falta 'Mostrar PIN' (passo 7 do ROADMAP)_
- [ ] Criar uma nova página em BALCÃO do parceiro: Parcerias. Nesta página, o atendente consegue ver todos as parcerias e melhor descrição/mais detalhada de cada benefícios consedido pela empresa dele com as instituições que eles tem parcerias. É uma página de leitura mesmo, para novos funcionários e velhos também; quando tem mudanças/aterações/acréscimos/retirada de benefícios, fica com notificação e em destaque dentro da página para que ele saiba o que esta acontecendo. — _falta: não existe página Parcerias no balcão (passo 4 do ROADMAP)_

### Notificações e toasts
- [~] O SISTEMA COMO UM TODO NÃO TEM 'toast messages' de erros, conclusão, alertas; FAÇA UMA PESQUISA EM TODO SISTEMA PARA QUE TENHAMOS ISSO ORGANIZADO E DE FORMA ORGANIZADA. — _parcial: já existe o componente de toast (shared/ui/toaster.tsx, usado em vários formulários), mas a pesquisa e a organização do sistema todo é o passo 3 do ROADMAP; falta fazer_

### Moderação e fotos
- [ ] na página */moderacao para fotos, ter um botão de atualização sem precisar clicar em F5; faça uma lista de outros links que também precisem dessa atualização por botão. — _falta: botão de atualizar e a lista das outras telas (passo 6 do ROADMAP). Hoje a página só se atualiza sozinha quando você volta para a aba, no máximo a cada 30 segundos_
- [ ] Computadores Sansung ou Motorola que tenham acesso ao google fotos como principal, ai escolher a foto eles não aparecem fotos antigas. Nossos sistema tem como fazer com que o acesso as fotos sejam da galeria do celular e não outros sistemas? Assim o usuário acessa o que tem no celular dele. Também permitir que o usuário tire uma foto diretamente do Izcool.; Provavelmente teremos que pedir acesso as funções do celular, o usuário confirmação a permissão. — _falta: o envio de foto não pede galeria nem câmera do celular; passo 8 do ROADMAP_

---

## Mapa de links (pedido do dono)

Levantado em `src/app/(areas)/**/page.tsx`. Nenhuma rota foi renomeada ainda (passo 9 do ROADMAP). **Já decidido pelo dono em 15/12:** `/admin/escolas` e `/escola` mudam para 'instituição', `/escola/codigos` vira `/instituicao/ativacao` e `/parceiro/...` fica como está; são dois PRs, primeiro `/admin/escolas`, depois `/escola`. O resto da coluna 'Sugestão' é só proposta. Se mudar algum link, os antigos precisam redirecionar (favoritos, e-mails e avisos já enviados).

| Link atual | O que é | Sugestão |
|---|---|---|
| `/admin` | Painel do super admin | manter |
| `/admin/escolas (+ /nova, /[id], /[id]/editar, /[id]/membros/[memberId])` | Lista de instituições (escolas e empresas, D143) e a página de cada uma | **decidido:** /admin/instituicoes |
| `/admin/parceiros (+ /[id], /[id]/editar)` | Lojas parceiras | manter (confirmar) |
| `/admin/redes (+ /nova, /[id])` | Redes de instituições (D146) | manter |
| `/admin/contas (+ /[id])` | Busca de contas e modo suporte (D157) | manter |
| `/admin/encerramentos (+ /[id])` | Fila de pedidos de encerramento (D163) | manter |
| `/admin/avisos` | Central de avisos do super admin (D155) | manter |
| `/admin/estatisticas` | Estatísticas da plataforma (D141) | manter |
| `/admin/financeiro, /admin/planos (+ /novo, /[id])` | Financeiro, planos e valores | manter |
| `/admin/retencao` | Retenção de dados (LGPD): cadastros antigos a apagar e pedidos de titulares; não é financeiro | manter |
| `/admin/seguranca (+ /[id]), /admin/auditoria` | Eventos de segurança e auditoria | manter |
| `/admin/documentos (+ /[tipo], /[tipo]/[versao]), /admin/site, /admin/marca` | Termos e documentos, textos do site, marca | manter |
| `/admin/conta` | Minha conta do super admin | manter |
| `/escola (painel), /escola/alunos, /escola/funcionarios (+ /novo, /importar, /[id], /[id]/editar)` | Cadastro de alunos e funcionários da instituição (vira 'colaboradores' em empresa) | **decidido:** /instituicao, /instituicao/alunos, /instituicao/funcionarios |
| `/escola/dependentes (+ /[id]), /escola/solicitacoes, /escola/moderacao` | Fila de dependentes, solicitações e fotos | **decidido:** mesmo caminho em /instituicao |
| `/escola/ofertas, /escola/parceiros, /escola/codigos` | Ofertas a aprovar, lojas parceiras e códigos de ativação | **decidido:** mesmo caminho em /instituicao; /escola/codigos vira /instituicao/ativacao |
| `/escola/avisos, /escola/notificacoes, /escola/estatisticas, /escola/config, /escola/conta` | Avisos, caixa, estatísticas, configurações e conta da instituição | **decidido:** mesmo caminho em /instituicao |
| `/parceiro (painel), /parceiro/ofertas (+ /nova, /[id]), /parceiro/escolas` | Painel da loja, ofertas e instituições parceiras | **decidido:** manter |
| `/parceiro/equipe, /parceiro/enderecos, /parceiro/perfil, /parceiro/historico, /parceiro/estatisticas, /parceiro/notificacoes, /parceiro/conta` | Atendentes, endereços, perfil, histórico de usos, estatísticas, caixa e conta da loja | **decidido:** manter |
| `/parceiro/balcao (+ /registros)` | Balcão do atendente no painel | manter; a nova página Parcerias entraria como /parceiro/balcao/parcerias |
| `/balcao/<código>` | Link da loja para ativar o aparelho e abrir o turno (D159) | manter |
| `/rede, /rede/unidades/[id], /rede/notificacoes, /rede/conta` | Painel da rede e suas unidades | manter |
| `/carteirinha (+ /beneficios, /dependentes, /historico, /notificacoes, /foto, /dados, /conta)` | Área do membro | manter |



## D137 — Alertas verificados, primeiros passos, Termos do cadastro

- [ ] `/admin/seguranca` → um evento → "Marcar como verificado" com motivo (10 a 300) → sai dos contadores de `/admin`
>> Preciso que você gere um erro para eu poder testar isso.
> ↳ **Assistente:** já há eventos abertos de "PIN incorreto" em /admin/seguranca para testar o botão. Eles são avisos, e os contadores de `/admin` só contam eventos críticos. Para gerar um crítico, erre a sua senha de super admin 3 vezes seguidas em Contas → uma conta → "Enviar link de nova senha" (o limite é de 5 tentativas em 15 minutos).
- [X] Escola e loja com todos os passos feitos → o cartão "Primeiros passos" some
>> Primeiros passos sumiram, mas agora a página de Painel fica sem informações, basicamente uma tela morta; vamos trazer algumas informações resumos para esta tela, assim as principais informações que o Dono da Loja precisa fica de fácil visualização e acesso; e uma forma dele também ir visualizar os dados completos nas páginas correspondentes.
> ↳ **Assistente:** resumo na tela de Painel da loja e da escola feito, commits b5bbe10 e 2d8a578; falta o dono testar.
- [X] Link "Ler os Termos" do formulário de senha → `/termos?origem=cadastro` sem o link "Entrar"
- [X] Escola → Configurações → trocar a cor e salvar → a cor nova continua no formulário

## D138 — Validade obrigatória para aluno

- [X] Cadastrar aluno sem validade → recusa "Informe a validade da carteirinha"; o campo já vem com 31/12
>> Essa cadastro é com importação de planilha; O campo ao cadastrar individualmente já vem com 31/12
>> Se eu tentar cadastrar um aluno com CPF errado, todas as informações já digitadas no formulário somem; consertar!
>> Na mesma tela de cadastro, mostrar um botão de 'Cancelar', que também volta para a tela de 'Alunos'; é um complemento ao breadcrumbs que já temos nesta tela.
> ↳ **Assistente:** campos preservados em 34 formulários (D162, 8e62a1d; antes 3709648) e botão 'Cancelar' no formulário de aluno (member-form, 3709648); falta o dono testar.
- [X] Funcionário continua sem validade
>> Sim pois a validade dele é indefinida, e é pausada ou cancelada pela empresa/escola quando ele sai; Então é um trabalho manual realmente das empresas/escolas;
- [X] Planilha com aluno novo sem validade → recebe 31/12; aluno existente mantém a sua
>> Na tela de importação, criar accordion com as sessões, 'Ajustes automáticos', 'Linhas que não serão importadas', e outras sessões que surgiram, assim as informações fica mais organizadas e não ocupam muito espaço; crie também tableas com paginação se passarem de 25 itens;
>> Colocar a 'Linhas que não serão importadas' como principal da tela;
>> Quando estiver na etapa 2, de prévia, troque nome para "Revisão", e nesta tela, não mostrar o card de importação de documento, ele deve ficar apenas na etapa 1 'Arquivo'; acrescentar botão voltar.
>> Também ajustar a tela da etapa 3, 'Importação', para condizer com informações que fazem sentido para esta etapa do processo
> ↳ **Assistente:** importação com seções recolhíveis (Ajustes automáticos, Linhas que não serão importadas), etapas Arquivo, Revisão e Importação e botão Voltar, commit 3709648; falta o dono testar. 'Linhas que não serão importadas' vem primeiro e aberta, e as tabelas têm páginas de 25 linhas.

## D139 — Balcão por link da loja + código pessoal

- [X] Dono da loja → Atendentes → o link `/balcao/<código>` aparece e pode ser copiado
- [X] Abrir o link num aparelho novo (aba anônima) → pede o código pessoal → código certo abre o turno
- [X] No mesmo aparelho, outro dia: o turno abre só com o PIN de 4 números
>> Só de clicar em F5 para atualizar a pagina, já voltou apenas no PIN; mesmo sendo janela anônima.
>> Mensagem de erro de PIN tem textos errônios, pois fala de escola e coordenação, sendo que é para falar com o responsável da loja que tem acesso para informar PIN ou gerar novo PIN para o usuário; mensagem também deve ser ajustar para quando em telas de computador, ele esta mostrando, mesmo no computador, como se fosse em um celular;
> ↳ **Assistente:** mensagens do balcão reescritas apontando para o responsável da loja (D159, d5dce85 e be73cde); as telas têm layout próprio para computador, em duas colunas. Voltar só ao PIN depois do F5 é o esperado: o aparelho continua liberado até 30 dias sem uso, e numa janela anônima só até fechá-la; falta o dono testar.
- [X] "Outro atendente? Use o seu código" funciona no mesmo aparelho
>> A tela abre para informar o código de ativação novamente.
>> Testei PIN errado no computador que tava registrado com código de ativação; o usuário recebeu mensagem genérica de não poder acessar, CONSERTAR ISSO, ele precisa saber com clareza o que aconteceu;
> ↳ **Assistente:** recusas explicadas (aparelho não liberado, PIN errado com tentativas que restam, bloqueio com horário), D159; falta o dono testar.
>> Quando coloca novo código de ativação, todos os PIN funcionaram para acesso, isso esta certo! Os códigos de ativação devem ativar o computador, e os PIN são usados no dia a dia; com isso, acho que podemos ter apenas 01 Código de Ativação, que é do Admin da loja, e ele que ativa os computadores para poderem acessar, e o Atendente fica apenas com o seu PIN para decorar como código. 
> ↳ **Assistente:** um código de ativação por loja, atendente só com PIN: D159, commits d5dce85 e be73cde.
- [X] "Trocar link" → o link antigo deixa de abrir e o aparelho sai
- [X] Gerar o código de novo → o aparelho daquele atendente sai
- [X] Loja pausada → o link não abre o balcão
>> Link realmente fica inválido, não da para acessar. Só que a mensagem de aviso de erro que esta muito genérica e não informa que a loja esta Pausada. E não pode oferecer descontos ao clientes; Acrescentar também um texto de como pode informar ao cliente o problema que aconteceu. Deixar em tom leve, e de fácil entendimento para que não passe constrangimento no atendimento. Sugerir até mesmo ainda ofertar o desconto, mas que o cliente deve confirmar no aplicativo se a parceria ainda esta valendo, e que se não, no próximo atendimento não terá esse desconto (melhore meu texto acima). O atendimento precisa saber com clareza os 'próximos passos' dele
> ↳ **Assistente:** tela própria de loja pausada (D159), com uma frase pronta para o cliente conferir a parceria no app e os próximos passos. Ela diz que dar ou não o desconto no dia é decisão da loja e que ele não fica registrado; falta o dono testar.
>> Reativação da loja já aceita os códigos novamente!
```mermaid
flowchart TD
  L["Link da loja /balcao/código"] --> S{"Loja pausada ou link trocado?"}
  S -->|"Link trocado"| Y["Tela de link inválido<br/>e como pedir o link novo"]
  S -->|"Loja pausada"| X["Tela de loja pausada<br/>e o que dizer ao cliente"]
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

## D140 — Aluno em duas escolas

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
- [ ] `/admin/estatisticas` → bloco "Pausas das parcerias" conta a volta e mostra a lista das pausadas agora com "desde"
>> Revisar no códigos se todos os registros estão sendo capturados. Se os tipos de estatísticas que queremos estão sendo enviados para os ADMIN, e se os textos dos cards explicam com clareza realmente o que esta sendo mostrado.
> ↳ **Assistente:** revisão das estatísticas de pausa: commit 1c39b01; falta o dono conferir os textos dos cards.

```mermaid
flowchart LR
  P["Instituição pausa ou encerra a parceria<br/>com motivo"] --> H["Histórico de pausas<br/>estatísticas do admin: lista das pausadas agora, com 'desde'"]
  P --> L["Loja: aviso com motivo e faixa no painel<br/>(deixa de ver só o cartão de primeiros passos)"]
  P --> E["Escola: situação da parceria como pausada"]
  P --> A["Super admin: bloco 'Pausas das parcerias' em /admin/estatisticas"]
  Q["Super admin pausa a loja inteira"] --> H
  Q --> B["Balcão não abre o turno<br/>(tela de loja pausada, D159)"]
```

Pausar uma parceria não fecha o balcão: a loja continua atendendo as outras instituições. A loja também pode pausar uma parceria, mas só a instituição reativa.

## D143 — Escola ou Empresa
>> OKAY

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
> ↳ **Assistente:** ainda não tratado; fica pendente.
- [X] Coordenação → fila → aprovar o menor → ele aparece na troca de perfil do titular
>> Aprovação escola funciona;
>> Aparece na troca de perfil
- [ ] Aprovar o adulto → chega o convite de login no e-mail dele
- [X] Recusar exige motivo
>> Recusar e remoção pediram motivo.
>> A tela de aprovação de dependentes, não mostra em nenhum momento histórico da instituição; PRECISAMOS acrescentar isso! Assim a escola consegue ter um controle mais fácil de como estão acontecendo as coisas na instituição.
> ↳ **Assistente:** histórico da instituição na tela de dependentes: D160, commits 6600fd1 e 75b2981; falta o dono testar.
>> Usuário principal não receber notificação da remoção, e motivo, do dependente dele por parte da instituição.
> ↳ **Assistente:** aviso ao titular com motivo e quem removeu (o papel): D160; falta o dono testar.
- [X] O mesmo CPF não pode ser pedido duas vezes na mesma escola
>> Erro aparece quando solicitado com mesmo cpf, tudo certo; problema: o aviso é genérico e não explica o que o usuário deve fazer e qual foi exatamente o erro;
> ↳ **Assistente:** erro curto de CPF repetido junto ao campo (D160 e D162, 8e62a1d); falta o dono testar.
- [X] Remover dependente (titular ou escola) com motivo → a vaga fica travada
>> Funciona; mas o admin global e admin escola/empresa podem receber um parecer e pedido para que a vaga volte. Pense em critérios para isso; eles também decidem se esta opção fica liberada para os usuários enviarem o pedido; mas a opção individual para eles já existe, seria só liberar o usuário de visualizar o formulário de pedido para enviar ele.
> ↳ **Assistente:** pedido para liberar vaga, desligado por padrão, só a partir de 30 dias, a instituição decide: D160; falta o dono testar.
- [X] Suspender o titular → o dependente é suspenso junto; reativar → volta junto

## D145 — Caixa de notificações do membro

- [X] `/carteirinha/notificacoes` lista os avisos com o número de não lidos no menu
>> Problema: contas novas mostram notificações antigas envidas.
>> Melhorar sistema com regras de negócios já usadas pela maioria dos aplicativos, e o que é usado como standard!!
> ↳ **Assistente:** caixa de notificações passou a seguir o perfil ativo (5de7a89); no perfil de um dependente ou de um filho, só aparecem avisos posteriores ao vínculo. Na própria carteirinha aparecem todos os avisos da conta; falta o dono testar.
- [X] "Marcar como lida" e "Marcar todas como lidas" funcionam
>> Aparece botão abrir nas notificações, e esse botão não faz nada. Remover ele.
> ↳ **Assistente:** botão 'Abrir' removido, commit 5de7a89; falta o dono testar.
- [ ] Aprovar ou recusar a foto, a correção, o dependente e suspender ou reativar → chega o aviso automático
- [X] Carteirinha de menor → o responsável também recebe ("Carteirinha de <nome>")
- [X] Coordenação → mandar um aviso para todos, só alunos, só funcionários ou só dependentes → mostra a contagem antes
- [ ] O 4º aviso da escola na mesma semana é recusado

## D146 — Redes (super admin)

- [X] `/admin/redes` lista as redes com nome, situação, unidades e administradores
- [X] "Nova rede": nome, identificador e e-mail da primeira administradora → a rede aparece na lista
- [ ] O e-mail novo recebe o convite; com o e-mail de uma conta já ativa, só ganha o papel (sem convite)
- [ ] Identificador repetido → erro no campo
- [ ] `/admin/redes/[id]` → renomear com motivo (mínimo 10 caracteres) → o nome muda
- [ ] Adicionar administrador, reenviar convite e corrigir e-mail (só enquanto convidado)
- [ ] Remover administrador com motivo; **a última administradora não pode ser removida**
- [ ] A administradora convidada entra e vê o painel da rede

## D147 — Dono da loja cancela uso

- [ ] Registre um uso no balcão e entre como dono da loja → histórico → "Cancelar" aparece nesse uso
- [ ] O motivo é obrigatório (3 a 280 caracteres); depois de cancelar, o limite ou o estoque volta
- [ ] Um uso com mais de 24 h não mostra "Cancelar"

## D148 — Excluir a própria conta
Use uma conta criada só para isso, porque a exclusão não tem volta.

- [ ] Membro → Minha conta → "Excluir conta" explica o que sai
- [ ] "Enviar código" → chega um e-mail com 6 números
- [ ] Código errado → recusa; código certo → a conta sai e a sessão termina
- [ ] Depois disso, o login com esse e-mail não funciona
- [ ] Coordenação/loja (conta com papel) → a exclusão é recusada com explicação
- [ ] Carteirinha de menor de 18 → a exclusão é recusada

## D149 — 5 tipos novos de oferta
Entre como dono da loja e crie uma oferta de cada tipo; depois aprove como escola.

- [ ] **Evento**: exige início e fim, com no máximo 31 dias
- [ ] **Estoque limitado**: com N = 1, após 1 uso aparece "esgotado"; cancelar o uso devolve a unidade
- [ ] **Reconquista**: só aparece para quem já usou a loja e não volta há X dias
- [ ] **Horário morto**: exige menos de 7 dias ou uma faixa de horário; mostra a caixa "Avisar os membros"
- [ ] **Progressiva**: a cada N usos, o próximo mostra "desconto maior" para o atendente

## D150 — Push no celular

- [ ] Membro → Avisos → "Ativar avisos no celular" → o celular pede permissão
- [ ] Publicar uma oferta relâmpago → chega o push no celular do membro
- [ ] Escola → Configurações → o teto semanal de push (0 a 7) pode ser editado
- [ ] Depois de atingir o teto, não chega mais push naquela semana (a oferta continua no catálogo)
- [ ] Aniversário e reconquista dependem do cron diário: confira nos logs de Cron da Vercel que o `push` rodou sem erro

## D151 — Bloco Negócio e health score

- [X] `/admin/estatisticas` mostra o bloco Negócio ("Cobrança ainda não ligada" + "Previsto pelos planos")
- [X] O ranking das escolas em risco aparece com Saudável, Atenção e Risco
- [X] O detalhe de um cliente mostra a nota de 0 a 100

## D152 — NPS depois do uso

- [ ] Após um uso aprovado, o membro recebe "Você indicaria <loja>?" na caixa de avisos
- [ ] Responder com 1 toque funciona; não dá para responder de novo
- [ ] Um novo uso na mesma loja em menos de 30 dias não pergunta de novo
- [ ] A loja vê o NPS só a partir de 5 respostas

## D153 — Relatório mensal em PDF

- [ ] `/escola/estatisticas` → "Baixar relatório do mês" → o PDF abre sem nome nem CPF
- [ ] `/parceiro/estatisticas` → mesmo botão → o PDF abre
- [ ] É possível escolher os meses anteriores
- [ ] O aviso do dia 1 vem do cron `monthly-report`: confira em 01/01 (caixa + e-mail)

## D154 — Verificação em duas etapas opcional

- [ ] Coordenação → Minha conta → "Verificação em duas etapas" → "Ver como funciona e ativar" mostra o guia
- [X] Leitura do QR code no Google/Microsoft Authenticator → primeiro código → 10 códigos de recuperação
- [X] Sair e entrar de novo → pede o código
- [ ] `/verificacao/recuperar` com um código de recuperação → pede para cadastrar o app de novo
- [ ] O mesmo vale para a loja e para a rede; aluno e responsável **não** veem a opção
- [ ] Para desligar depois do teste: `reset-mfa.mjs` (peça ao assistente)

## D155 — Central de avisos do super admin

- [X] `/admin/avisos` → escolher o público (todos, escola, rede, loja, papel, uma conta) → mostra quantas contas e aparelhos antes de enviar
- [X] Aviso **Sistema** → chega push mesmo acima do teto
- [X] Aviso **Comunicado** → respeita o teto e a preferência da pessoa
- [ ] Coordenação, rede e dono de loja têm o sino e a página "Avisos" na própria área
- [ ] Escola → aviso com "Enviar também no celular" → só 1 por semana
- [ ] Pausar o push de um tipo → nada sai desse tipo; Sistema continua saindo
- [ ] Teto da plataforma e trava do teto de uma escola (a escola deixa de editar)
- [ ] Os números do envio aparecem (contas, entregues, falhas, clicados)

## D156 — Balcão offline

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
- [X] `/admin/auditoria` mostra o início com o motivo, as páginas vistas e o fim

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
  S-->>A: sessão termina; fim registrado em /admin/auditoria
```

---

## Antes de enviar à produção (assistente prepara, dono executa)

- [ ] Migrations de `20261128000100` (D139) até a última que estiver no `main` aplicadas na produção (PILOTO §7): `20261211000700` (D160) hoje, `20261215000100` (D163) depois do merge dos encerramentos
- [ ] Chaves novas na Vercel de produção: `VAPID_*` (D150) e `RESEND_API_KEY` (D148)
- [ ] Dados criados só para estes testes apagados no banco de teste (skill `test-data`)
