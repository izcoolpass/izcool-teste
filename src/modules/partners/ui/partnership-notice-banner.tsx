import { Alert } from "@/shared/ui/alert";
import { ButtonLink } from "@/shared/ui/button-link";
import type { StorePartnershipNotice } from "../application/read-models";
import { partnershipNoticeLine } from "./partnership-copy";

/** D142 — the store's Painel opens with its paused parcerias and those ended in the last days. */
export function PartnershipNoticeBanner({ notices }: { notices: readonly StorePartnershipNotice[] }) {
  if (notices.length === 0) return null;
  const lines = notices.map((n) => ({ id: n.id, ...partnershipNoticeLine(n) }));
  const only = lines.length === 1 ? lines[0] : null;
  return (
    <Alert
      tone="warning"
      title={only ? only.title : `${lines.length} parcerias pausadas ou encerradas`}
      action={<ButtonLink href="/parceiro/instituicoes" size="sm" variant="secondary">Ver instituições parceiras</ButtonLink>}
    >
      {only ? (
        <p>{only.detail}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {lines.map((l) => (
            <li key={l.id}>
              <span className="font-semibold">{l.title}.</span> {l.detail}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}
