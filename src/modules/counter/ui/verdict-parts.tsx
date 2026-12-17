import { CircleCheck, ShieldAlert, UserRound } from "lucide-react";
import { useId, type ReactNode } from "react";
import { clientTerms } from "@/shared/domain/client-terms";
import { formatBrl } from "@/shared/domain/money";
import { Badge } from "@/shared/ui/badge";
import { cn } from "@/shared/ui/cn";
import type { LookupCardView } from "../application/counter";
import { denyText, type DenyText } from "../domain/messages";
import type { DenyDetail } from "../domain/verdict";

type Tone = "green" | "red";

/**
 * The colour is the instant signal (§5.5, D68): the screen is saturated green or red before any word
 * is read, the same in both themes. The verdict band sits on the colour (noite text on menta, 8.9:1;
 * white text on red #db1714, 5.1:1); the content sits on a light sheet inset inside the colour, so the verdict colour
 * frames it on both sides and the bottom and body text is never set straight on a saturated colour
 * (D108). `surface-light` pins the ink and the white panels.
 */
export function VerdictBackdrop({ tone, band, children }: { tone: Tone; band: ReactNode; children: ReactNode }) {
  return (
    <section className={cn("surface-light flex flex-1 flex-col", tone === "green" ? "bg-approved-fill" : "bg-denied-fill")}>
      <div className={cn("mx-auto w-full max-w-6xl px-4 py-3 sm:py-5 lg:py-6", tone === "green" ? "text-night" : "text-white")}>{band}</div>
      <div className="mx-2 mb-2 flex flex-1 justify-center rounded-sheet bg-subtle p-3 sm:mx-4 sm:mb-4 sm:p-4">
        <div className="flex w-full max-w-6xl flex-col gap-4">{children}</div>
      </div>
    </section>
  );
}

/** Who on the left (as wide as its photo) and what the attendant does on the right, on a desktop. */
export function VerdictColumns({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[auto_1fr] lg:items-start lg:gap-6">{children}</div>;
}

/**
 * The card result's layout. Phone: band, who (photo beside the identity), what to do. Desktop: who on
 * the left and what the attendant does on the right.
 */
export function VerdictSplit({ tone, verdict, who, actions }: { tone: Tone; verdict: ReactNode; who: ReactNode; actions: ReactNode }) {
  return (
    <VerdictBackdrop tone={tone} band={verdict}>
      <VerdictColumns>
        {who}
        {actions}
      </VerdictColumns>
    </VerdictBackdrop>
  );
}

/** The "who is this" card: ringed in the verdict tone, never faded; the face stays comparable. */
export function WhoCard({ refused, children }: { refused: boolean; children: ReactNode }) {
  return (
    <div className={cn("flex items-start gap-4 rounded-sheet bg-card p-4 text-foreground ring-2 lg:flex-col lg:items-center lg:gap-5", refused ? "ring-denied" : "ring-approved")}>
      {children}
    </div>
  );
}

/** The "what to do" card, on a light surface, ringed in the verdict tone. Its heading is screen-reader only on a phone. */
export function ActionCard({ tone, title, children }: { tone: Tone; title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-4 rounded-sheet bg-card p-4 text-foreground ring-2", tone === "green" ? "ring-approved" : "ring-denied")}>
      <h2 id={id} className="sr-only text-title-md lg:not-sr-only">{title}</h2>
      {children}
    </section>
  );
}

/**
 * The photo, the only check of who is at the counter (§5.3). D107: about half the phone's width, and
 * half the window's height on a desktop. Never smaller than that, and never faded.
 */
export function CardPhoto({ url, name }: { url: string | null; name: string }) {
  return (
    <div className="aspect-4/5 w-44 shrink-0 overflow-hidden rounded-sheet bg-muted ring-2 ring-border-strong sm:w-56 lg:h-[50dvh] lg:w-auto lg:min-w-0">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, short-lived, checked per request; never cached by the optimizer
        <img src={url} alt={`Foto de ${name}`} className="size-full object-cover" />
      ) : (
        <span className="grid size-full place-items-center text-subtle-foreground">
          <UserRound aria-hidden className="size-16" />
          <span className="sr-only">Sem foto</span>
        </span>
      )}
    </div>
  );
}

