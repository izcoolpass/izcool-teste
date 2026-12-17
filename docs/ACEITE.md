# Roteiro de aceite — piloto (v3)

Teste à mão, ponta a ponta, de tudo o que o piloto usa. Os testes automatizados provam a regra no banco;
este roteiro prova que a pessoa consegue usar. Cada item diz o que fazer e o que tem de aparecer.

**Ordem (desde 2026-11-21): primeiro o TESTE, depois a PRODUÇÃO.**

1. Rode o roteiro inteiro em `https://izcool-teste-alpha.vercel.app` (Supabase `izcool-teste`).
2. Corrija o que falhar (sempre no teste), e repita o item.
3. Só com tudo ✅ no teste, libere para produção (migrations com `--production`, painel do Supabase
   de produção, `git push producao main`) e repita na produção os itens marcados com **[P]**: são os
   que dependem de configuração do ambiente (e-mail, domínio, instalação).

Diferenças para o PRD, já decididas:
- nenhum link de acesso aparece para quem opera, tudo vai por e-mail (D71);
- o bloqueio por consultas sem resultado é na 6ª em 15 minutos (D66);
- a ativação por código só vincula depois de o aluno confirmar o e-mail (D80);
- no Gmail, com ou sem ponto é a mesma conta (D114);
- cada pessoa troca o próprio e-mail uma vez a cada 30 dias (D115).

Atualizado em 2026-11-21.

---

## 0. Antes de começar

**Aparelhos e contas:**
- um Android com Chrome, um iPhone com Safari e um computador;
- caixas de e-mail que você abre de verdade. Use Gmail com o truque do `+`, que entrega tudo na mesma
  caixa e cria contas diferentes no sistema. Exemplos: `voce+coord@gmail.com`, `voce+aluno1@gmail.com`,
  `voce+loja@gmail.com`;
- uma segunda caixa de outro domínio (por exemplo Outlook), para o item 20.

Anote no fim de cada item: ✅ passou · ❌ falhou (com print e horário).

**Ambiente de teste pronto, sem isso os e-mails não funcionam:**

| Onde | O que conferir |
| --- | --- |
| Vercel `izcool-teste` | Último deploy do `main` **Ready**; `NEXT_PUBLIC_SITE_URL` = `https://izcool-teste-alpha.vercel.app` |
| Supabase `izcool-teste` → Authentication → URL Configuration | Site URL = `https://izcool-teste-alpha.vercel.app`; Redirect URLs = `https://izcool-teste-alpha.vercel.app/**` |
| Supabase `izcool-teste` → Authentication → Emails → SMTP | Resend: `smtp.resend.com`, porta `465`, usuário `resend`, senha = **API key** do Resend |
| Supabase `izcool-teste` → Email Templates | Os 6 templates e os 2 avisos colados (tabela em [PILOTO.md](PILOTO.md) §5, passo 2) |
| Supabase `izcool-teste` → Providers → Email | **Secure email change desligado** (D115) |
| Banco de teste | Zerado em 2026-11-21, com 37 migrations e só o super admin |

Ao final de **toda** a rodada no teste, apague os dados criados só para testar (pedido ao assistente,
skill `test-data`). O que não pode ser apagado (histórico de uso) fica registrado no fim deste arquivo.

---

## Parte A — Super admin e escola

### 1. Super admin entra e cria escola [P]
1. Em `/login`, entre como super admin.
2. **Escolas → Nova escola**, com o e-mail real da coordenação (no teste: `voce+coord@gmail.com`).

**Esperado:** a escola aparece em `/admin/instituicoes` como "Independente". Na página da escola, a
coordenação aparece com "Convite na fila de envio" e, em até 1 minuto, "Convite enviado".
**Com rede:** ainda não há tela para criar rede (PILOTO.md §9). Se o piloto não usa rede, anote
"não se aplica".
**Automatizado:** `tests/integration/tenancy/tenancy.test.ts`, `tests/integration/core/rls-isolation.test.ts`.

### 2. Reenviar convite manda UM e-mail (correção de 2026-11-21)
1. Na página da escola, clique em **Reenviar convite** 3 vezes seguidas.

**Esperado:** chega **um** e-mail válido para cada clique, nunca o acúmulo dos anteriores. Só o
último link funciona: os anteriores caem em "link expirado".

