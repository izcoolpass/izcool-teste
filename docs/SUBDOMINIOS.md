# Endereços separados: app, admin e site (D119, D124)

O super admin tem endereço próprio. No teste: `teste.izcool.com.br` (app) e `admin-teste.izcool.com.br` (admin). Em produção: `app.izcool.com.br` e `admin.izcool.com.br`. Sem `ADMIN_SITE_URL`, tudo segue num endereço só.

## 1. Teste (faça primeiro)

1. **Cloudflare (DNS de izcool.com.br):** crie dois registros CNAME, com a nuvem cinza (somente DNS, sem proxy):
   - `teste` aponta para `cname.vercel-dns.com`
   - `admin-teste` aponta para `cname.vercel-dns.com`
2. **Vercel, projeto izcool-teste, Settings, Domains:** adicione `teste.izcool.com.br` e `admin-teste.izcool.com.br`.
3. **Vercel, Settings, Environment Variables:**
   - `NEXT_PUBLIC_SITE_URL` = `https://teste.izcool.com.br`
   - `ADMIN_SITE_URL` = `https://admin-teste.izcool.com.br`
   - Depois faça um Redeploy (as variáveis só valem em um novo deploy).
4. **Supabase izcool-teste, Authentication, URL Configuration:**
   - Site URL: `https://teste.izcool.com.br`
   - Redirect URLs: `https://teste.izcool.com.br/**` e `https://admin-teste.izcool.com.br/**`
5. **Conferir:**
   - Abra `https://admin-teste.izcool.com.br`: deve ir para `/admin` e pedir login. Entre com o super admin: você cai em `/admin`.
   - Entre com uma conta que não é super admin no admin: você cai em "Acesso negado", com o botão "Sair".
   - Abra `https://teste.izcool.com.br/admin`: deve redirecionar para o endereço do admin.
   - Entre em `https://teste.izcool.com.br/login` e depois abra o admin: a sessão do app não abre o admin (pede login de novo).
   - No admin, `/instituicao` ou `/rede` respondem 404.
   - `izcool-teste-alpha.vercel.app` continua funcionando como endereço de pré-visualização: no teste, tudo abre nele como antes.

Observação: os links dos e-mails continuam indo para o app. Depois de criar a senha, o super admin entra pelo admin. Um super admin que entra pelo app é levado ao endereço do admin e precisa entrar de novo lá.

## 2. Produção (depois que o teste estiver aprovado)

1. **Cloudflare:** CNAME `admin` aponta para `cname.vercel-dns.com` (nuvem cinza). O `app` já existe.
2. **Vercel, projeto izcool:** Domains, adicione `admin.izcool.com.br`.
3. **Vercel, Environment Variables (Production):** `ADMIN_SITE_URL` = `https://admin.izcool.com.br`. Redeploy.
4. **Supabase de produção, URL Configuration:** adicione `https://admin.izcool.com.br/**` em Redirect URLs. Mantenha a Site URL no app.
5. Recomendado: ative o **Deployment Protection** da Vercel para as pré-visualizações do projeto de produção. Elas abrem como app, sem o admin, mas não precisam ser públicas.

Em produção, `ADMIN_SITE_URL` precisa ser https e ter hostname diferente de `NEXT_PUBLIC_SITE_URL`; senão o sistema não sobe.

## 2b. Site de apresentação em `izcool.com.br` (D124)

O site (home, alunos, escolas, lojas, segurança, contato) é do mesmo projeto Vercel do app. `MARKETING_SITE_URL` liga o endereço próprio; sem ela nada muda.

**Ver o site sem endereço próprio (local, teste, pré-visualização):** abra `/site`, `/site/alunos`, `/site/escolas`, `/site/lojas`, `/site/seguranca`, `/site/contato`. Em produção sem `MARKETING_SITE_URL`, `/site` responde 404.

