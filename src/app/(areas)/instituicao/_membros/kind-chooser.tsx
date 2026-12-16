import { Briefcase, GraduationCap } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { BackLink, PageHeader } from "@/shared/ui/navigation";
import { MEMBERS_HREF, membersTitle } from "./copy";

const TILE = "flex min-h-11 items-center gap-3 rounded-card bg-card p-5 text-foreground no-underline ring-1 ring-card-ring transition-shadow hover:shadow-md [&_svg]:size-6 [&_svg]:text-brand-text";

/** A school registers two kinds with different fields and spreadsheets, so it picks one first. */
export function KindChooser({ title, base, terms: t }: { title: string; base: string; terms: ClientTerms }) {
  return (
    <div className="flex flex-col gap-6">
      <BackLink href={MEMBERS_HREF}>{membersTitle(t)}</BackLink>
      <PageHeader title={title} description="Escolha o tipo: cada um tem os seus próprios campos." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href={`${base}?tipo=student` as Route} className={TILE}><GraduationCap aria-hidden /><span className="font-semibold">{t.Students}</span></Link>
        <Link href={`${base}?tipo=employee` as Route} className={TILE}><Briefcase aria-hidden /><span className="font-semibold">{t.Employees}</span></Link>
      </div>
    </div>
  );
}
