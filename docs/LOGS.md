# Registros do sistema: o que cada um guarda e onde olhar

Vale desde a D173 (16/12/2026). Revisar uma vez por ano e quando entrar um serviço novo.

## Por onde começar

1. **Uma pessoa mandou o código do erro.** Admin → Segurança → campo "Código do erro". O evento mostra quando, quem e
   onde. Em "Detalhes técnicos", `trace` é o código daquela requisição.
2. **Quero os detalhes técnicos.** No Sentry, em Logs, busque o código do erro ou o `trace`. O `trace` também acha o erro em
   Issues e as outras linhas da mesma requisição.
3. **Quero saber quem mudou o quê.** Admin → Auditoria.
4. **Algo automático não aconteceu** (e-mail, aviso, limpeza). Admin → Sistema.

## O que cada um guarda

| Onde | O que guarda | Por quanto tempo | Quem vê |
| --- | --- | --- | --- |
| Admin → Auditoria | Quem mudou o quê, com motivo. Não pode ser alterada sem aparecer | 5 anos ou mais | Super admin |
| Admin → Segurança | Erros do servidor, logins recusados, bloqueios, tarefas que falharam | 90 dias | Super admin |
| Admin → Sistema | Versão, última vez que cada tarefa diária deu certo, fila de e-mails | Só a situação atual | Super admin |
| Admin → Estatísticas → Métricas e quem vê | Totais por dia, sem dado pessoal, e o que cada perfil pode ver (D174) | 5 anos | Super admin |
| Sentry (Issues e Logs) | Erros com detalhes técnicos; avisos e erros do servidor | 30 dias no plano gratuito | Dono da conta |
| Vercel → Logs | Todas as linhas do servidor | 1 hora no plano Hobby | Dono da conta |
| PostHog | Uso do produto, anônimo: páginas e eventos de uma lista fechada | 1 ano no plano gratuito | Dono da conta |
| UptimeRobot | Se o site e as tarefas diárias respondem | 3 meses no plano gratuito | Dono da conta |
| Cloudflare | Nada sobre visitas: só DNS, e-mail de contato e os backups no R2 | — | Dono da conta |

Prazos dos serviços conferidos nas páginas deles em 16/12/2026. O Sentry guarda os dados nos Estados Unidos.

## O que nunca entra num registro

CPF, e-mail, telefone, senha, PIN, códigos de verificação, fotos, o corpo do pedido e o que vem depois de `?` no endereço.
O filtro roda antes de gravar e de novo antes de enviar ao Sentry.

**Limite conhecido:** o filtro reconhece formatos, não nomes próprios. Por isso nunca registre texto digitado por uma pessoa.

## Avisos que chegam sozinhos

**Resend, Sentry e UptimeRobot estão ligados só na produção.** No site de testes nenhum destes avisos sai: em Sistema, os
e-mails de aviso aparecem como não entregues, e os eventos não têm `trace`. É o esperado.

- **E-mail (`ALERT_EMAIL_TO`):** erro novo do servidor, evento crítico, erro enviado por um usuário e tarefa diária que falhou.
  No máximo um por tipo por hora.
- **UptimeRobot:** site fora do ar (`/api/health`) e tarefa diária sem dar certo há mais de 26 horas (`/api/health/jobs`).

## Configurar uma vez (dono)

1. **UptimeRobot → Add new monitor → HTTP(s):** `https://app.izcool.com.br/api/health/jobs`, a cada 5 minutos, com o seu e-mail.
   Crie só depois que esta versão estiver na produção.
2. **Sentry no site de testes (opcional):** para ver os erros antes da produção, na Vercel, projeto `izcool-teste` → Settings → Environment Variables, crie `SENTRY_DSN` e
   `NEXT_PUBLIC_SENTRY_DSN` com o mesmo valor da produção, e `NEXT_PUBLIC_APP_ENV` = `test`. Publique de novo. Os erros do teste
   chegam marcados como `test`.
3. **Sentry, projeto `izcool` (vazio):** nunca recebeu nada; pode ser apagado. O projeto em uso é o `izcool-m7`.
