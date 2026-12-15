# Validação de D137 a D157 no site de testes

Lista do dono para liberar D137 a D157 para a produção (D158). Nenhuma delas está na produção ainda. Tudo no site de testes,
https://izcool-teste-alpha.vercel.app, com os logins do seed (`login.txt`). Abra cada tela no celular e
no computador. Marque `[x]` no que passou; anote ao lado o que falhou e mande para o assistente.

Quando tudo estiver marcado: troque a etiqueta para `validado` e siga o [OPERACAO.md](OPERACAO.md) §4
(migrations de produção primeiro, depois `git push producao main`).

---
## SOLICITAÇÕES GERAIS PARA VOCÊ CLAUDE ARRUMAR NO SISTEMA
- [] Nas telas que temos campos de busca, eles já devem ir atualizando enquanto é digitado os dados sem precisar clicar em enter; confirmar se todos estão funcionando assim já.;
- [] Acrescentar ordenação nas colunas da tabela da página Alunos
- [] Acrescentar filtros de Foto, Acesso, na tabela da página Alunos
- [] Acrescentar alguma forma de também conseguir pesquisar curso e turma na tabela da página Alunos
- [] Remover 'Sou responsável por um aluno' de contas de Admin(RH/Coordenação) de Empresas/Escolas, já que eles não podem ser responsáveis por nenhum usuário até mesmo pois eles não tem carteirinha
- [] Contas de Admin(RH/Coordenação) de Empresas/Escolas precisam ter um botão que envia um email no momento de solicitação de exclusão da conta para o administrador de todo o sistema, assim ele entra em contato com este usuário, os dados para entrar em contato devem ser enviados pelo usuário pedindo essa exclusão, assim como as informações principais do usuário para identificação, contrato primário de assinatura de contrato, etc (revisar muito bem sobre esta parte). Assim como também esta parte de exclusão deve ser tratato como 'zona perigosa', com cores vermelhas como principais, e confirmações de exclusão;
- [] No menu lateral, deixar a barra de scroll não visível. Criar recolher e expandir para o menu, para que as tabelas possam ocupar mais espaço da tela quando assim feito; ao recolher trocar o logo para apenas 'iz'; Melhorar a visualização do nome da empresa junto a logo no topo do menu, pois hoje o izcool é muito maior que o nome da loja, e precisamo ficar olhando na parte inferior do menu para saber quando esta logado e sobre o que; no bottom do menu, em que mostra 'minha conta' e 'sair', fica fixado, e o restante do menu, se precisar fazer scrool, "passa por baixo"; lembrando que recolher recolher também 'minha conta' e 'sair';
- [] Sessões de 'Sair' e 'Exclusão' de contas, devem ser danger zones, consequentemente cores vermelhas.

15/12/2026
- [] mudar os links, exemplo "*/admin/escolas" leva para página de instituições pelo login de Administrador do sistema; faça mapeamento de tudo isso, dos links e como funcionam, e traga uma tabela de como esta hoje, o que o link representa, e sua sugestão de mudança.
- [] em "*/admin/escolas" (link atual), não temos como filtrar a tabela pela colunas: Tipo, Prefixo, Rede, Membros;
- [] já dentro da página individual de cada instituição ("*/admin/escolas/b86c2a2c-ac2b-4cc8-84d9-4211f5be923b" (link atual)) separar cada sessão em abas, para ficar mais organizado; colocar a tabela de alunos e funcionários com melhor filtros e mais organizados, ela também ter paginação com 25 em 25 alunos, mas opção de escolher quantos mostrar por vez; na separação por abas, colocar Geral (onde mostra: membros, dados da instituição, Coordenação e secretaria), Contas (Alunos e funcionários), Ações (Dependentes), Notificações (Push por semana), Alterações (Alterações);
- [] Na página de balcão das lojas, o site aceitar o pin ser escrito também com o teclado numérico não apenas clicando nos botões da tela; os botões da tela devem aceitar toque de tablet, celular, etc;
- [] na página 'https://teste.izcool.com.br/parceiro/equipe' em 'Atendentes' mostrar já o botão de 'Editar' e 'Trocar PIN', e acrescentar o botão 'Mostrar PIN' (sei que isto vai de desencontro, mas agora que apenas o ADMIN da loja que pode acessar essa página de parceiro, ele pode ver os PIN gerados anteriormente, assim não precisa ficar gerando novos PINs toda hora quando não se lembrar; gera dados para auditoria e segurança); deixar o botão 'Suspender' para ser mostrado ao clicar nas 3 bolinhas '...';
- [] O SISTEMA COMO UM TODO NÃO TEM 'toast messages' de erros, conclusão, alertas; FAÇA UMA PESQUISA EM TODO SISTEMA PARA QUE TENHAMOS ISSO ORGANIZADO E DE FORMA ORGANIZADA.
- [] Criar uma nova página em BALCÃO do parceiro: Parcerias. Nesta página, o atendente consegue ver todos as parcerias e melhor descrição/mais detalhada de cada benefícios consedido pela empresa dele com as instituições que eles tem parcerias. É uma página de leitura mesmo, para novos funcionários e velhos também; quando tem mudanças/aterações/acréscimos/retirada de benefícios, fica com notificação e em destaque dentro da página para que ele saiba o que esta acontecendo.
- [] na página */moderacao para fotos, ter um botão de atualização sem precisar clicar em F5; faça uma lista de outros links que também precisem dessa atualização por botão.
- [] Computadores Sansung ou Motorola que tenham acesso ao google fotos como principal, ai escolher a foto eles não aparecem fotos antigas. Nossos sistema tem como fazer com que o acesso as fotos sejam da galeria do celular e não outros sistemas? Assim o usuário acessa o que tem no celular dele. Também permitir que o usuário tire uma foto diretamente do Izcool.; Provavelmente teremos que pedir acesso as funções do celular, o usuário confirmação a permissão.


