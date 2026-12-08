# Validação de D137 a D157 no site de testes

Lista do dono para liberar D137 a D157 para a produção (D158). Nenhuma delas está na produção ainda. Tudo no site de testes,
https://izcool-teste-alpha.vercel.app, com os logins do seed (`login.txt`). Abra cada tela no celular e
no computador. Marque `[x]` no que passou; anote ao lado o que falhou e mande para o assistente.

Quando tudo estiver marcado: troque a etiqueta para `validado` e siga o [OPERACAO.md](OPERACAO.md) §4
(migrations de produção primeiro, depois `git push producao main`).

---

## D137 — Alertas verificados, primeiros passos, Termos do cadastro

- [ ] `/admin/seguranca` → um evento → "Marcar como verificado" com motivo (10 a 300) → sai dos contadores de `/admin`
- [ ] Escola e loja com todos os passos feitos → o cartão "Primeiros passos" some
- [ ] Link "Ler os Termos" do formulário de senha → `/termos?origem=cadastro` sem o link "Entrar"
- [ ] Escola → Configurações → trocar a cor e salvar → a cor nova continua no formulário

## D138 — Validade obrigatória para aluno

- [ ] Cadastrar aluno sem validade → recusa "Informe a validade da carteirinha"; o campo já vem com 31/12
- [ ] Funcionário continua sem validade
- [ ] Planilha com aluno novo sem validade → recebe 31/12; aluno existente mantém a sua

## D139 — Balcão por link da loja + código pessoal

- [ ] Dono da loja → Atendentes → o link `/balcao/<código>` aparece e pode ser copiado
- [ ] "Gerar código" de um atendente → mostra `XXXX-XXXX` uma vez só
- [ ] Abrir o link num aparelho novo (aba anônima) → pede o código pessoal → código certo abre o turno
- [ ] No mesmo aparelho, outro dia: o turno abre só com o PIN de 4 números
- [ ] "Outro atendente? Use o seu código" funciona no mesmo aparelho
- [ ] "Trocar link" → o link antigo deixa de abrir e o aparelho sai
- [ ] Gerar o código de novo → o aparelho daquele atendente sai
- [ ] Loja pausada → o link não abre o balcão
- [ ] Pelo link não se chega a nenhuma tela do painel do dono

## D140 — Aluno em duas escolas

Use um CPF com carteirinha em duas escolas.

- [ ] App → Benefícios mostra as ofertas das duas escolas, cada uma com o nome da escola
- [ ] Balcão → busca por CPF → aparece a lista para escolher a carteirinha
- [ ] Escolher uma → veredito normal; "Trocar carteirinha" volta para a lista
- [ ] Busca pelo código da carteirinha vai direto, sem a lista
- [ ] O histórico da loja mostra a escola certa

## D141 — Estatísticas do super admin

- [ ] `/admin/estatisticas` abre com 30 dias; 7 dias, 90 dias e "este mês" trocam os números
- [ ] Os blocos Clientes, Uso e economia (com variação), Ranking e Parcerias aparecem
- [ ] Página de uma escola, de uma loja e de uma rede → "Ver estatísticas" → a tela filtrada só por ela
- [ ] Nenhum nome, CPF ou código de aluno aparece

## D142 — Histórico de pausas das parcerias

- [ ] Escola → pausar uma parceria e depois reativar
- [ ] `/admin/estatisticas` → bloco "Pausas das parcerias" conta a volta e mostra a lista das pausadas agora com "desde"

## D143 — Escola ou Empresa

- [ ] Super admin → editar um cliente → tipo "Empresa" (pede motivo)
- [ ] Entrar como coordenação dessa empresa → as telas dizem "colaborador", "RH", "gestor de RH", e o menu mostra "Colaboradores"
- [ ] Voltar para "Escola" → as palavras voltam
- [ ] Admin e loja falam "instituição"

## D144 — Dependentes

- [ ] Super admin → liberar dependentes numa escola (edição de suporte, com motivo)
- [ ] Titular → `/carteirinha/dependentes` → pedir um dependente menor (nome, CPF, nascimento, parentesco)
- [ ] Pedir um dependente de 18 anos ou mais → o formulário pede o e-mail
- [ ] Vagas pagas mostram "EM BREVE"
- [ ] Coordenação → fila → aprovar o menor → ele aparece na troca de perfil do titular
- [ ] Aprovar o adulto → chega o convite de login no e-mail dele
- [ ] Recusar exige motivo
- [ ] O mesmo CPF não pode ser pedido duas vezes na mesma escola
- [ ] Remover dependente (titular ou escola) com motivo → a vaga fica travada
- [ ] Suspender o titular → o dependente é suspenso junto; reativar → volta junto

## D145 — Caixa de notificações do membro

- [ ] `/carteirinha/notificacoes` lista os avisos com o número de não lidos no menu
- [ ] "Marcar como lida" e "Marcar todas como lidas" funcionam
- [ ] Aprovar ou recusar a foto, a correção, o dependente e suspender ou reativar → chega o aviso automático
- [ ] Carteirinha de menor → o responsável também recebe ("Carteirinha de <nome>")
- [ ] Coordenação → mandar um aviso para todos, só alunos, só funcionários ou só dependentes → mostra a contagem antes
- [ ] O 4º aviso da escola na mesma semana é recusado

## D146 — Redes (super admin)

- [ ] `/admin/redes` lista as redes com nome, situação, unidades e administradores
- [ ] "Nova rede": nome, identificador e e-mail da primeira administradora → a rede aparece na lista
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

- [ ] `/admin/estatisticas` mostra o bloco Negócio ("Cobrança ainda não ligada" + "Previsto pelos planos")
- [ ] O ranking das escolas em risco aparece com Saudável, Atenção e Risco
- [ ] O detalhe de um cliente mostra a nota de 0 a 100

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
- [ ] Leitura do QR code no Google/Microsoft Authenticator → primeiro código → 10 códigos de recuperação
- [ ] Sair e entrar de novo → pede o código
- [ ] `/verificacao/recuperar` com um código de recuperação → pede para cadastrar o app de novo
- [ ] O mesmo vale para a loja e para a rede; aluno e responsável **não** veem a opção
- [ ] Para desligar depois do teste: `reset-mfa.mjs` (peça ao assistente)

## D155 — Central de avisos do super admin

- [ ] `/admin/avisos` → escolher o público (todos, escola, rede, loja, papel, uma conta) → mostra quantas contas e aparelhos antes de enviar
- [ ] Aviso **Sistema** → chega push mesmo acima do teto
- [ ] Aviso **Comunicado** → respeita o teto e a preferência da pessoa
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

- [ ] `/admin/contas/[id]` → "Ver como esta pessoa" → perfil + motivo (10+) + senha
- [ ] Aparece a faixa vermelha com o nome, até que horas e o botão "Encerrar"
- [ ] Navegar pela área da pessoa funciona; **qualquer ação de salvar é recusada**
- [ ] Depois de 30 min a sessão termina sozinha; "Encerrar" termina na hora
- [ ] Outro super admin, conta suspensa ou convidada → a opção não existe
- [ ] `/admin/auditoria` mostra o início com o motivo, as páginas vistas e o fim

---

## Antes de enviar à produção (assistente prepara, dono executa)

- [ ] Migrations de `20261128000100` (D139) a `20261207000100` (D157) aplicadas na produção (PILOTO §7)
- [ ] Chaves novas na Vercel de produção: `VAPID_*` (D150) e `RESEND_API_KEY` (D148)
- [ ] Dados criados só para estes testes apagados no banco de teste (skill `test-data`)
