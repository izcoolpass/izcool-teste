import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireActor } from "@/modules/identity";
import {
  COPY_PAGES, DEFAULT_COPY, IMAGE_META, PAGE_FIELDS, PAGE_TITLE, SITE_IMAGE_MAX_BYTES, absoluteUrl, fieldMeta, imageUrl, readSiteForAdmin, siteActor, siteDeps, siteOrigin,
  type SiteKey, type SiteRow,
} from "@/modules/site";
import { Alert } from "@/shared/ui/alert";
import { buttonVariants } from "@/shared/ui/button-variants";
import { formatDateTimeShort } from "@/shared/ui/format";
import { LinkTabs } from "@/shared/ui/link-tabs";
import { PageHeader } from "@/shared/ui/navigation";
import { BrandIcons } from "./_icons";
import { ImageCard } from "./_components/image-card";
import { SectionForm, type SectionField } from "./_components/section-form";

export const metadata: Metadata = { title: "Site e marca" };

const MAX_MB = SITE_IMAGE_MAX_BYTES / (1024 * 1024);

const fieldsOf = (keys: readonly SiteKey[], row: SiteRow): SectionField[] =>
  keys.map((key) => ({ key, ...fieldMeta(key), value: row.content[key] ?? DEFAULT_COPY[key] }));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-card border border-border bg-card">
      <summary className="flex min-h-11 cursor-pointer items-center px-5 py-3 text-title-md marker:hidden">{title}</summary>
      <div className="flex flex-col gap-5 border-t border-border p-5">{children}</div>
    </details>
  );
}

function SiteTabs({ active }: { active: "pagina" | "icones" }) {
  return <LinkTabs label="Site e marca" active={active} tabs={[{ id: "pagina", label: "Página do site", href: "/admin/site" }, { id: "icones", label: "Ícones", href: "/admin/site?aba=icones" }]} />;
}

/** D130 — the marketing site's text and images, one section per page. Super admin only. */
export default async function SiteSettingsPage({ searchParams }: PageProps<"/admin/site">) {
  const actor = siteActor(await requireActor("admin"));
  if ((await searchParams).aba === "icones") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Site e marca" />
        <SiteTabs active="icones" />
        <BrandIcons />
      </div>
    );
  }
  const result = await readSiteForAdmin(siteDeps(), actor);
  const { origin, base } = siteOrigin();
  const header = (
    <>
    <PageHeader
      title="Site e marca"
      description="Os textos e as imagens principais do site izcool.com.br. Campo em branco volta ao texto original. A mudança aparece no site assim que você salva."
      actions={
        <a href={absoluteUrl(origin, "/", base)} className={buttonVariants({ variant: "secondary" })} target="_blank" rel="noopener noreferrer">
          <ExternalLink aria-hidden />
          Ver o site
        </a>
      }
    />
    <SiteTabs active="pagina" />
    </>
  );
  if (!result.success) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger" title="Só o super admin vê esta tela">{result.error.message}</Alert>
      </div>
    );
  }
  const row = result.data;
  return (
    <div className="flex flex-col gap-6">
      {header}
      {row.updatedAt ? <p className="text-body-md text-muted-foreground">Última alteração em {formatDateTimeShort(row.updatedAt)}.</p> : null}
      <div className="flex flex-col gap-3">
        {COPY_PAGES.map((page) => {
          const image = row.images[page];
          const meta = IMAGE_META[page];
          return (
            <Section key={page} title={PAGE_TITLE[page]}>
              <SectionForm revision={row.revision} fields={fieldsOf(PAGE_FIELDS.map((f) => `${page}.${f}` as SiteKey), row)} />
              <ImageCard imageKey={page} label={meta.label} hint={meta.hint} needsAlt maxMb={MAX_MB} current={image ? { src: imageUrl(image.file), alt: image.alt ?? "" } : null} />
            </Section>
          );
        })}
        <Section title="Rodapé e contato">
          <SectionForm revision={row.revision} fields={fieldsOf(["footer.tagline", "contact.email", "contact.whatsapp"], row)} />
        </Section>
        <Section title="Imagem de compartilhamento">
          <ImageCard imageKey="og" label={IMAGE_META.og.label} hint={IMAGE_META.og.hint} needsAlt={false} maxMb={MAX_MB} current={row.images.og ? { src: imageUrl(row.images.og.file), alt: "" } : null} />
        </Section>
      </div>
    </div>
  );
}