### 3. Corrigir o e-mail da coordenação antes da ativação (D113)
1. Crie uma segunda escola com um e-mail **errado de propósito** (por exemplo `voce+errado@gmail.com`).
2. Na página dela: **Corrigir e-mail** → digite `voce+coord2@gmail.com` → **Salvar e reenviar convite**.
3. Tente corrigir para um e-mail que já tem conta (o da coordenação do item 1).

**Esperado:**
- a lista mostra o e-mail novo e o convite chega nele; o link enviado para o endereço errado deixa de
  valer;
- no passo 3 aparece "Este e-mail já pertence a outra conta";
- depois que a coordenação ativa a conta, o botão **Corrigir e-mail** some.

### 4. Coordenação recebe o convite, vê os termos e cai no painel certo [P]
1. Abra o e-mail do convite, clique no link, depois em **Continuar**.
2. Toque em **Ler os Termos de Uso e a Política de Privacidade**.
3. Volte, crie a senha (10 caracteres ou mais), marque **Li e aceito…** e **Ativar minha conta**.

**Esperado:**
- os termos abrem em nova aba (correção de 2026-11-21);
- cai em `/instituicao`;
- em nenhum momento o link apareceu na tela do super admin.

**Automatizado:** `tests/integration/identity/identity.test.ts`.

### 5. Login com e sem ponto no Gmail (D114) [P]
1. Saia (menu → **Sair**).
2. Entre com o e-mail exatamente como foi cadastrado.
3. Saia e entre de novo **sem os pontos** (ou com pontos, se foi cadastrado sem) e com letras maiúsculas.
4. Saia e entre com o **CPF**, se a pessoa tiver carteirinha.

**Esperado:** as três formas entram na mesma conta. Senha errada mostra "E-mail, CPF ou senha
incorretos" sem dizer qual dos dois está errado.

### 6. Super admin suspende e reativa escola
1. Na página da escola: altere a situação para **Suspensa**, com motivo.
2. Tente entrar como a coordenação dessa escola. Depois reative.

**Esperado:** com a escola suspensa, a coordenação não opera (mensagem clara); reativada, volta ao
normal.

---

## Parte B — Coordenação, secretaria e alunos

### 7. Configurações da escola
1. Coordenação: **Configurações** (`/instituicao/configuracoes`): logo, WhatsApp da secretaria e modo de moderação
   das ofertas (manual ou automático).

**Esperado:** o logo aparece na carteirinha e no painel; a mudança fica salva ao recarregar.

### 8. Secretaria (funcionário) recebe acesso
1. Coordenação: **Funcionários → Novo funcionário**, com `voce+secretaria@gmail.com`.
2. Abra o convite, crie a senha e entre.

**Esperado:** a secretaria vê alunos, códigos e fotos, mas **não** vê configurações nem decide ofertas.

### 9. Escola cadastra aluno → aluno ativa → envia foto [P]
1. Coordenação: **Alunos → Novo aluno** (CPF e nascimento reais de teste).
2. **Códigos de ativação**: gere e imprima a folha.
3. No celular do aluno: `/ativar` com código, CPF e nascimento; informe `voce+aluno1@gmail.com`; abra o
   link que chegar; crie a senha e aceite os termos (o link dos termos também abre aqui).
4. Aluno: **Minha foto** → envie, confira a prévia, **Enviar para aprovação**.
5. Ao abrir a carteirinha pela primeira vez, instale o app (Android: **Instalar**; iPhone:
   **Compartilhar → Adicionar à Tela de Início**).

**Esperado:** a carteirinha mostra que a foto aguarda aprovação. Um e-mail digitado errado no passo 3
não captura a carteirinha, porque ela só é ligada quando o dono da caixa abre o link.
**Automatizado:** `tests/integration/identity/identity.test.ts`, `tests/integration/people/member-photos.test.ts`.

### 10. Foto pendente vê o catálogo, mas não valida
1. Com a foto ainda não aprovada, o aluno abre **Benefícios**.
2. No balcão da loja (Parte C), o atendente digita o CPF dele.

**Esperado:** o catálogo aparece; o balcão fica vermelho, com o motivo de foto pendente.
**Automatizado:** `tests/unit/counter/domain.test.ts` e os testes de integração do balcão.