/** D143: "Aluno"/"Funcionário" in a school, "Colaborador" in a company. */
function kindLabel(card: LookupCardView): string {
  const t = clientTerms(card.clientKind);
  return card.kind === "student" ? t.Student : card.kind === "employee" ? t.Employee : "Dependente";
}
const day = (iso: string) => iso.split("-").reverse().join("/");
const ordinal = (n: number) => `${n}ª visita`;

/**
 * Name, kind and school, the code (never the CPF), the birth date as a second check, and which visit
 * this is. `level` 2 when the band above already holds the page's `<h1>`.
 */
export function CardIdentity({ card, refused, level = 1 }: { card: LookupCardView; refused: boolean; level?: 1 | 2 }) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <div className="min-w-0 flex-1 lg:text-center">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 lg:justify-center">
        <Heading className="text-title-md font-extrabold tracking-tight break-words sm:text-headline-md">{card.name}</Heading>
        <Badge tone={refused ? "danger" : "success"}>{refused ? "Recusado" : "Credencial válida"}</Badge>
      </div>
      <p className="mt-1 text-body-md text-subtle-foreground">{kindLabel(card)} · {card.schoolName}</p>
      <p className="tabular text-body-md font-semibold">{card.code}</p>
      <p className="tabular text-body-md text-subtle-foreground">Nasc. {day(card.birthDate)}</p>
      <p className="mt-1 text-label-md text-subtle-foreground">
        {ordinal(card.visitNumber)}
        {card.lastVisitAt ? ` · última em ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: card.timeZone }).format(new Date(card.lastVisitAt))}` : ""}
      </p>
    </div>
  );
}

/** The verdict band's content: icon, big title and a one-line reason, centred on the colour. */
function Band({ icon, title, hint, heading, children }: { icon: ReactNode; title: string; hint?: string; heading: boolean; children?: ReactNode }) {
  const Title = heading ? "h1" : "p";
  return (
    <div className="flex items-center gap-3 lg:justify-center lg:text-center">
      <span aria-hidden className="shrink-0 [&_svg]:size-10 lg:[&_svg]:size-12">{icon}</span>
      <div className="min-w-0">
        <Title className="text-headline-md font-extrabold">{title}</Title>
        {hint ? <p className="text-body-lg">{hint}</p> : null}
        {children}
      </div>
    </div>
  );
}

/** The green band, built like the red one: icon, text and a status role (colour is never the only signal). */
export function Approval({ title = "Pode conceder o desconto", hint, heading = false }: { title?: string; hint?: string; heading?: boolean }) {
  return (
    <div role="status">
      <Band icon={<CircleCheck />} title={title} {...(hint ? { hint } : {})} heading={heading} />
    </div>
  );
}

/**
 * A refusal band: the reason first and plain, never accusing the person in front of the line.
 * `heading` makes the reason the page's one `<h1>`.
 */
export function Refusal({ reason, nextAt, detail, timeZone, extra, heading = false, text: override }: { reason: Parameters<typeof denyText>[0]; nextAt?: string | null; detail?: DenyDetail | null; timeZone?: string; extra?: ReactNode; heading?: boolean; text?: DenyText }) {
  const text = override ?? denyText(reason, { nextAt: nextAt ? new Date(nextAt) : null, ...(timeZone ? { timeZone } : {}), ...(detail ? { detail } : {}) });
  return (
    <div role="alert">
      <Band icon={<ShieldAlert />} title={text.title} hint={text.hint} heading={heading}>{extra}</Band>
    </div>
  );
}

export const savedText = (cents: number, mode: "estimated" | "real") => (cents === 0 ? "Uso registrado, sem valor de economia" : `Economia ${mode === "estimated" ? "estimada" : "real"}: ${formatBrl(cents)}`);
