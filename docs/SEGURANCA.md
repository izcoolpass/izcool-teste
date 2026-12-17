# Segurança operacional — manutenção e retenção de dado pessoal

O que vale hoje, na v3. As decisões estão em [DECISIONS.md](DECISIONS.md) (D56–D60, D98–D101) e os
achados de segurança em `SPECKS/`. O manual da tela de eventos de segurança entra aqui quando ela
existir (depois do piloto). Os números das seções foram mantidos porque outras páginas apontam para o §5.1.

## 5. Manutenção programada (503)

1. Na Vercel, **Settings → Environment Variables** (Production):
   - `MAINTENANCE_MODE` = `on`
   - `MAINTENANCE_RETRY_AFTER` = previsão em segundos (ex.: `1800`)
   - `MAINTENANCE_BYPASS_TOKEN` = token com 24+ caracteres
     (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`)
2. **Deployments → Redeploy** do deploy atual. A mudança só vale depois do redeploy.
3. Para a equipe conferir durante a janela: abra `https://<site>/?manutencao=<token>`. O token vira um
   cookie de 8 h e some da URL.
4. Para encerrar: `MAINTENANCE_MODE` vazio (ou `off`) e redeploy.

**Atenção:** durante a manutenção o balcão também para. Marque a janela fora do horário do comércio
parceiro e avise as escolas.

## 5.1. Retenção de dado pessoal e direito à eliminação

Política escrita porque a LGPD (art. 16 e 18) exige prazo: sem ela o projeto guardaria CPF, foto e
data de nascimento de **menor de idade** por tempo indeterminado. Decisões: D56–D60 e D100;
implementação: migration `20261020000200_retention_erasure.sql` e
`src/modules/membership/application/erasure.ts`.

### O prazo

**12 meses depois de a matrícula ou o vínculo terminar** (D56). Vale para aluno, dependente e
funcionário — qualquer `members` com status `cancelled`, `graduated` ou `dismissed`.

Doze e não seis porque o ano letivo seguinte inteiro cabe dentro: o aluno que sai em dezembro e
volta em fevereiro ainda está na base, e a escola não recadastra do zero. Doze e não vinte e quatro
porque dois anos guardando CPF e foto de menor de idade, depois de a relação acabar, é o que fica
difícil de justificar num pedido do titular.

A data de corte é `members.closed_at`, carimbada pelo banco quando o status passa a encerrado (e
limpa se o cadastro voltar a ativo). Um cadastro está vencido quando `closed_at` é anterior à
meia-noite (horário de São Paulo) do mesmo dia, 12 meses atrás (`app_private.retention_cutoff`).
Editar o cadastro não adia o prazo.

### O que o apagamento apaga

`app_private.erase_member` apaga a LINHA de `members`, e não os campos dela (D57): CPF, nome e
nascimento são `not null` e não há valor neutro que caiba. Tudo que é dado do membro cascateia
dela — `student_details`, `employee_details`, `member_photos`, `activation_codes`,
`change_requests`, `dependent_slots`, `courtesy_grants` e as reivindicações de ativação —,
inclusive tabelas criadas depois, sem ninguém precisar lembrar de atualizar uma lista.

**Dependentes saem junto com o titular.** O cartão de um dependente só existe pela vaga do titular
(D18), e a vaga não pode sumir enquanto o vínculo do dependente aponta para ela; então os
dependentes ligados ao titular são apagados primeiro, na mesma transação, cada um com a sua lápide.

**Os arquivos de foto** saem do bucket `member-photos` logo depois do commit: a função devolve os
caminhos e o app os apaga. Se o Storage falhar, o dado no banco já se foi e o arquivo fica sem
dono; a tela e o agendamento contam quantos ficaram, para o suporte apagar à mão.

**O que NÃO sai:** o histórico de uso (`redemptions`, D58). `member_id` vira nulo pela própria FK e
**o código da carteirinha guardado na validação (`member_code`) é apagado na mesma transação**
(BIZ-6): sem isso, o código da lápide religaria o histórico à pessoa. O "economizado no ano" da
escola continua inteiro. `audit_logs` e `security_events` também ficam — trilha de auditoria é
obrigação legal, e ela sobrevive sem apontar para um cadastro que existe.

**A conta de acesso sai quando ficou sem uso (D101).** `erase_member` devolve as contas dos cartões
apagados que não têm outra carteirinha nem outro papel; depois do commit o app apaga o usuário no
Auth, o que leva `accounts` (nome e e-mail) por cascata. Quem tem outro cartão ou papel mantém o
login. Falha no Auth é contada e mostrada em `/admin/seguranca/retencao`.

### A lápide, e o que ela assume

Sobra uma linha em `member_erasures`: **o HMAC do CPF** (`cpf_digest`, a mesma chave de busca do
cadastro), o código antigo da carteirinha, o tipo, a data, o motivo (`retention` ou
`data_subject_request`) e quem apagou. Nunca o CPF. Se a mesma pessoa voltar, for recadastrada e
apagada de novo, a lápide da escola é atualizada (uma por escola e CPF).

Ela existe para o aluno que volta (D59): a tela de cadastro avisa "já houve um cadastro com este
CPF, apagado em tal data" (`erasedAtInSchool`), só para a equipe da própria escola.

**Assumido por escrito:** isso é pseudonimização, não anonimização. Um HMAC com segredo não é
reversível sem o segredo, mas é comparável — quem tiver a chave `PII_HMAC_KEY` E uma lista de CPFs
consegue testar um a um. A chave mora só nas variáveis de ambiente, fora do dump do banco, e é essa
separação que sustenta a afirmação.

### Quem aperta o botão

`/admin/seguranca/retencao`, só super admin (o caso de uso confere o perfil e a função confere de novo que o
autor é super admin ativo; nenhuma sessão consegue executar as funções):

- **Prazo vencido:** a lista dos cadastros fora do prazo — escola, código, tipo, fim do vínculo e
  data — **nunca nome nem CPF**, e o botão "Apagar os N cadastros vencidos", com confirmação. Cada
  rodada apaga até 100, um por transação.
- **Pedido do titular:** apaga um cadastro pelo código da carteirinha, em qualquer situação (até
  ativo), com a justificativa (até 500 caracteres) que vai para a auditoria.

Cada apagamento grava `member.erase` na auditoria, na mesma transação, sem dado pessoal (o id do
cadastro, o tipo e o motivo). 30 apagamentos ou rodadas por hora por conta.

**Deliberadamente manual no piloto** (D60) — apagar dado de menor de idade não pode ser efeito
colateral silencioso de um agendamento enquanto a base ainda cabe numa tela. O agendamento
`retention` existe, escrito, no `vercel.json` e **desligado**: responde "desligado" até
`RETENTION_CRON_ENABLED=on` (ver `.env.example`). Ligar é configurar, não programar.


## 6. Limite conhecido

**A retenção não alcança o backup.** Apagar a linha apaga o dado do banco em uso; os backups
automáticos do Supabase continuam com a versão anterior até o ciclo de retenção deles vencer. É o
limite normal de qualquer apagamento em banco relacional, e está aqui escrito para não ser
descoberto no meio de um pedido do titular.

## 7. Testes

`tests/integration/infra/retention.test.ts` cobre o prazo, a lápide, os dependentes, o histórico que fica e
a recusa a quem não é super admin.
