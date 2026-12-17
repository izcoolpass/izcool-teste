import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ALL_NOTICES_ON } from "@/modules/tenancy/domain/network-notice-prefs";
import { NetworkNoticePrefsCard } from "@/modules/tenancy/ui/network-notice-prefs-card";
import { AdminsCell, MembersCell, ProblemsCell } from "@/modules/tenancy/ui/network-overview-cells";

describe("the list of networks (D181)", () => {
  it("shows two e-mails and +N for the others, and the pending invites", () => {
    const html = renderToStaticMarkup(<AdminsCell emails={["a@rede.com.br", "b@rede.com.br", "c@rede.com.br", "d@rede.com.br"]} pendingInvites={2} />);
    expect(html).toContain("a@rede.com.br");
    expect(html).toContain("b@rede.com.br");
    expect(html).not.toContain("c@rede.com.br");
    expect(html).toContain("+2");
    expect(html).toContain("2 convites pendentes");
    expect(html).not.toContain("Sem administrador");
    expect(html).toContain("break-all");
  });

  it("warns when nobody administers, and still counts a pending invite", () => {
    expect(renderToStaticMarkup(<AdminsCell emails={[]} pendingInvites={0} />)).toContain("Sem administrador");
    const waiting = renderToStaticMarkup(<AdminsCell emails={[]} pendingInvites={1} />);
    expect(waiting).toContain("Sem administrador");
    expect(waiting).toContain("1 convite pendente");
  });

  it("writes cards against the limit and the units with a problem as text", () => {
    expect(renderToStaticMarkup(<MembersCell members={460} memberLimit={500} />)).toContain("460 de 500");
    expect(renderToStaticMarkup(<ProblemsCell units={0} />)).toContain("Nenhuma");
    expect(renderToStaticMarkup(<ProblemsCell units={3} />)).toContain("3 unidades");
    expect(renderToStaticMarkup(<ProblemsCell units={1} />)).toContain("1 unidade");
  });
});

describe("the notices card of the network area (D181)", () => {
  it("offers the three switches, the save button and the fixed sentence", () => {
    const html = renderToStaticMarkup(<NetworkNoticePrefsCard prefs={{ ...ALL_NOTICES_ON, capacity: false }} action={async () => null} />);
    expect(html).toContain("O que você quer receber");
    expect(html).toContain("Instituição pausada, reativada ou encerrada");
    expect(html).toContain("Limite de membros perto do fim");
    expect(html).toContain("Resumo do mês");
    expect(html).toContain("Salvar");
    expect(html).toContain("Comunicados da plataforma e avisos de segurança chegam sempre.");
    expect(html).toMatch(/name="capacity"[^>]*value="false"|value="false"[^>]*name="capacity"/);
  });
});