## D137 — Alertas verificados, primeiros passos, Termos do cadastro

- [ ] `/admin/seguranca` → um evento → "Marcar como verificado" com motivo (10 a 300) → sai dos contadores de `/admin`
>> Preciso que você gere um erro para eu poder testar isso.
- [X] Escola e loja com todos os passos feitos → o cartão "Primeiros passos" some
>> Primeiros passos sumiram, mas agora a página de Painel fica sem informações, basicamente uma tela morta; vamos trazer algumas informações resumos para esta tela, assim as principais informações que o Dono da Loja precisa fica de fácil visualização e acesso; e uma forma dele também ir visualizar os dados completos nas páginas correspondentes.
- [X] Link "Ler os Termos" do formulário de senha → `/termos?origem=cadastro` sem o link "Entrar"
- [X] Escola → Configurações → trocar a cor e salvar → a cor nova continua no formulário

## D138 — Validade obrigatória para aluno

- [X] Cadastrar aluno sem validade → recusa "Informe a validade da carteirinha"; o campo já vem com 31/12
>> Essa cadastro é com importação de planilha; O campo ao cadastrar individualmente já vem com 31/12
>> Se eu tentar cadastrar um aluno com CPF errado, todas as informações já digitadas no formulário somem; consertar!
>> Na mesma tela de cadastro, mostrar um botão de 'Cancelar', que também volta para a tela de 'Alunos'; é um complemento ao breadcrumbs que já temos nesta tela.
- [X] Funcionário continua sem validade
>> Sim pois a validade dele é indefinida, e é pausada ou cancelada pela empresa/escola quando ele sai; Então é um trabalho manual realmente das empresas/escolas;
- [X] Planilha com aluno novo sem validade → recebe 31/12; aluno existente mantém a sua
>> Na tela de importação, criar accordion com as sessões, 'Ajustes automáticos', 'Linhas que não serão importadas', e outras sessões que surgiram, assim as informações fica mais organizadas e não ocupam muito espaço; crie também tableas com paginação se passarem de 25 itens;
>> Colocar a 'Linhas que não serão importadas' como principal da tela;
>> Quando estiver na etapa 2, de prévia, troque nome para "Revisão", e nesta tela, não mostrar o card de importação de documento, ele deve ficar apenas na etapa 1 'Arquivo'; acrescentar botão voltar.
>> Também ajustar a tela da etapa 3, 'Importação', para condizer com informações que fazem sentido para esta etapa do processo

## D139 — Balcão por link da loja + código pessoal

