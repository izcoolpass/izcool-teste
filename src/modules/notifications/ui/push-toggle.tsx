"use client";

import { BellRing } from "lucide-react";
import { Alert } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardHeader } from "@/shared/ui/card";
import type { FormState } from "@/shared/ui/form-status";
import { usePushDevice } from "./use-push-device";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** D150 — "Avisos no celular". Asks for permission only when the person presses the button. */
export function PushToggle({ publicKey, promotionsOn, staff = false, save, remove }: { publicKey: string; promotionsOn: boolean; /** D155: staff inboxes have no promotions part. */ staff?: boolean; save: Action; remove: Action }) {
  const { support, subscribed, pending, enable, disable } = usePushDevice(publicKey, save, remove);

  return (
    <Card aria-labelledby="avisos-celular" className="flex flex-col gap-4">
      <CardHeader id="avisos-celular" title="Avisos no celular" description={staff ? "Receba no aparelho os comunicados da plataforma e os avisos importantes desta conta." : "Receba no aparelho as ofertas novas das lojas parceiras, no máximo o limite semanal da sua escola."} />
      {!staff && !promotionsOn ? (
        <Alert tone="info" title="Promoções desligadas na sua conta">
          Enquanto estiverem desligadas, as ofertas novas não chegam por aviso. Os avisos desta página continuam aparecendo aqui.
        </Alert>
      ) : null}
      {support === "unsupported" ? (
        <Alert tone="neutral" title="Este navegador não recebe avisos no celular">
          Os avisos continuam chegando nesta página. Para receber no aparelho, abra o app em um navegador atualizado.
        </Alert>
      ) : null}
      {support === "needs_install" ? (
        <Alert tone="info" title="No iPhone, instale o app na tela de início para receber avisos">
          Abra o menu de compartilhar do Safari, escolha “Adicionar à Tela de Início” e abra o app por lá.
        </Alert>
      ) : null}
      {support === "denied" ? (
        <Alert tone="warning" title="Os avisos estão bloqueados neste navegador">
          Para ligar de novo, abra as configurações do navegador, procure as permissões deste site e permita as notificações. Depois volte aqui.
        </Alert>
      ) : null}
      {support === "ready" || support === "checking" ? (
        <div>
          {subscribed ? (
            <Button variant="outline" loading={pending} onPress={disable}>
              Desativar
            </Button>
          ) : (
            <Button variant="primary" loading={pending} isDisabled={support === "checking"} onPress={enable}>
              <BellRing aria-hidden />
              Ativar avisos no celular
            </Button>
          )}
        </div>
      ) : null}
    </Card>
  );
}