### 11. Recusar com motivo → aluno reenvia → aprovar libera
1. Coordenação: **Moderação** (`/instituicao/fotos`), recuse a foto com um motivo.
2. Aluno: **Minha foto** mostra o motivo; envie outra.
3. Coordenação: aprove.

**Esperado:** o motivo aparece para o aluno; a foto nova entra na fila; aprovada, o balcão aceita.
**Automatizado:** `tests/integration/people/member-photos.test.ts`.

### 12. Aluno pede correção de dados
1. Aluno: **Meus dados** (`/carteirinha/dados`) → peça a correção do nome.
2. Coordenação: **Solicitações** (`/instituicao/solicitacoes`) → aprove (ou recuse com motivo).

**Esperado:** o aluno vê o resultado; aprovado, o nome muda na carteirinha.

### 13. Importação de 50 alunos; reimportar não duplica
1. Coordenação: **Alunos → Importar**, baixe o modelo, preencha 50 alunos e salve como CSV.
2. Importe: confira o resumo e confirme. Importe **o mesmo arquivo** de novo.

**Esperado:** a primeira mostra 50 novos; a segunda, 0 novos e 50 sem mudança.
**Automatizado:** `tests/integration/people/member-import.test.ts`.

### 14. Escola A não enxerga nada da escola B
Com as duas escolas dos itens 1 e 3: a coordenação da A não encontra, na busca, o CPF de um aluno da B,
nem as lojas, ofertas ou fotos da B.
**Automatizado:** `tests/integration/core/rls-isolation.test.ts`, `tests/integration/core/db-defense.test.ts`.

---

## Parte C — Loja parceira e balcão

### 15. Loja completa o perfil, cria oferta e cadastra atendente [P]
1. Coordenação: **Lojas parceiras → Convidar** (nome, `voce+loja@gmail.com`, categoria).
2. Responsável pela loja: abre o e-mail, cria a senha, preenche **Perfil da loja** (telefone ou
   WhatsApp) e **Endereços** (rua, número, bairro, cidade, UF e horários; o horário da segunda pode ser
   repetido nos outros dias).
3. **Ofertas → Nova:** 20%, de segunda a sexta, 11h–15h, 1 uso por dia.
4. Se a escola modera ofertas no modo manual: coordenação aprova em **Ofertas** (`/instituicao/ofertas`).
5. **Atendentes:** cadastre um atendente com PIN de 4 números.

**Esperado:**
- o **Painel** da loja mostra os cinco primeiros passos e marca cada um assim que é feito;
- a oferta aparece em **Benefícios** do aluno, com dias, horário e limite;
- PIN fraco (`1234`, `0000`) é recusado.

**Automatizado:** `tests/integration/offers/partner-network.test.ts`, `tests/integration/offers/offers.test.ts`.

### 16. PIN → CPF → tela verde com foto grande em menos de 2 s → confirma com valor [P]
1. Loja: **Balcão** (`/parceiro/balcao`). O atendente digita o PIN.
2. Digita o CPF do aluno **dentro do horário da oferta** e cronometra do toque até a tela verde.
3. Confere o rosto com a foto, digita o valor da compra e confirma.

**Esperado:** tela verde com "Pode conceder o desconto" e a **foto do aluno visível e grande**, em
menos de 2 segundos num 4G comum; sem CPF na tela; a confirmação mostra a economia.

### 17. O mesmo funciona com o código da carteirinha
Repita o item 16 com outro aluno, usando o código (ex.: `KNN-7F4K2`), com e sem hífen.
**Esperado:** o mesmo resultado.

### 18. Histórico da loja e do aluno, com a economia
**Esperado:** o uso do item 16 aparece em `/parceiro/historico` (sem CPF inteiro; o CSV baixa) e em
`/carteirinha/historico` do aluno, com o mesmo valor, somado ao "Você já economizou".

### 19. Limites e bloqueios no balcão
1. Consulte de novo o aluno do item 16 no mesmo dia.
2. Consulte um aluno fora do horário (depois das 15h ou num sábado).
3. A coordenação suspende um aluno; consulte esse aluno.
4. Atendente B valida um aluno. Troque o turno para o atendente A e abra **Registros**
   (`/parceiro/balcao/registros`). Depois B volta e cancela o próprio registro, com motivo.
