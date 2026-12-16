# Colocando o piloto no ar (v3)

Guia para quem **não** é programador: cada passo diz onde clicar e o que conferir. Faça na ordem.
Reescrito em 2026-11-15 para a versão atual do sistema; o guia antigo descrevia a versão anterior e
foi removido.

> 🔒 **Assistente de IA lendo isto:** as regras de produção estão em [AGENTS.md](../AGENTS.md). Nada
> aqui autoriza tocar produção sem a frase-chave, e os passos marcados **(você)** nunca são seus.

## 1. Os dois ambientes

| | 🧪 Testes | 🚀 Produção |
| --- | --- | --- |
| GitHub | `izcoolpass/izcool-teste`, branch `main` (remote `origin`) | `izcoolpass/izcool`, branch `main` (remote `producao`) |
| Vercel | projeto `izcool-teste` (§10) | projeto `izcool` (§6) |
| Supabase | `izcool-teste` (conta antiga, sem mudança) | `izcool-live` (conta `izcoolpass`) |

Os comandos deste guia rodam na pasta `C:\dev\izcool-system`. Todas as contas novas (GitHub, Vercel,
Supabase de produção) são `izcoolpass`; veja D112.
| Quem usa | só você, com dados inventados | a escola, os alunos e as lojas |

Nada é compartilhado entre os dois. **Nunca digite CPF, nome ou foto de pessoa de verdade no ambiente
de testes.** O identificador (ref) do Supabase de produção não é escrito neste repositório: ele fica
no painel do Supabase, na Vercel de produção e no seu arquivo `.env.producao` (§4).

Toda ação em produção feita por um assistente de IA exige que você escreva, na conversa:

```text
AUTORIZO ENVIAR PARA IZCOOL PRODUCAO
```

## 2. Lista do que falta

- [x] 3. Domínio comprado e conta no Resend com o domínio verificado **(você)**
- [x] 4. Arquivo `.env.producao` no seu computador **(você, com ajuda)**
- [x] 5. Supabase de produção configurado (login, e-mail, endereços) **(você)**
- [x] 6. Projeto de produção na Vercel com as variáveis **(você)**
- [x] 7. Banco de produção criado pelas migrations **(você, no terminal)**
- [x] 8. Primeiro envio do código para produção (você digita o push)
- [x] 9. Primeiro super admin **(você, no terminal)**
- [ ] 11. Escola, alunos e loja do piloto cadastrados
- [ ] 12. Roteiro de aceite com os 16 itens ✅

## 3. Domínio e e-mail (você)

Sem isto, convite, ativação e "esqueci minha senha" **não chegam** a alunos e lojas: o e-mail embutido do Supabase só entrega para a equipe do projeto.

O domínio é `izcool.com.br` (registro.br). O sistema fica em `app.izcool.com.br`; o DNS é cuidado pela
Cloudflare (grátis).

