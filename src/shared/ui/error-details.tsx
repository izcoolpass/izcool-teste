import { APP_VERSION } from "@/shared/config/version";
import type { ErrorCode, FieldErrors } from "@/shared/kernel/errors";
import { SendErrorButton } from "./send-error-button";

/** What each error code means for a person and what to try, in plain pt-BR. The code itself is the stable contract (errors.ts). */
const EXPLAIN: Record<ErrorCode, { what: string; todo: string }> = {
  VALIDATION_FAILED: { what: "O sistema recusou algum dado que você informou.", todo: "Confira os campos, corrija o que estiver errado e envie de novo." },
  UNAUTHENTICATED: { what: "O sistema não conseguiu confirmar quem você é: a sessão terminou (por tempo ou porque você entrou em outro aparelho) ou o e-mail e a senha não conferem.", todo: "Entre de novo, conferindo o e-mail e a senha. O que você digitou antes pode não ter sido salvo." },
  FORBIDDEN: { what: "O perfil que você está usando não tem permissão para esta ação.", todo: "Se você tem mais de um perfil, troque de perfil no menu e tente de novo. Se não, fale com quem administra o seu acesso." },
  NOT_FOUND: { what: "O registro não existe mais ou não pertence ao seu perfil.", todo: "Volte para a lista e abra o registro de novo. Se ele deveria existir, fale com quem administra o seu acesso." },
  CONFLICT: { what: "Outra pessoa pode ter alterado ou criado o mesmo registro enquanto você mexia.", todo: "Atualize a página para ver a versão mais nova e refaça a mudança." },
  RATE_LIMITED: { what: "Há um limite de tentativas por tempo, para proteger as contas.", todo: "Aguarde alguns minutos antes de tentar de novo." },
  PRECONDITION_FAILED: { what: "Uma regra do sistema impede a ação no estado atual do registro, por exemplo o limite do plano, a situação do cadastro ou uma etapa anterior pendente.", todo: "Leia a mensagem acima e resolva o que ela pede antes de tentar de novo." },
  UNAVAILABLE: { what: "Um serviço de apoio (banco de dados, e-mail ou armazenamento) não respondeu.", todo: "Seus dados não foram alterados. Tente de novo em alguns instantes." },
  INTERNAL: { what: "Aconteceu um erro inesperado do nosso lado.", todo: "Seus dados não foram alterados. Tente de novo; se continuar, envie o erro ao suporte pelo botão abaixo." },
};

/** The person solves these alone (fix a field, sign in, wait): no report to support. */
const SELF_SERVICE: ReadonlySet<ErrorCode> = new Set(["VALIDATION_FAILED", "UNAUTHENTICATED", "RATE_LIMITED"]);

/** The body of an error's "Mais informações": what happened, what to try, the field problems and the codes support asks for. */
export function ErrorExplanation({ code = "INTERNAL", fields, digest, title = "Erro ao abrir a página" }: { code?: ErrorCode; fields?: FieldErrors | undefined; digest?: string | undefined; /** What the screen said, for the report to support (D164). */ title?: string }) {
  const { what, todo } = EXPLAIN[code];
  const problems = [...new Set(Object.values(fields ?? {}).flat())];
  return (
    <>
      <div className="flex flex-col gap-0.5">
        <p className="font-semibold">O que aconteceu</p>
        <p>{what}</p>
      </div>
      <div className="flex flex-col gap-0.5">
        <p className="font-semibold">O que fazer</p>
        <p>{todo}</p>
      </div>
      {problems.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <p className="font-semibold">O que o sistema apontou</p>
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="tabular text-label-sm">
        Código do erro: {code}
        {digest ? ` · Código para o suporte: ${digest}` : ""}
        {` · Versão ${APP_VERSION}`}
      </p>
      {SELF_SERVICE.has(code) ? null : <SendErrorButton code={code} title={title} digest={digest} />}
    </>
  );
}