5. Digite CPFs válidos que não são de ninguém, um atrás do outro.

**Esperado:**
1. vermelho, limite atingido, dizendo quando libera;
2. fora do horário;
3. matrícula suspensa (com a opção de cortesia única, se couber);
4. A não vê o registro de B; B cancela, e o limite do dia volta;
5. na **6ª** consulta sem resultado em 15 minutos o balcão recusa novas consultas. O evento fica
   gravado; a tela de eventos de segurança do super admin vem depois do piloto (ROADMAP.md).

---

## Parte D — Conta de cada pessoa

### 20. Trocar o próprio e-mail (D115) [P]
Faça com uma conta de aluno e com a da loja.
1. **Minha conta → Trocar e-mail**: digite o e-mail novo (use a caixa de outro domínio) e a senha
   atual **errada**.
2. Repita com a senha certa.
3. Abra o link que chegou no e-mail **novo** e toque em **Continuar**.
4. Confira a caixa **antiga**.
5. Saia e entre com o e-mail novo. Tente entrar com o antigo.
6. Volte em **Minha conta** e tente trocar de novo.

**Esperado:**
1. "Senha atual incorreta";
2. "Enviamos um link para …";
3. volta para Minha conta com o aviso de e-mail alterado;
4. chegou o aviso "Seu e-mail do izcool pass foi alterado";
5. o novo entra e o antigo não;
6. o botão aparece bloqueado, com "Próxima troca liberada em dd/mm/aaaa" (30 dias).

### 21. Nome, telefone e senha em Minha conta [P]
1. **Minha conta:** altere o nome e o telefone e salve.
2. **Trocar senha:** com a senha atual errada; depois com a certa.
3. Saia e entre com a senha nova.

**Esperado:** os dados ficam salvos ao recarregar; a senha errada é recusada; a nova funciona, a
sessão nos outros aparelhos cai, e chega o aviso "Sua senha do izcool pass foi alterada".

### 22. Esqueci minha senha [P]
1. Em `/login`, **Esqueci minha senha** → informe o e-mail → abra o link → crie uma senha nova.
2. Peça de novo 4 vezes seguidas.

**Esperado:** o link chega, vale por 15 minutos e uma única vez; entra com a senha nova. Pedidos
demais mostram o aviso de aguardar.

### 23. Pessoa com dois perfis
Use uma conta que seja, por exemplo, aluno numa escola e secretaria em outra.
**Esperado:** depois do login aparece **Escolher perfil**; cada perfil abre a área certa e o menu permite
trocar.

---

## Parte E — Aparelho, instalação e monitoramento

### 24. Instala na tela de início; funciona sem internet; Lighthouse ≥ 90 [P]
1. **Android (Chrome):** menu ⋮ → **Instalar app**. **iPhone (Safari):** Compartilhar → **Adicionar à
   Tela de Início**.
2. Abra pelo ícone. Desligue a internet: aparece "Você está sem internet" com a carteirinha salva (sem
   foto e sem CPF).
3. **Lighthouse** (Chrome → DevTools → Lighthouse, *Mobile*) em `/login` e em `/carteirinha`.

**Esperado:** ícone com a marca; Lighthouse ≥ 90 em Performance, Acessibilidade e Boas práticas.

### 25. Monitoramento recebe sinais [P]
1. Navegue por algumas telas no computador.
2. PostHog → **Activity**: aparecem os `$pageview` do endereço testado.
3. Sentry (se o DSN estiver configurado na Vercel): **Issues** recebe um erro de teste, se houver.
4. `https://<endereço>/api/health` responde com `"success":true`.

**Esperado:** eventos chegando sem e-mail, nome ou CPF no conteúdo.

### 26. Telas em celular e computador
Abra cada área (super admin, escola, secretaria, loja, balcão, aluno) num celular e num computador.
**Esperado:** nada cortado, sem rolagem para os lados, botões fáceis de tocar, uma só frase de título
por tela, textos em português sem erro.

---

## Registro

| Data | Ambiente (teste/produção) | Quem testou | Itens ✅ | Itens ❌ | Observações |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

**Dados de teste que não puderam ser apagados** (histórico de uso, auditoria):

| Data | O quê | Por quê |
| --- | --- | --- |
| | | |