1. **DNS na Cloudflare.** Em [cloudflare.com](https://dash.cloudflare.com): **Add a domain** →
   `izcool.com.br` → plano **Free**. A Cloudflare mostra **dois nameservers**. No
   [registro.br](https://registro.br): seu domínio → **Alterar servidores DNS** → cole os dois → salvar.
   Espere a Cloudflare mostrar **Active** (ela avisa por e-mail; leva de minutos a algumas horas).
2. **E-mail de contato sem pagar.** Cloudflare → `izcool.com.br` → **Email → Email Routing** → ative →
   **Create address**: `contato@izcool.com.br` encaminhando para `izcoolpass@gmail.com` (confirme o
   e-mail que chega no Gmail). Para **enviar** não precisa de caixa: `nao-responda@` é só o remetente.
3. **Resend.** Em [resend.com](https://resend.com): **Domains → Add Domain** → `izcool.com.br`. Se o
   Resend oferecer a configuração automática com a Cloudflare, use; senão, copie cada registro para
   Cloudflare → **DNS → Records** (copie e cole, não digite). Espere **Verified**.
4. **DMARC.** Cloudflare → **DNS → Records → Add record**: tipo `TXT`, nome `_dmarc`, conteúdo
   `v=DMARC1; p=none; rua=mailto:contato@izcool.com.br`.
5. Em **API Keys → Create API Key**, crie **duas** chaves: `izcool-teste` e `izcool-live`. Guarde as
   duas num gerenciador de senhas. Se uma vazar, você apaga só ela.

O plano gratuito do Resend envia até 100 e-mails por dia. Para convidar uma turma grande de uma vez,
prefira os códigos de ativação impressos (§11).

## 4. O arquivo `.env.producao` (você, com ajuda)

É um arquivo de texto com as chaves de produção, só no seu computador e **fora do OneDrive**: crie a
pasta `C:\dev\izcool-secrets\` e guarde nela. Ele é usado em dois momentos: criar o
banco (§7) e criar o super admin (§9). **Não o coloque em nuvem, OneDrive, e-mail ou conversa**; a cópia
de segurança fica no gerenciador de senhas.

1. Copie `.env.example` para `C:\dev\izcool-secrets\.env.producao`.
2. No terminal, rode `node scripts/gen-keys.mjs` e cole a saída no arquivo (são as chaves de cookie,
   de dado pessoal e o segredo do agendador). **Gere chaves novas: nunca reutilize as de testes.**
3. Preencha, com os valores do projeto `izcool-live` (Supabase → **Project Settings → API** e botão
   **Connect**):

| Variável | Valor |
| --- | --- |
| `APP_ENV` | `production` |
| `NEXT_PUBLIC_SITE_URL` | `https://app.izcool.com.br` |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key (`sb_publishable_...`) |
| `SUPABASE_SECRET_KEY` | secret key (`sb_secret_...`). Quem tem esta chave lê e apaga tudo |
| `DATABASE_URL` | **Shared Pooler**, modo transaction, porta `6543` |
| `DIRECT_DATABASE_URL` | **Direct connection**, porta `5432` |
| `TRUSTED_IP_HEADER` | `x-vercel-forwarded-for` |
| `MAINTENANCE_BYPASS_TOKEN` | um código aleatório de 24 ou mais caracteres |
| `MIGRATE_PRODUCTION_REF` | o ref do `izcool-live` (as 20 letras do Project URL) |

Deixe `ALLOWED_TEST_PROJECT_REFS` **vazio** neste arquivo.

> **Guarde `PII_KEYS` e `PII_HMAC_KEY` em dois lugares seguros.** Elas cifram o CPF de todo mundo. Se
> forem perdidas, nenhum CPF do banco pode mais ser lido nem procurado, e não há como recuperar.

## 5. Supabase de produção (você)

No projeto `izcool-live`:

1. **Authentication → Emails → SMTP Settings:** ligue **Enable Custom SMTP**.

   | Campo | Valor |
   | --- | --- |
   | Sender email | `nao-responda@izcool.com.br` |
   | Sender name | `Izcool pass` |
   | Host / Port | `smtp.resend.com` / `465` |
   | Username | `resend` |
   | Password | a chave `izcool-live` do Resend |

2. **Authentication → Email Templates:** em cada item, cole o assunto e o conteúdo do arquivo em
   `supabase/templates/`. Os links levam a `/auth/confirm`; sem os templates, o link do e-mail cai em
   "link expirado".

   | Item no painel | Assunto | Arquivo |
   | --- | --- | --- |
   | Confirm sign up | Sua conta no Izcool pass é criada pela escola | `confirmation.html` |
   | Invite user | Sua conta no Izcool pass está pronta | `invite.html` |
   | Magic link or OTP | Confirme seu e-mail no Izcool pass | `magic_link.html` |
   | Change email address | Confirme seu novo e-mail no Izcool pass | `email_change.html` |
   | Reset password | Criar uma senha nova no Izcool pass | `reset_password.html` |
   | Reauthentication | Seu código de confirmação do Izcool pass | `reauthentication.html` |

   Em **Notifications** (avisos de segurança), ligue e cole:

   | Item no painel | Assunto | Arquivo |
   | --- | --- | --- |
   | Email address changed | Seu e-mail do Izcool pass foi alterado | `email_changed_notification.html` |
   | Password changed | Sua senha do Izcool pass foi alterada | `password_changed_notification.html` |

   O cadastro público é fechado, então o "Confirm sign up" só responde a um pedido perdido. Os outros
   avisos (telefone, login social, verificação em duas etapas) não se aplicam ao izcool pass.
3. **Authentication → URL Configuration:** **Site URL** = `https://app.izcool.com.br`; em **Redirect
   URLs**, só `https://app.izcool.com.br/**`. Nenhum endereço de testes aqui.
4. Confira cada linha:

   | Onde | Opção | Valor |
   | --- | --- | --- |
   | Sign In / Providers | Allow new users to sign up | **desligado** |
   | Sign In / Providers | Allow anonymous sign-ins | desligado |
   | Providers → Email | Enable Email provider | ligado |
   | Providers → Email | Confirm email | ligado |
   | Providers → Email | Secure email change | **desligado** (D115: só o novo endereço confirma a troca) |
   | Providers → Email | Minimum password length | `10` |
   | Providers → Email | Email OTP Expiration | `900` |
   | Sessions | Access token (JWT) expiry | `3600` |
   | Rate Limits | Rate limit for sending emails | `100` por hora |

5. **Project Settings → API → Exposed schemas:** deixe como está. O schema `app` **nunca** entra
   nessa lista (D63).

Os mesmos valores valem para o `izcool-teste`, com a chave `izcool-teste` do Resend, remetente
`izcool pass (TESTES)` e limite de `30` e-mails por hora.

## 6. Vercel de produção (você)

1. Em [vercel.com](https://vercel.com): **Add New → Project → Import** o repositório `izcool` da conta
   `izcoolpass`. Se ele não aparecer, use **Adjust GitHub App Permissions** e libere o `izcool`.
2. **Framework Preset:** Next.js (detectado sozinho). A região (São Paulo) e os agendamentos já vêm
   do arquivo `vercel.json`.
3. **Branch de produção:** **Settings → Environments → Production → Branch Tracking**, troque para `main`
   (o branch do repositório `izcool`) e salve. É nessa tela, e não em **Settings → Git**.
4. **Environment Variables** (item da barra lateral do projeto; se não aparecer, use a busca `F`):
   cadastre **todas** as variáveis do seu `.env.producao`, **menos** `DIRECT_DATABASE_URL`,
   `MIGRATE_PRODUCTION_REF` e `ALLOWED_TEST_PROJECT_REFS`. Atalho: abra o arquivo, copie tudo e cole no
   primeiro campo de nome; a Vercel separa as linhas sozinha (depois apague as três de cima). Marque
   **Production** em cada uma. Mudança de variável só vale para o **próximo** deploy: publique de novo
   depois.
5. **Domínios:** **Settings → Domains → Add**: `app.izcool.com.br`, depois `izcool.com.br` e
   `www.izcool.com.br` (estes dois com **Redirect to** `app.izcool.com.br`). Para cada um a Vercel
   mostra um registro (CNAME ou A). Copie para Cloudflare → **DNS → Records** com a nuvem **cinza**
   ("DNS only"): com a nuvem laranja a Vercel não consegue emitir o certificado. Espere **Valid
   Configuration** em cada domínio.
6. **Deployment Protection:** novos projetos começam com Vercel Authentication, e a documentação diz
   que os domínios de produção continuam públicos. Abra `https://app.izcool.com.br/login` numa janela
   anônima: se pedir login da Vercel, ajuste em **Settings → Deployment Protection** antes de chamar a
   escola.
7. O repositório `izcool` precisa ter código antes da importação: faça este passo **depois** do §8 (o
   primeiro envio) e do §7 (o banco). Ative também a verificação em duas etapas na conta da Vercel.

**Agendamentos (cron):** só rodam no deploy de **produção**; no plano Hobby, no máximo uma vez por
dia e em qualquer minuto da hora marcada (os quatro do `vercel.json` são diários). A Vercel manda
`Authorization: Bearer <CRON_SECRET>` sozinha quando a variável `CRON_SECRET` existe, e é isso que a
rota confere. Use no mínimo 16 caracteres (o app exige 32).

O commit precisa estar no nome `izcoolpass` (`izcoolpass@gmail.com`): a Vercel Hobby só publica commits do dono da conta.
A página do plano Hobby na documentação da Vercel não diz se o uso comercial é permitido: antes de
cobrar de uma escola, leia os termos de uso da Vercel e considere o plano pago.

## 7. Criar o banco de produção (você, no terminal)

As migrations em `supabase/migrations/` montam o banco inteiro (30 arquivos hoje). O script aplica em
ordem, uma transação por arquivo, e registra cada um. Em produção ele exige **uma pessoa no teclado**
digitando a frase-chave; um assistente de IA não consegue rodar.

```bash
node --env-file="C:\dev\izcool-secrets\.env.producao" scripts/migrate.mjs --status --production      # só lista
node --env-file="C:\dev\izcool-secrets\.env.producao" scripts/migrate.mjs --production               # aplica
```

Confira que a primeira linha mostra o ref do `izcool-live`. No fim, o `--status` deve mostrar
`0 pending`. Se um arquivo falhar, nada daquele arquivo fica aplicado: mande a mensagem de erro e
não tente outro caminho.

**Nunca rode `npm run db:seed` em produção.** Ele cria escolas e contas de exemplo e se recusa
sozinho fora do ambiente de testes.

## 8. Primeiro envio do código (você digita o push)

Peça ao assistente: "prepare o `main` testado para produção". Ele mostra o resumo do que vai mudar e
confere o destino (`git remote -v` deve mostrar `producao` → `izcoolpass/izcool`). O assistente **não**
envia: quem envia é você, no seu terminal, na pasta `C:\dev\izcool-system`:

```bash
git push producao main
```

O comando digitado por você é a autorização. A Vercel publica sozinha em 1 a 2 minutos.

Confira: `/login` abre sem erro; um endereço inexistente mostra a página "Página não encontrada" com a
marca.

## 9. Primeiro super admin (você, no terminal)

```bash
node --env-file="C:\dev\izcool-secrets\.env.producao" scripts/create-super-admin.mjs --email=contato@izcool.com.br --name="Seu Nome" --production
```

O script pede a frase-chave, cria o acesso e mostra **uma única vez** uma senha aleatória. Entre em
`/login` e troque a senha em `/conta/senha`. Para um segundo super admin, acrescente `--additional`.

**Rede de escolas:** entre em **Redes** no menu (`/admin/redes`) e clique em "Nova rede". Informe o
nome, confira o identificador e preencha o nome e o e-mail da pessoa que vai administrar a rede: ela
recebe o convite por e-mail. Depois, ao cadastrar ou editar cada instituição, escolha a rede no campo
"Rede". Na página da rede você renomeia, vê as unidades e adiciona, remove ou reenvia o convite das
administradoras (sempre fica ao menos uma).

## 10. Recriar o ambiente de testes na Vercel (você)

O projeto de testes é novo, na Vercel da conta `izcoolpass`. Repita o §6 importando o repositório
`izcool-teste` (nome do projeto `izcool-teste`), com **Settings →
Environments → Production → Branch Tracking** = `main` (é nessa tela que se troca o branch de produção;
mudar o branch padrão no GitHub não muda a Vercel), e as variáveis do seu `.env.local` (com
`APP_ENV=test`, sem `DIRECT_DATABASE_URL`). Depois ajuste `NEXT_PUBLIC_SITE_URL` para o endereço que a
Vercel der. A documentação não diz se **Redeploy** constrói o commit antigo ou o mais novo do branch;
para ter certeza, **envie um commit novo para o `main`** e espere o deploy. Atualize a URL no Supabase `izcool-teste` (conta antiga) em **Authentication → URL
Configuration**: Site URL com o endereço novo `*.vercel.app` do projeto `izcool-teste` e Redirect URLs com `/**`. É isso que conserta o link do e-mail de
ativação no ambiente de testes.

## 11. Cadastrar o piloto

1. **Escola:** super admin → **Escolas → Nova escola**, com o e-mail real da coordenação. O convite
   vai por e-mail; a tela mostra "na fila", "enviado" ou "não entregue" (com **Reenviar**). O link
   nunca aparece para quem opera.
2. **Coordenação:** abre o e-mail, cria a senha, aceita os termos. Em **Configurações**: logo, cor,
   WhatsApp e como registrar a economia (estimada ou valor real).
3. **Alunos:** **Alunos → Importar** (baixe o modelo; confira o resumo antes de confirmar; reimportar
   o mesmo arquivo não duplica). Funcionários têm a própria tela e o próprio modelo.
4. **Acesso dos alunos:** **Códigos de ativação** gera a folha para imprimir. O aluno entra em
   `/ativar` com código, CPF e nascimento, informa o e-mail e confirma pelo link que recebe.
   Ao abrir a carteirinha pela primeira vez, ele instala o app no celular (Android: **Instalar**; iPhone:
   **Compartilhar** → **Adicionar à Tela de Início**).
5. **Fotos:** o aluno envia em **Minha foto**; a escola aprova ou recusa (com motivo) em **Fotos**.
   Sem foto aprovada não há desconto.
6. **Lojas:** coordenação → **Lojas parceiras → Convidar** (nome, e-mail, categoria). A loja recebe o
   e-mail e segue os **Primeiros passos** do painel: completar o perfil (telefone ou WhatsApp), cadastrar o
   endereço (rua, número, bairro e horários), um atendente com PIN de 4 números e a primeira oferta. Cada
   pessoa troca nome, telefone e senha em **Minha conta** (menu no pé da barra lateral).
7. **Balcão:** a loja abre **Balcão**, o atendente digita o PIN, depois o CPF ou o código da
   carteirinha, confere a foto e confirma. Treine cada atendente por 5 minutos.

## 12. Roteiro de aceite

Siga o [ACEITE.md](ACEITE.md) inteiro, em produção, e anote o resultado de cada item.

## 13. Lançar uma atualização

1. Você pede a mudança; o assistente programa e envia para **testes**.
2. Você confere no site de testes.
3. Você pede a promoção para produção; o assistente mostra o resumo e você digita o `git push producao main`.
4. Se a mudança trouxer migration nova, o assistente avisa **antes**: você roda o §7 de novo
   (o script aplica só o que falta) e só depois o código vai.

## 14. Rotina com o piloto no ar

- Todo dia: `/admin` (visão geral) e, na escola, **Fotos** e **Solicitações**.
- Dado pessoal vencido: `/admin/seguranca/retencao` (12 meses depois do fim do vínculo, D56).
- Manutenção programada: [SEGURANCA.md](SEGURANCA.md) §5.
- Os textos legais são um rascunho interno: peça revisão de um advogado antes de vender (D43).

## 15. Proteções no GitHub (você)

- **`izcool-teste`, branch `main`:** Settings → Rules → Rulesets → New branch ruleset. Marque
  **Restrict deletions**, **Block force pushes**, **Require a pull request before merging** (0
  aprovações) e **Require status checks to pass**, com os quatro checks do CI:
  `Typecheck · lint · boundaries · unit · build`, `Integration (ephemeral Supabase)`,
  `Page performance (ephemeral Supabase)` e `Secret scan · dependency audit`.
- **`izcool`, branch `main`:** só **Restrict deletions** e **Block force pushes** (a promoção é um
  envio direto). Confira também que o repositório está **Private**.
- Em **Settings → General** do `izcool-teste`, troque a **Default branch** para `main`.
- Rulesets em repositório privado exigem o GitHub Pro numa conta pessoal gratuita. Se a página
  **Rulesets** pedir upgrade, pule este passo até você decidir.

## Demonstração (demo.izcool.com.br) — configuração

Passos únicos, só seus. A demonstração (D121) usa o projeto Supabase `izcool-demo` (conta
`izcoolpass`), o repositório `izcool` e um projeto Vercel próprio, `izcool-demo`. Ela só tem dados
inventados e é recriada toda noite. Operação do dia a dia: [OPERACAO.md](OPERACAO.md), seção 11.

1. **Chaves novas.** No terminal, na pasta do projeto, rode `node scripts/gen-keys.mjs`. A saída traz
   `COOKIE_KEYS`, `COOKIE_ACTIVE_KID`, `PII_KEYS`, `PII_ACTIVE_KID`, `PII_HMAC_KEY`, `CRON_SECRET` e
   `MAINTENANCE_BYPASS_TOKEN`. **Gere um conjunto só para a demonstração: nunca reutilize o de
   produção nem o de testes.** Gere também o segredo dos botões de login: `node -e
   "console.log(require('crypto').randomBytes(32).toString('base64url'))"` (o resultado é o
   `DEMO_LOGIN_SECRET`, com 43 caracteres; o mínimo é 32). Guarde tudo no gerenciador de senhas.
2. **Supabase `izcool-demo`.** Em **Connect**, copie a URL do **Session pooler** (porta `5432`, usuário
   `postgres.<ref>`; é a que o GitHub consegue usar, porque ele não tem IPv6) e a do **Transaction
   pooler** (porta `6543`, para a Vercel). Em **Project Settings → API**, copie o **Project URL**, a
   **publishable key** e a **secret key**. O `<ref>` são as 20 letras do Project URL.
3. **Autenticação do `izcool-demo`.** Deixe o **SMTP personalizado desligado**, nenhum e-mail sai da
   demonstração. **Confirm email** pode ficar como está (o script cria as contas já confirmadas). Em
   **Authentication → URL Configuration**, **Site URL** = `https://demo.izcool.com.br` e, em **Redirect
   URLs**, só `https://demo.izcool.com.br/**`. Deixe **Allow new users to sign up** desligado e o
   schema `app` fora de **Exposed schemas** (D63).
4. **Segredos do GitHub.** No repositório `izcool`: **Settings → Secrets and variables → Actions → New
   repository secret**. Crie estes oito:

   | Segredo | Valor |
   | --- | --- |
   | `DEMO_DATABASE_URL` | URL do **Session pooler** (porta `5432`) |
   | `DEMO_SUPABASE_URL` | Project URL |
   | `DEMO_SUPABASE_SECRET_KEY` | secret key (`sb_secret_...`) |
   | `DEMO_PROJECT_REF` | o `<ref>` de 20 letras |
   | `DEMO_PII_HMAC_KEY` | o `PII_HMAC_KEY` do passo 1 |
   | `DEMO_PII_KEYS` | o `PII_KEYS` do passo 1, só o JSON (sem as aspas de fora) |
   | `DEMO_PII_ACTIVE_KID` | o `PII_ACTIVE_KID` do passo 1 |
   | `DEMO_LOGIN_SECRET` | o segredo dos botões de login |

5. **Projeto Vercel.** Em [vercel.com](https://vercel.com): **Add New → Project → Import** o
   repositório `izcool` e dê o nome `izcool-demo`. Em **Settings → Environments → Production → Branch
   Tracking**, deixe `main`. Em **Environment Variables**, marque **Production** e cadastre:

   | Variável | Valor |
   | --- | --- |
   | `APP_ENV` | `production` (exatamente assim, sem aspas) |
   | `NEXT_PUBLIC_APP_ENV` | `production` |
   | `DEMO_MODE` | `on` |
   | `DEMO_LOGIN_SECRET` | o mesmo segredo do GitHub |
   | `NEXT_PUBLIC_SITE_URL` | `https://demo.izcool.com.br` |
   | `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` | os do `izcool-demo` |
   | `DATABASE_URL` | **Transaction pooler**, porta `6543` (não cadastre `DIRECT_DATABASE_URL`) |
   | `PII_KEYS` / `PII_ACTIVE_KID` / `PII_HMAC_KEY` | **os mesmos** dos segredos `DEMO_PII_*` do GitHub |
   | `COOKIE_KEYS` / `COOKIE_ACTIVE_KID` | os do passo 1 |
   | `CRON_SECRET` / `MAINTENANCE_BYPASS_TOKEN` | os do passo 1 |
   | `TRUSTED_IP_HEADER` | `x-vercel-forwarded-for` (como na produção, §4) |

   **Não cadastre** `ADMIN_SITE_URL` (sem ele `/admin` responde 404), `RESEND_API_KEY` nem a chave do
   Sentry. As chaves `PII_*` da Vercel e as do GitHub precisam ser idênticas: o banco é montado pelo
   GitHub e lido pela Vercel.
6. **Domínio.** Na Vercel, **Settings → Domains → Add**: `demo.izcool.com.br`. Copie o registro CNAME
   que ela mostrar para o Cloudflare (**DNS → Records**), como no `app`, com a nuvem **cinza** ("DNS
   only"). Espere **Valid Configuration**.
7. **Marca do banco (uma vez, antes da primeira recriação).** No **SQL Editor** do `izcool-demo`, rode
   `comment on database postgres is 'izcool-demo';`. A marca sobrevive à recriação e o script de reset
   recusa qualquer banco que não a tenha, mesmo com os segredos certos. Nunca rode isso no `izcool-live`.
8. **Primeira recriação.** No GitHub, repositório `izcool`: **Actions → Demo reset → Run workflow** (branch
   `main`). Deve terminar verde em alguns minutos. Publique de novo o projeto `izcool-demo` na Vercel se
   você cadastrou as variáveis depois do primeiro deploy.
9. **Conferir.** Abra `https://demo.izcool.com.br/login` numa janela anônima: a faixa "Demonstração:
   dados fictícios, recriados toda noite." aparece e cada botão (aluno, coordenação, secretaria, loja,
   rede) entra sem senha. Na loja, para mostrar o balcão, abra **Balcão** e digite o PIN fixo da demonstração, **4826** (a própria tela de abrir o turno mostra o número). Na tela seguinte, o quadro **Casos para testar** preenche o CPF de cada situação (aceita, recusa, cortesia, limite, foto pendente, aniversário e primeira visita); a lista está em [OPERACAO.md](OPERACAO.md), seção 11.
