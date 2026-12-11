import { CirclePause, Link2Off, ListChecks, MessageSquareText } from "lucide-react";
import type { LinkRefusal } from "../domain/link-refusal";
import { refusalTitle } from "../domain/link-screen";
import { CounterPanel, GuideBox } from "./counter-panel";

type Closed = Extract<LinkRefusal, { reason: "link_unknown" | "store_paused" }>;

function Steps({ items }: { items: readonly string[] }) {
  return (
    <GuideBox icon={<ListChecks aria-hidden />} title="Próximos passos">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {items.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </GuideBox>
  );
}

/** D159 — the store's participation is paused: no use can be recorded, so the attendant gets what to say and what to do. */
function PausedScreen({ storeName }: { storeName: string }) {
  return (
    <CounterPanel
      icon={<CirclePause />}
      tone="warning"
      title={refusalTitle({ reason: "store_paused", storeName })}
      intro={<p>A participação de {storeName} no izcool pass está pausada. Por isso, o desconto não pode ser registrado no sistema agora.</p>}
    >
      <GuideBox icon={<MessageSquareText aria-hidden />} title="O que dizer ao cliente">
        <p>“Hoje não consigo registrar o desconto do izcool pass no sistema. Confira no app se a parceria com a nossa loja continua valendo: se não estiver, nas próximas visitas não haverá o desconto.”</p>
      </GuideBox>
      <Steps
        items={[
          "Avise o responsável da loja que o balcão está pausado.",
          "Dar ou não o desconto hoje é decisão da loja. Se der, ele não fica registrado no izcool pass.",
          "Quando a participação voltar, o balcão volta a abrir neste mesmo link.",
        ]}
      />
    </CounterPanel>
  );
}

function UnknownLinkScreen() {
  return (
    <CounterPanel
      icon={<Link2Off />}
      tone="danger"
      title={refusalTitle({ reason: "link_unknown" })}
      intro={<p>Este endereço do balcão não abre mais. O responsável da loja pode ter trocado o link, ou o endereço foi digitado errado.</p>}
    >
      <Steps
        items={[
          "Confira se o endereço foi digitado certo.",
          "Peça o link atual ao responsável da loja. Ele aparece em Atendentes, no painel da loja.",
          "No link novo, este aparelho pede o código da loja uma vez.",
        ]}
      />
    </CounterPanel>
  );
}

/** A link that does not open (D159): a rotated or unknown link, or a paused store, each with its own screen. */
export function LinkClosedScreen({ refusal }: { refusal: Closed }) {
  return refusal.reason === "store_paused" ? <PausedScreen storeName={refusal.storeName} /> : <UnknownLinkScreen />;
}
