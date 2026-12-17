import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PendingInvitations } from "@/modules/tenancy/ui/pending-invitations";

const action = async () => null;
const row = { id: "i1", accountId: "a1", fullName: "Ana Souza", email: "ana@escola.com.br", expiresAt: "2026-12-20T15:00:00.000Z", expired: false };
const render = (invitations: (typeof row)[]) => renderToStaticMarkup(<PendingInvitations scope="network" scopeId="n1" invitations={invitations} resend={action} cancel={action} />);

describe("D175 pending invitations list", () => {
  it("nothing pending renders nothing", () => {
    expect(render([])).toBe("");
  });

  it("a live invitation: the last day and both buttons", () => {
    const html = render([row]);
    expect(html).toContain("Ana Souza");
    expect(html).toContain("ana@escola.com.br");
    expect(html).toContain("Aguardando aceite até 20/12");
    expect(html).toContain("Reenviar convite");
    expect(html).toContain("Cancelar convite");
  });

  it("an expired invitation says so and can still be resent or cancelled", () => {
    const html = render([{ ...row, expired: true }]);
    expect(html).toContain("Convite vencido");
    expect(html).not.toContain("Aguardando aceite");
    expect(html).toContain("Reenviar convite");
  });
});
