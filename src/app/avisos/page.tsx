import type { Route } from "next";
import { redirect } from "next/navigation";
import { areaOf, requireActor } from "@/modules/identity";
import { AREAS, type Area } from "@/shared/domain/access";

/** D155 — the target of every push without a link: each person lands on the inbox of the area of the active profile (not signed in: login, then back here). */
const INBOX: Record<Area, string> = {
  membro: "/carteirinha/notificacoes",
  escola: "/instituicao/notificacoes",
  rede: "/rede/notificacoes",
  parceiro: "/parceiro/notificacoes",
  admin: "/admin/notificacoes",
};

export default async function NoticesRedirect() {
  const actor = await requireActor(AREAS);
  redirect(INBOX[areaOf(actor.profile)] as Route);
}