- [X] Dono da loja → Atendentes → o link `/balcao/<código>` aparece e pode ser copiado
- [X] Abrir o link num aparelho novo (aba anônima) → pede o código pessoal → código certo abre o turno
- [X] No mesmo aparelho, outro dia: o turno abre só com o PIN de 4 números
>> Só de clicar em F5 para atualizar a pagina, já voltou apenas no PIN; mesmo sendo janela anônima.
>> Mensagem de erro de PIN tem textos errônios, pois fala de escola e coordenação, sendo que é para falar com o responsável da loja que tem acesso para informar PIN ou gerar novo PIN para o usuário; mensagem também deve ser ajustar para quando em telas de computador, ele esta mostrando, mesmo no computador, como se fosse em um celular;
- [X] "Outro atendente? Use o seu código" funciona no mesmo aparelho
>> A tela abre para informar o código de ativação novamente.
>> Testei PIN errado no computador que tava registrado com código de ativação; o usuário recebeu mensagem genérica de não poder acessar, CONSERTAR ISSO, ele precisa saber com clareza o que aconteceu;
>> Quando coloca novo código de ativação, todos os PIN funcionaram para acesso, isso esta certo! Os códigos de ativação devem ativar o computador, e os PIN são usados no dia a dia; com isso, acho que podemos ter apenas 01 Código de Ativação, que é do Admin da loja, e ele que ativa os computadores para poderem acessar, e o Atendente fica apenas com o seu PIN para decorar como código. 
- [X] "Trocar link" → o link antigo deixa de abrir e o aparelho sai
- [X] Gerar o código de novo → o aparelho daquele atendente sai
- [X] Loja pausada → o link não abre o balcão
>> Link realmente fica inválido, não da para acessar. Só que a mensagem de aviso de erro que esta muito genérica e não informa que a loja esta Pausada. E não pode oferecer descontos ao clientes; Acrescentar também um texto de como pode informar ao cliente o problema que aconteceu. Deixar em tom leve, e de fácil entendimento para que não passe constrangimento no atendimento. Sugerir até mesmo ainda ofertar o desconto, mas que o cliente deve confirmar no aplicativo se a parceria ainda esta valendo, e que se não, no próximo atendimento não terá esse desconto (melhore meu texto acima). O atendimento precisa saber com clareza os 'próximos passos' dele
>> Reativação da loja já aceita os códigos novamente!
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
- [ ] `/admin/estatisticas` → bloco "Pausas das parcerias" conta a volta e mostra a lista das pausadas agora com "desde"
>> Revisar no códigos se todos os registros estão sendo capturados. Se os tipos de estatísticas que queremos estão sendo enviados para os ADMIN, e se os textos dos cards explicam com clareza realmente o que esta sendo mostrado.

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
- [X] Coordenação → fila → aprovar o menor → ele aparece na troca de perfil do titular
>> Aprovação escola funciona;
>> Aparece na troca de perfil
- [ ] Aprovar o adulto → chega o convite de login no e-mail dele
- [X] Recusar exige motivo
>> Recusar e remoção pediram motivo.
>> A tela de aprovação de dependentes, não mostra em nenhum momento histórico da instituição; PRECISAMOS acrescentar isso! Assim a escola consegue ter um controle mais fácil de como estão acontecendo as coisas na instituição.
>> Usuário principal não receber notificação da remoção, e motivo, do dependente dele por parte da instituição.
- [X] O mesmo CPF não pode ser pedido duas vezes na mesma escola
>> Erro aparece quando solicitado com mesmo cpf, tudo certo; problema: o aviso é genérico e não explica o que o usuário deve fazer e qual foi exatamente o erro;
- [X] Remover dependente (titular ou escola) com motivo → a vaga fica travada
>> Funciona; mas o admin global e admin escola/empresa podem receber um parecer e pedido para que a vaga volte. Pense em critérios para isso; eles também decidem se esta opção fica liberada para os usuários enviarem o pedido; mas a opção individual para eles já existe, seria só liberar o usuário de visualizar o formulário de pedido para enviar ele.
- [X] Suspender o titular → o dependente é suspenso junto; reativar → volta junto

## D145 — Caixa de notificações do membro

- [X] `/carteirinha/notificacoes` lista os avisos com o número de não lidos no menu
>> Problema: contas novas mostram notificações antigas envidas.
>> Melhorar sistema com regras de negócios já usadas pela maioria dos aplicativos, e o que é usado como standard!!
- [X] "Marcar como lida" e "Marcar todas como lidas" funcionam
>> Aparece botão abrir nas notificações, e esse botão não faz nada. Remover ele.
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

## D157 — Modo suporte (ver como a pessoa)

- [X] `/admin/contas/[id]` → "Ver como esta pessoa" → perfil + motivo (10+) + senha
- [X] Aparece a faixa vermelha com o nome, até que horas e o botão "Encerrar"
- [X] Navegar pela área da pessoa funciona; **qualquer ação de salvar é recusada**
- [X] Depois de 30 min a sessão termina sozinha; "Encerrar" termina na hora
- [X] Outro super admin, conta suspensa ou convidada → a opção não existe
- [X] `/admin/auditoria` mostra o início com o motivo, as páginas vistas e o fim

---

## Antes de enviar à produção (assistente prepara, dono executa)

- [ ] Migrations de `20261128000100` (D139) a `20261207000100` (D157) aplicadas na produção (PILOTO §7)
- [ ] Chaves novas na Vercel de produção: `VAPID_*` (D150) e `RESEND_API_KEY` (D148)
- [ ] Dados criados só para estes testes apagados no banco de teste (skill `test-data`)
