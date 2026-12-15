import { CalendarDays, Cake, Footprints, HeartHandshake, Hourglass, Infinity as InfinityIcon, Package, Tag, TrendingUp, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "./badge";

/** One icon per offer type, the same on the store's form, the cards and the counter. */
export const OFFER_TYPE_ICON: Readonly<Record<string, ReactNode>> = {
  permanente: <InfinityIcon aria-hidden />, relampago: <Zap aria-hidden />, aniversario: <Cake aria-hidden />, primeira_visita: <Footprints aria-hidden />, evento: <CalendarDays aria-hidden />,
  estoque_limitado: <Package aria-hidden />, reconquista: <HeartHandshake aria-hidden />, horario_morto: <Hourglass aria-hidden />, progressiva: <TrendingUp aria-hidden />,
};

export function OfferTypeTag({ type, label }: { type: string; label: string }) {
  return <Badge tone={type === "permanente" ? "neutral" : "info"} icon={OFFER_TYPE_ICON[type] ?? <Tag aria-hidden />}>{label}</Badge>;
}
