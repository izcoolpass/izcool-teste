import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { brand } from "@/shared/config/brand";
import { isDemoMode, serverEnv } from "@/shared/infrastructure/env";
import { IMPERSONATING_HEADER } from "@/shared/infrastructure/http/impersonation-cookie";
import { DemoBanner } from "@/shared/ui/demo-banner";
import { Toaster } from "@/shared/ui/toaster";
import { Analytics } from "./_shell/analytics";
import { ServiceWorker } from "./_shell/service-worker";
import { brandIconsMetadata } from "./_shell/brand-icons";
import { inter, jetbrainsMono, outfit } from "./fonts";
import "./globals.css";

/** Open Graph and Twitter image come from the file conventions in src/app (brand kit v1.3); the icons depend on the address (D131). */
export async function generateMetadata(): Promise<Metadata> {
  return {
    icons: await brandIconsMetadata(),
    metadataBase: new URL(serverEnv().NEXT_PUBLIC_SITE_URL),
    title: { default: brand.name, template: `%s · ${brand.name}` },
    description: brand.description,
    applicationName: brand.name,
    appleWebApp: {
      capable: true,
      title: brand.shortName,
      statusBarStyle: "default",
      // iPhone Pro Max (430×932 @3x): the one splash of the kit; other sizes fall back to the icon.
      startupImage: [{ url: "/icons/splash-1290x2796.png", media: "(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)" }],
    },
    openGraph: { siteName: brand.name, locale: "pt_BR", type: "website", title: brand.name, description: brand.description },
    twitter: { card: "summary_large_image", title: brand.name, description: brand.description },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8ff" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0b26" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading headers makes every render dynamic, so the per-request CSP nonce from src/proxy.ts applies.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  // D124: the marketing site is a plain public page: no app shell (demo banner, toasts, service worker, product metrics).
  const isSite = requestHeaders.get("x-surface") === "site";
  // D157: support mode records nothing in the browser (no metrics, no service worker).
  const impersonating = requestHeaders.get(IMPERSONATING_HEADER) === "1";
  return (
    <html lang="pt-BR" className={`${inter.variable} ${jetbrainsMono.variable} ${outfit.variable}`}>
      <head>
        {/* React Aria reads this to nonce the <style> it injects (enforced CSP, V07). */}
        <meta name="csp-nonce" nonce={nonce} />
      </head>
      <body className="min-h-dvh">
        {!isSite && isDemoMode() ? <DemoBanner /> : null}
        {children}
        {isSite ? null : (
          <>
            <Toaster />
            {impersonating ? null : (
              <>
                <ServiceWorker />
                <Analytics />
              </>
            )}
          </>
        )}
      </body>
    </html>
  );
}
