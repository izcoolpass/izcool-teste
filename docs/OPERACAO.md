# Operação do izcool pass

Guia para quem **não** é programador: o que fica onde, como proteger os dados, como lançar e voltar uma
versão e o que fazer quando algo dá errado. Cada passo diz onde clicar e o que conferir. Para colocar o
sistema no ar pela primeira vez, siga o [PILOTO.md](PILOTO.md).

> **Assistente de IA lendo isto:** as regras de produção estão em [AGENTS.md](../AGENTS.md). Nada aqui
> autoriza tocar produção sem a frase-chave, e os passos marcados **(você)** nunca são seus.

## 1. Onde fica cada coisa

| O quê | Onde fica |
| --- | --- |
| Código do sistema | GitHub, conta `izcoolpass`: `izcoolpass/izcool-teste` (testes, branch `main`) e `izcoolpass/izcool` (produção, branch `main`). A pasta de trabalho é `C:\dev\izcool-system`, fora do OneDrive |
| Senhas, chaves e arquivos `.env*` | Bitwarden (gerenciador de senhas) e a pasta `C:\dev\izcool-secrets\`, **fora** do OneDrive |
| Marca, protótipo e peças de design | OneDrive, pasta `design` (só design, sem código nem segredo) |
| Cópias de segurança (backups) | Cloudflare R2, bucket `izcool-backups`, sempre criptografadas |
| Documentação | Neste repositório, pasta `docs/` |

Regra simples: **segredo nunca vai para o OneDrive, para o e-mail nem para o GitHub**. Design pode ir
para o OneDrive.

### Inventário de contas

| Conta | O que guarda |
| --- | --- |
| GitHub `izcoolpass` | O código dos dois ambientes (repositórios `izcool-teste` e `izcool`), o CI, os backups agendados e os segredos dos backups (só no repositório `izcool`) |
| Vercel `izcoolpass` (plano Hobby) | Os projetos `izcool-teste` e `izcool` publicados e as variáveis de ambiente de cada um |
| Supabase `izcoolpass` | Os projetos `izcool-live` (produção, São Paulo) e `izcool-demo`: banco, logins e fotos |
| Supabase, conta antiga | O projeto `izcool-teste` (testes), sem mudança |
| Cloudflare | O DNS do domínio, o encaminhamento de `contato@izcool.com.br` para o Gmail e o bucket R2 dos backups |
| Resend | O envio de e-mail (convite, ativação, esqueci a senha). Uma chave por ambiente |
| Sentry | Os avisos de erro do sistema |
| UptimeRobot | O aviso por e-mail quando o site sai do ar ou uma tarefa diária para (D173, [LOGS.md](LOGS.md)) |
| PostHog | A medição de uso do sistema |
| registro.br | O domínio `izcool.com.br` (o sistema fica em `app.izcool.com.br`) |

Nenhuma senha vai para esta tabela. Elas ficam só no Bitwarden. Ative a **verificação em
duas etapas** em todas as contas acima.

## 2. Backup

O Supabase gratuito **não** permite baixar backup. Por isso o GitHub roda, todo dia, um backup do banco de
produção e, aos domingos, das fotos e logos. O arquivo é **criptografado no GitHub** e enviado para o
Cloudflare R2. Só quem tem a chave privada (você) consegue abrir.

O fluxo está em `.github/workflows/backup.yml`. Ele só roda no repositório de produção (`izcool`); no de
testes é ignorado.

### Configurar uma vez (você)

1. **Criar o bucket.** No painel da Cloudflare: **R2 Object Storage → Create bucket**, nome
   `izcool-backups`. Abra o bucket → **Settings → Object lifecycle rules → Add rule**: prefixo vazio,
   ação **Delete objects**, **35 dias**. Assim os backups antigos somem sozinhos.
2. **Criar a chave de acesso do R2.** **R2 Object Storage → Manage API Tokens → Create API Token**.
   Permissão **Object Read & Write**, limitada ao bucket `izcool-backups`. Anote o **Access Key ID**, o
   **Secret Access Key** e o **Account ID** (aparece na página do R2). O Secret só é mostrado uma vez.
3. **Gerar o par de chaves de criptografia**, no seu computador (instale o `age` de
   [github.com/FiloSottile/age](https://github.com/FiloSottile/age/releases)):

   ```bash
   age-keygen -o chave.txt
   ```

   O comando mostra uma linha `Public key: age1...`. Essa é a chave **pública** (pode ir para o GitHub).
   O conteúdo de `chave.txt` é a chave **privada**: guarde no gerenciador de senhas **e** numa cópia
   física offline (impressa ou num pen drive guardado em lugar seguro). Depois apague o `chave.txt` do
   computador. **Sem a chave privada os backups não abrem, e ninguém consegue recuperá-la.**
4. **Endereço do banco para o backup.** No Supabase, projeto `izcool-live`: botão **Connect → Session
   pooler**, copie a URI (porta `5432`, no endereço do pooler) e troque `[YOUR-PASSWORD]` pela senha do
   banco. Use o *session pooler*, e não a conexão direta, porque o GitHub não tem IPv6.
5. **Chaves do Storage.** No Supabase: **Storage → Settings → S3 Connection**. Copie o **Endpoint** e a
   **Region** e crie um par em **New access key**.
6. **Cadastrar os segredos.** No GitHub, repositório `izcool`: **Settings → Secrets and variables →
   Actions → New repository secret**. Um por vez, com estes nomes exatos:

   | Segredo | O que é |
   | --- | --- |
   | `BACKUP_DATABASE_URL` | URI do *session pooler* do banco de produção (passo 4) |
   | `BACKUP_AGE_RECIPIENT` | A chave **pública** do `age`, que começa com `age1` |
   | `R2_ACCOUNT_ID` | Account ID da Cloudflare |
   | `R2_ACCESS_KEY_ID` | Access Key ID do token do R2 |
   | `R2_SECRET_ACCESS_KEY` | Secret Access Key do token do R2 |
   | `R2_BUCKET` | `izcool-backups` |
   | `SUPABASE_S3_ENDPOINT` | Endpoint do Storage (passo 5) |
   | `SUPABASE_S3_REGION` | Region do Storage (passo 5) |
   | `SUPABASE_S3_ACCESS_KEY_ID` | Access key do Storage |
   | `SUPABASE_S3_SECRET_ACCESS_KEY` | Secret da access key do Storage |

7. **Rodar uma vez na mão.** **Actions → Backup → Run workflow**, marcando **Também copiar os arquivos
   do Storage**. Espere ficar verde e confira no R2 os arquivos em `db/AAAA/MM/` e `storage/AAAA/MM/`.
   Se ficar vermelho, abra a execução, veja qual etapa falhou e mande a mensagem de erro (sem os
   segredos) ao assistente.

**O que precisa saber:** `BACKUP_DATABASE_URL` é uma credencial com **acesso total** ao banco de
produção. Ela fica só nos segredos do repositório privado `izcool`, e nunca no de testes, no OneDrive
ou numa conversa. Cadastrá-la é uma ação em produção: se for um assistente de IA, ele só pode fazer
com a frase-chave do [AGENTS.md](../AGENTS.md); você pode cadastrar direto pelo painel do GitHub. Se
a senha do banco for trocada no Supabase, atualize esse segredo no mesmo dia.

Se um backup falhar, o GitHub abre sozinho uma issue chamada "Backup falhou em AAAA-MM-DD" e manda
e-mail. Trate no mesmo dia: sem backup novo, uma perda de dados não tem volta.

## 3. Restaurar um backup

**Todo mês, sem exceção**, faça este teste. Um backup que nunca foi aberto não é backup. Faça sempre
num Supabase **local**, nunca em cima da produção.

Você precisa de Docker Desktop, Supabase CLI, `age`, `psql` e do arquivo da chave privada
(`chave.txt`, tirado do gerenciador de senhas e apagado no fim).

1. No Cloudflare R2, abra `izcool-backups`, entre em `db/AAAA/MM/`, escolha o arquivo mais recente e
   clique em **Download**. Salve numa pasta de teste **fora** do OneDrive, por exemplo
   `C:\dev\restore-teste`.
2. Descriptografe e abra o pacote:

   ```bash
   age -d -i chave.txt -o backup.tar.gz izcool-db-AAAAMMDD-HHMM.tar.gz.age
   tar -xzf backup.tar.gz
   ```

   Surge uma pasta `izcool-db-AAAAMMDD-HHMM` com `roles.sql`, `schema.sql`, `data.sql` e
   `data-auth.sql` (os logins).
3. Suba um Supabase local vazio, numa pasta de projeto Supabase qualquer (por exemplo uma criada com
   `supabase init`): `supabase start`. O comando `supabase status` mostra a `DB URL`.
4. Aplique os arquivos **nesta ordem** (roles, schema, dados), seguindo o guia de restauração da
   Supabase (supabase.com/docs/guides/platform/migrating-within-supabase/dashboard-restore):

   ```bash
   psql "<DB URL>" -f roles.sql
   psql "<DB URL>" -f schema.sql
   psql "<DB URL>" -f data.sql
   psql "<DB URL>" -f data-auth.sql
   ```

   Erros de "already exists" para objetos que o Supabase local já cria são esperados. Erro de dado
   (violação de chave) não é: anote a mensagem.
5. Conte as linhas de algumas tabelas e compare com a produção (`/admin` mostra os totais):

   ```bash
   psql "<DB URL>" -c "select count(*) from app.accounts;"
   psql "<DB URL>" -c "select count(*) from app.members;"
   psql "<DB URL>" -c "select count(*) from app.redemptions;"
   ```

   Os números precisam ser próximos dos de ontem (o backup é diário).
6. Desligue o ambiente local (`supabase stop`), **apague** `backup.tar.gz`, a pasta extraída e o
   `chave.txt`, e escreva a data e o resultado no **Registro dos testes de restauração**, no fim
   deste arquivo.

**Nunca restaure em cima da produção sem um plano escrito**: quem decide, o que será perdido entre o
backup e hoje, quem avisa a escola e como voltar atrás. Restaurar apaga tudo o que aconteceu depois do
backup.

Para as fotos, o procedimento é o mesmo com o arquivo de `storage/AAAA/MM/`: depois de aberto há uma
pasta por bucket (`member-photos`, `school-logos`, `partner-logos`).

## 4. Lançar uma versão

1. **Validar antes do merge (D158).** Cada assunto chega como um PR no `izcool-teste`, com a etiqueta
   `aguardando-validação`. Abra a URL de preview da Vercel que aparece no PR e confira o que mudou, no
   celular e no computador; veja também se o CI está verde. Aprovado: troque a etiqueta para `validado` e
   faça o merge. Não aprovado ou ainda não testado: deixe o PR aberto, ele não vai para a produção. O `main`
   fica só com o que você aprovou, então ele inteiro pode ser lançado.
   **Número da versão (D172).** Antes de um envio, o assistente abre um PR de versão: roda
   `npm version AAAA.M.N --no-git-tag-version` (ano, mês e número do envio no mês: `2026.12.1`, `2026.12.2`) e
   escreve no [CHANGELOG.md](../CHANGELOG.md) o que mudou. Você valida e faz o merge como nos outros PRs.
   **O que o CI roda.** PR com código: tudo. PR só de documentação, ou um merge com os mesmos arquivos que o PR já testou: só a
   busca por segredos, em menos de 1 minuto; os outros testes aparecem como "skipped", e isso é o esperado. Branch `docs/…` também
   não gera preview na Vercel. No repositório `izcool` (produção) roda tudo, sempre.
2. **Frase-chave.** Para promover para produção você escreve na conversa, literalmente:

   ```text
   AUTORIZO ENVIAR PARA IZCOOL PRODUCAO
   ```

3. **Migration nova?** O assistente avisa antes. Se houver, você roda o [PILOTO.md](PILOTO.md) §7 primeiro
   (o script aplica só o que falta) e só depois o código vai.
4. **Promoção.** Você digita no seu terminal `git push producao main` (o assistente prepara o resumo e
   nunca envia a esse repositório). A Vercel publica em 1 a 2 minutos.
5. **Etiqueta (tag).** Depois que o site de produção estiver bem, confira em Minha conta
   (super admin) que ele mostra a versão nova e "Produção". Depois marque a versão com `v` e o número dela: `v2026.12.1`.
   No GitHub, repositório `izcool`: **Releases → Draft a new release → Choose a tag**, digite a tag e
   escolha **Create new tag**, clique em **Generate release notes** (lista os PRs incluídos) e em
   **Publish release**. A tag fica sendo o ponto de referência para voltar no tempo.
6. **Verificação automática.** Quando a Vercel termina a publicação, o fluxo `Post-deploy check`
   abre `/login` e `/` e testa uma página que não existe (sem login, ela deve mandar para `/login`:
   é a trava que fecha tudo o que o sistema não conhece). Ele roda sozinho nos dois
   ambientes, disparado pelo aviso da Vercel no commit ("Vercel – izcool"); veja em **Actions → Post-deploy check**. Para rodar na mão: **Run workflow**. Configure uma vez, em cada repositório:
   **Settings → Secrets and variables → Actions → aba Variables → New repository variable**, nome
   `SMOKE_BASE_URL`, valor `https://app.izcool.com.br` no `izcool` e o endereço `*.vercel.app` do projeto
   `izcool-teste` (https://izcool-teste-alpha.vercel.app) no `izcool-teste`. Sem ela, o teste usa o endereço provisório da publicação, que a Vercel protege com
   login, e acusa erro à toa.
7. **Se o fluxo abrir uma issue** "Publicação com problema: <código>": abra o site de produção você
   mesmo. Se está quebrado, faça o rollback da seção 5 **antes** de investigar. Se está normal (às vezes
   a Vercel ainda estava terminando), feche a issue dizendo isso.
8. **Lembrete, só no envio que leva a D173: criar o monitor do UptimeRobot para `/api/health/jobs`.** Crie só
   **depois** do envio; antes, ele dá alarme falso. Primeiro abra `https://app.izcool.com.br/api/health/jobs`:
   se aparecer `ok`, crie o monitor ([LOGS.md](LOGS.md), "Configurar uma vez", passo 1). Se disser que uma tarefa está
   atrasada, espere as tarefas do dia rodarem (a última é às 9h de Brasília) e abra de novo. O assistente repete
   este lembrete no resumo do envio. Depois de criar, apague este passo.

## 5. Voltar uma versão (rollback)

1. Na Vercel, abra o projeto de produção → **Deployments**.
2. Ache a publicação anterior que funcionava (a última com **Production** antes da problemática).
3. Clique em **"..." → Instant Rollback → Confirm**. O site volta em segundos, sem reconstruir.
4. Abra `/login` e confira. Avise o assistente do que aconteceu.

**O banco nunca volta atrás.** Migration aplicada fica aplicada: reverter apagaria dados reais. Por isso
toda migration segue o padrão **expandir e contrair**, para a versão antiga do código continuar
funcionando com o banco novo:

1. **Expandir:** a migration só **acrescenta** (coluna ou tabela nova), sem tirar nada.
2. **Publicar** o código que usa o novo e o antigo ao mesmo tempo.
3. **Contrair:** só numa versão **posterior**, quando ninguém mais precisa do antigo, uma migration
   remove o que sobrou.

Exemplo: trocar a coluna `phone` por `whatsapp`. Versão 1: cria `whatsapp` e o código grava nas duas.
Versão 2: o código lê só `whatsapp`. Versão 3: a migration remove `phone`. Se a versão 2 der problema, o
rollback volta para a 1, que ainda encontra as duas colunas.

## 6. Incidente

Algo está fora do ar, errado ou vazando. Mantenha a calma e siga a ordem:

1. **Parar o dano: modo de manutenção.** Na Vercel, **Settings → Environment Variables** (Production):
   `MAINTENANCE_MODE` = `on` e faça **Redeploy**. Detalhes em [SEGURANCA.md](SEGURANCA.md) §5. O balcão
   das lojas também para; use só se o dano de continuar for maior.
2. **Olhar:** no Sentry, os erros mais recentes; na Vercel, **Logs** do projeto de produção. Anote o
   horário em que começou.
3. **Voltar:** se começou depois de uma publicação, faça o rollback (seção 5).
4. **Avisar a escola:** diga, em linguagem simples, o que está acontecendo, o que ela deve fazer
   enquanto isso (por exemplo, atender o aluno sem a carteirinha digital) e quando você dá a próxima
   notícia. Se houver suspeita de vazamento de dado pessoal, anote e procure orientação jurídica na
   hora: a LGPD tem prazos.
5. **Post-mortem**, em até 3 dias, sem culpados (o objetivo é o sistema melhorar, não achar quem errou).
   Copie este modelo para um arquivo novo em `docs/incidentes/AAAA-MM-DD.md`:

   ```text
   # Incidente AAAA-MM-DD: título curto

   ## O que aconteceu
   ## Impacto (quem foi afetado e por quanto tempo)
   ## Linha do tempo (horário e o que foi feito)
   ## Causa
   ## O que muda (ações, com responsável e prazo)
   ```

### Balcão pelo link (D139)

Cada loja tem um link `/balcao/<código>` (na tela **Atendentes** do dono) e cada atendente, um código pessoal
de 8 caracteres que o dono gera e vê **uma vez só**. Quem entra pelo link não tem conta nem acessa o painel.

- **Aparelho perdido ou atendente que saiu:** o dono abre **Atendentes**, e em **N aparelhos** toca em
  **Desligar** (só aquele aparelho daquele atendente), ou em **Gerar código de acesso** (o código antigo
  morre e os aparelhos dele saem). Para tirar todo mundo de uma vez: **Trocar link**.
- **Suspeita de que o link vazou:** **Trocar link**. O antigo passa a responder como inexistente. Quem
  só tem o link não entra sem um código pessoal.
- **Alerta crítico "Link do balcão bloqueado por código" ou "Balcão bloqueado por PIN":** alguém
  errou muitas vezes (5 códigos em 15 min por IP, 20 tentativas de PIN em 15 min por aparelho). O alerta traz a loja; confirme com o dono.
  A trava passa sozinha em 15 minutos.
- **Link travado por códigos errados** (30 em 15 min no link, 5 por IP): o dono usa **Trocar link** e o balcão volta
  na hora; os atendentes digitam o código de novo no link novo.
- **Depois desta publicação:** os turnos abertos no balcão do dono terminam uma vez, e o PIN é digitado de novo.
- A auditoria registra link criado e trocado, código gerado, aparelho liberado e atendente desligado de um aparelho.

## 7. Migrations de produção

Continuam um passo **manual e interativo seu**, no terminal, como em [PILOTO.md](PILOTO.md) §7: o
script exige a frase-chave digitada por uma pessoa. Não automatizamos isso no GitHub porque
repositórios privados gratuitos não conseguem exigir a aprovação de uma pessoa antes de um fluxo
rodar, e então qualquer agente com acesso ao GitHub poderia disparar a alteração do banco de produção.

## 8. Rotina

**Toda semana (10 minutos):**

- Abra Admin → **Sistema**: todas as tarefas em dia e nenhum e-mail parado.
- Leia os e-mails do UptimeRobot e do Sentry. Um aviso repetido merece atenção, mesmo que o site tenha
  voltado.
- Abra os PRs do Dependabot e peça ao assistente para revisar e testar (atualizações de segurança
  primeiro).
- No Supabase, **Reports** (ou **Usage**): confira o uso contra os limites do plano gratuito, **500 MB**
  de banco e **1 GB** de Storage.
- Confira em **Actions → Backup** que os backups da semana ficaram verdes.

**Todo mês:**

- O teste de restauração da seção 3, com registro no fim deste arquivo.
- No Supabase, **Advisors**: veja **Security** e **Performance** e resolva ou anote cada aviso.
- Revise quem tem acesso: membros do GitHub, Vercel e Supabase, chaves de API antigas, super admins do
  sistema. Remova quem não precisa mais.
- Confirme que a verificação em duas etapas continua ligada em todas as contas.

**Quando pagar um plano melhor:**

- **Vercel Pro:** antes de cobrar de qualquer escola (veja a nota de uso comercial no
  [PILOTO.md](PILOTO.md) §6).
- **Supabase Pro:** na segunda escola, ou quando qualquer limite passar de 60%. O Pro também traz backup
  automático do próprio Supabase, que soma ao nosso.
- **Resend:** se precisar de mais de 100 e-mails por dia.

## 9. Trabalhar em outro computador

1. Instale: **Node 24**, **Git**, **GitHub CLI**, **Supabase CLI** e o **Claude Code**.
2. Entre no GitHub com a conta `izcoolpass`: `gh auth login`, depois `gh auth setup-git`.
3. Baixe o código **fora do OneDrive**:

   ```bash
   git clone https://github.com/izcoolpass/izcool-teste.git C:\dev\izcool-system
   ```

4. Dentro da pasta, configure a identidade **só neste projeto** (sem `--global`):

   ```bash
   git config user.name izcoolpass
   git config user.email izcoolpass@gmail.com
   ```

5. Instale as dependências: `npm ci`.
6. Crie o `.env.local` copiando do gerenciador de senhas (nunca por e-mail ou chat).
7. Rode `npm run verify`. Se passar, o computador está pronto.
8. Para marca e protótipo, abra os arquivos direto da pasta `design` do OneDrive.
9. Para publicar em produção, adicione o remote `producao` (`git remote add producao https://github.com/izcoolpass/izcool.git`). O push (`git push producao main`) é sempre digitado por você.

**Por que o código fica fora do OneDrive:** o OneDrive sincroniza arquivo por arquivo e pode corromper a
pasta `.git` (o histórico do projeto) ou apagar e recriar `node_modules` no meio de uma operação, além
de copiar para a nuvem qualquer arquivo com segredo que esteja na pasta. O GitHub já é a cópia do
código, com histórico. Os arquivos de design, ao contrário, são grandes, mudam pouco e não têm segredo:
o OneDrive os protege bem.

## 10. Chaves de criptografia

Ficam nas variáveis de ambiente (Vercel e `.env.producao`), **nunca no banco nem no repositório**. A
lista está no `.env.example`.

| Chave | Para que serve |
| --- | --- |
| `PII_KEYS` | Cifra o dado pessoal gravado no banco (CPF), com AES-256-GCM. É um conjunto de chaves, cada uma com um nome (`kid`) |
| `PII_ACTIVE_KID` | Qual chave de `PII_KEYS` cifra o que for gravado de agora em diante |
| `PII_HMAC_KEY` | Gera as "impressões digitais" do CPF, do código de ativação e do PIN. É o que permite achar um aluno pelo CPF no balcão sem guardar o CPF aberto |
| `COOKIE_KEYS` | Assina os cookies e links temporários (sessão de perfil, turno do balcão, link da foto). É um conjunto com nomes, como o `PII_KEYS` |
| `COOKIE_ACTIVE_KID` | Qual chave de `COOKIE_KEYS` assina o que for emitido agora |

**Perder o `PII_KEYS` é irrecuperável.** Cada CPF gravado diz, no próprio texto cifrado, com qual chave
foi cifrado. Sem aquela chave ninguém consegue ler: nem você, nem o suporte do Supabase, nem o backup,
porque o backup guarda o dado cifrado. O mesmo vale para o `PII_HMAC_KEY`: sem ele nenhum CPF pode mais
ser procurado. Guarde as duas em dois lugares seguros e independentes (gerenciador de senhas e cópia
física offline).

**Girar a chave (rotação), por exemplo se houver suspeita de vazamento:**

1. Gere uma chave nova com `node scripts/gen-keys.mjs`.
2. Em `PII_KEYS` (ou `COOKIE_KEYS`), **acrescente** a nova com um nome novo (por exemplo `k2`) e **mantenha
   todas as antigas**. O formato é `{"k1":"...","k2":"..."}`.
3. Troque `PII_ACTIVE_KID` (ou `COOKIE_ACTIVE_KID`) para `k2` e faça um novo deploy.
4. O que já estava gravado continua legível, porque o sistema usa a chave que o próprio dado indica. Só
   o dado novo usa a `k2`. **Não apague a chave antiga**: não há hoje uma rotina que recifre tudo, então
   remover a `k1` apagaria o acesso aos CPFs antigos. No caso do `COOKIE_KEYS`, a chave antiga pode sair
   depois de alguns dias, quando todos os cookies antigos já tiverem expirado (isso só desconecta
   as pessoas).
5. Guarde o novo conjunto no gerenciador de senhas antes de fechar a janela.

**Nunca gire o `PII_HMAC_KEY` por conta própria.** Ele muda todas as impressões digitais: os CPFs
deixam de ser encontrados e os códigos e PINs deixam de valer. Só se faz com um plano escrito que
recalcule todos os registros.

## 11. Demonstração (demo.izcool.com.br)

**O que é.** Uma cópia do sistema, com um banco separado (Supabase `izcool-demo`) e só dados
inventados (escolas, alunos, lojas e usos de mentira). O comercial entra pelos botões da tela de login
(aluno, coordenação, secretaria, loja e rede) e mostra o produto sem tocar em dado de aluno de verdade.
Nenhum e-mail sai dela. Como montar: [PILOTO.md](PILOTO.md), seção "Demonstração".

**Quando recria.** Todo dia às 3h da manhã (Brasília), e também depois de cada publicação que mude
migrations ou os scripts da demonstração. A recriação apaga **tudo** do banco da demo e monta de novo,
com o histórico dos últimos 60 dias. Quem mexer na demo durante o dia perde a mudança na madrugada.

**Rodar na hora (você).** No GitHub, repositório `izcool`: **Actions → Demo reset → Run workflow**
(branch `main`) e **Run workflow**. Leva alguns minutos; deve terminar verde.

Se um perfil estragou durante o dia (carteirinha cancelada, escola suspensa), **Run workflow** em **Actions → Demo reset** restaura a demonstração na hora.

**O balcão da demonstração (D122).** Entre como **Loja parceira** e abra **Balcão**. O atendente
da demonstração tem o PIN **4826** (a tela de abrir o turno mostra o número, só na demonstração) e a
tela do balcão traz o quadro **Casos para testar**: um toque preenche o CPF. Todos os alunos abaixo são da
Escola Horizonte Centro e usam a loja Café Aroma.

| Caso | CPF | O que aparece |
| --- | --- | --- |
| Pode aceitar | 123.456.789-09 | Verde (é o aluno do botão "Aluno"; a oferta sem limite vale o dia todo) |
| Não aceitar | 987.654.321-00 | Vermelho: matrícula cancelada |
| Cortesia | 111.444.777-35 | Vermelho com cortesia: carteirinha vencida |
| Cortesia | 222.333.444-05 | Vermelho com cortesia: aluno suspenso |
| Limite atingido | 333.444.555-08 | Vermelho: já usou hoje a oferta de 1 por dia |
| Foto pendente | 444.555.666-19 | Vermelho: a foto ainda não foi aprovada (sem cortesia) |
| Aniversário | 555.666.777-20 | Verde, com a oferta de aniversário (o mês é recalculado a cada recriação) |
| Primeira visita | 666.777.888-30 | Verde, com a oferta de primeira visita |

A cortesia vale **uma vez por pessoa**: depois de concedida, o mesmo CPF não a recebe de novo até a
recriação da noite. Se alguém gastou uma cortesia (ou estragou um caso) antes da reunião, **Run workflow** em
**Actions → Demo reset** restaura tudo na hora.

**Se falhar.**

1. Abra a execução vermelha em **Actions → Demo reset** e veja qual passo ficou vermelho
   (`Reset, migrate and seed`). A falha da madrugada também abre um aviso em **Issues**.
2. Se a mensagem disser `Missing secret for ...`, falta um segredo do GitHub: confira a lista no
   [PILOTO.md](PILOTO.md), seção "Demonstração".
3. Se disser `Refused: this database is not marked as the demo`, o banco não tem a marca da demonstração:
   ou é o projeto errado (confira `DEMO_DATABASE_URL`) ou a marca nunca foi feita. Só no `izcool-demo`,
   rode no SQL Editor `comment on database postgres is 'izcool-demo';` (PILOTO.md, seção "Demonstração").
   Se disser `Refused: ... real accounts`, o banco tem uma conta que não é `@demo.izcool.com.br`.
   **Não force**: o projeto Supabase configurado nos segredos pode ser o errado. Confira que
   `DEMO_DATABASE_URL` é do `izcool-demo` e não do `izcool-live`.
4. Se disser `Refused: ... DEMO_PROJECT_REF`, o endereço do banco, o endereço da API e o código do projeto
   dos segredos não são do mesmo projeto. Corrija os segredos.
5. Se for outro erro, rode de novo uma vez. Se repetir, mande o texto do erro ao assistente. Enquanto
   isso a demonstração pode ficar vazia; o resto do sistema não é afetado.

Nada disso mexe na produção: os scripts recusam qualquer banco que não seja o projeto da demonstração.

## 12. Textos legais (Termos, Privacidade, contratos)

Os textos ficam no banco e são editados em **admin.izcool.com.br → Documentos** (D126). Não precisa de PR.

1. Abra o documento, edite o texto e veja a prévia. Formatação: `## Título`, `### Subtítulo`, `- item`, `1. item`, `**negrito**`.
2. **Salvar rascunho** guarda sem publicar. **Publicar…** mostra um resumo e pede confirmação.
3. **Vigente a partir de:** hoje vale na hora; uma data futura agenda a versão (só uma agendada por documento; dá para cancelar enquanto ninguém aceitou).
4. **Pedir novo aceite:** marque em mudança importante. No próximo acesso, quem aceitou a versão anterior vê o texto novo e precisa aceitar para continuar. Correção pequena (vírgula, nome): deixe desmarcado; a versão nova vale para as ativações seguintes.
5. **Contrato da escola e Termo do parceiro:** a primeira publicação pede o aceite de todas as coordenações (papel de administrador da escola) e de todos os donos de loja no próximo acesso. Publique só o texto revisado pelo advogado.
6. Versão publicada não muda nem some: cada aceite guarda o hash do texto exato. Para corrigir, publique outra versão.

## Registro dos testes de restauração

| Data | Backup usado | Quem fez | Resultado |
| --- | --- | --- | --- |
| | | | |