**Ligar em produção (ações do dono):**
1. **Vercel, projeto izcool, Domains:** adicione `izcool.com.br` e `www.izcool.com.br`.
2. **Cloudflare (DNS):** `izcool.com.br` (raiz) aponta para o que a Vercel mostrar (registro A `76.76.21.21` ou o CNAME da Vercel), `www` com CNAME para `cname.vercel-dns.com`, nuvem cinza nos dois. Hoje a raiz já aponta para a Vercel e abre o login do app: conferir se só muda o conteúdo.
3. **Vercel, Environment Variables (Production):** `MARKETING_SITE_URL` = `https://izcool.com.br`. Redeploy.
4. **Conferir:** `https://izcool.com.br` abre a home do site; `https://izcool.com.br/login` vai para `https://app.izcool.com.br/login`; `https://izcool.com.br/qualquer-coisa` mostra a página 404 do site; `https://izcool.com.br/robots.txt` permite tudo e cita o `sitemap.xml`; `https://app.izcool.com.br/` continua sendo a entrada do app; `https://app.izcool.com.br/alunos` responde 404.
5. **Contato:** o formulário usa o envio de e-mail já configurado (`RESEND_API_KEY`, `EMAIL_FROM`) e entrega em `contato@izcool.com.br`. Mande uma mensagem de teste pelo formulário e confira a caixa de entrada (a resposta vai para o e-mail digitado).
6. Opcional: cadastre `https://izcool.com.br` no Google Search Console e envie o `sitemap.xml`.

Em produção, `MARKETING_SITE_URL` precisa ser https e ter hostname diferente do app e do admin; no demo (`DEMO_MODE=on`) fica vazia.

## 3. Verificação em duas etapas do super admin (D120)

O painel do super admin pede um código do app autenticador (Google Authenticator, Microsoft Authenticator, 1Password etc.) além da senha. Vale em produção e no endereço do admin do teste (`admin-teste`). Nas pré-visualizações do teste e no ambiente local, o painel abre sem a exigência, para conferir PRs.

**Antes de usar (nos dois projetos Supabase, teste e produção):** em Authentication, Multi-Factor, confira que **TOTP** está ligado (vem ligado por padrão). Sem isso, o cadastro do app falha.

**Primeiro acesso:**
1. Entre no admin com e-mail e senha. O painel leva você para a página de ativação.
2. Clique em "Gerar QR code", escaneie no app autenticador e digite o código de 6 dígitos.
3. O sistema mostra **10 códigos de recuperação**, uma única vez. Copie ou imprima, marque "Já guardei os códigos" e continue.

**Guarde os códigos de recuperação** fora do computador (gerenciador de senhas ou papel em local seguro). O sistema guarda só um resumo criptográfico: ninguém, nem a equipe, consegue ler os códigos depois. Cada código vale uma vez. Em "Minha conta", "Gerar novos códigos de recuperação" troca todos por 10 novos (pede um código atual do app).

**Perdeu o celular:**
1. Na tela do código, clique em "Usar um código de recuperação" e digite um dos 10 códigos.
2. O app antigo é removido e os outros códigos deixam de valer. Cadastre um app novo (QR code e código) e guarde os 10 códigos novos.

**Último recurso (sem celular e sem códigos):** peça a quem tem acesso ao repositório para rodar o script, que remove o app e revoga os códigos. No próximo login o painel pede um app novo.

```
npm run admin:reset-mfa -- --email=admin@dominio.com
```

No PowerShell o `--` do `npm run` é engolido. Chame o Node direto:

```
node --env-file=.env.local scripts/reset-mfa.mjs --email=admin@dominio.com
```

Em produção o script usa as mesmas travas do `create-super-admin` (`--production`, `MIGRATE_PRODUCTION_REF`, terminal interativo e a frase de autorização digitada por quem opera).

**Limites:** 5 tentativas de código a cada 15 minutos (app, recuperação e "novos códigos" dividem o limite). Depois disso o painel pede para esperar e o sistema registra um evento crítico em "Segurança". Errar o código, usar um código de recuperação, ativar e redefinir geram auditoria e evento de segurança. Não existe botão para desativar a verificação: só o script.

**Atenção:** cadastre o app logo depois do primeiro login do admin; enquanto isso, o painel fica fechado nos endereços que exigem a verificação. Trocar a chave `PII_HMAC_KEY` invalida todos os códigos de recuperação (eles são guardados como resumo com essa chave): depois da troca, gere códigos novos em "Minha conta". Ativar, usar código de recuperação e redefinir pelo script são eventos críticos e mandam um e-mail de aviso para o próprio admin; usar código de recuperação ou o script também encerra as outras sessões da conta.
