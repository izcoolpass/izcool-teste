# Documentos do izcool pass

Mapa de onde está cada coisa. **Vivo** = atualizado a cada rodada; **base** = fonte de verdade que muda
pouco; **histórico** = registro congelado, só para consulta.

## Para começar uma sessão

| Documento | O que é | Estado |
|---|---|---|
| [ROADMAP.md](ROADMAP.md) | O que está feito, o que falta e em que ordem; lembretes do dono | Vivo |
| [DECISIONS.md](DECISIONS.md) | Cada regra de produto, numerada (D01–D154); a próxima regra nova ganha o número seguinte | Vivo |
| [../CHANGELOG.md](../CHANGELOG.md) | O que mudou em cada versão enviada à produção (D172) | Vivo |
| [BACKLOG.md](BACKLOG.md) | O que ficou para depois, com por que existe, o que trava e como validar | Vivo |
| [../CLAUDE.md](../CLAUDE.md) e [../AGENTS.md](../AGENTS.md) | Regras para quem programa (humano ou IA), produção e identidade dos commits | Base |
| [../CONTEXT.md](../CONTEXT.md) | Glossário: as palavras do produto e o sentido combinado | Base |
| [PASTAS.md](PASTAS.md) | Árvore das pastas do repositório e para que serve cada uma | Base |

## Produto e regras

| Documento | O que é | Estado |
|---|---|---|
| [PRD.md](PRD.md) | Requisitos do produto (v1.1: a situação de cada seção está no §0); quando diverge, vale DECISIONS.md | Base |
| [other-skills.md](other-skills.md) | Regras por papel (backend, banco, frontend, AppSec, qualidade) que o CLAUDE.md resume | Base |
| [design-system/](design-system/) | Manual visual (`izcool-pass-design-system.html`, o bloco `:root` manda) e o guia para IA (`DESIGN-SYSTEM-IA.md`) | Base |
| [../SPECKS/](../SPECKS/) | Auditorias e plano da reconstrução v3 (arquitetura, dados, segurança V01–V34); nomes antigos (unipass) ficaram como estavam | Histórico |

## Colocar no ar e operar

| Documento | O que é | Estado |
|---|---|---|
| [PILOTO.md](PILOTO.md) | Passo a passo para subir teste e produção: contas, migrations, primeiro super admin, redes | Vivo |
| [ACEITE.md](ACEITE.md) | Roteiro manual de aceite ponta a ponta (primeiro no teste, depois em produção) | Vivo |
| [OPERACAO.md](OPERACAO.md) | Guia para quem não programa: onde fica cada coisa, publicar e voltar versão, incidentes | Vivo |
| [LOGS.md](LOGS.md) | O que cada registro guarda, por quanto tempo, quem vê e por onde começar (D173) | Vivo |
| [SEGURANCA.md](SEGURANCA.md) | Segurança operacional: manutenção, retenção de dado pessoal, eventos | Vivo |
| [SUBDOMINIOS.md](SUBDOMINIOS.md) | Endereços separados de app, admin e site (D119, D124) | Base |

## Fora do Git

- `docs/juridico/`: rascunhos locais dos textos legais. Os textos que valem são os publicados no editor
  `/admin/seguranca/documentos`, versionados no banco.
- `login.txt`, `.env.local` e `.env.example`: ficam só na máquina do dono.
