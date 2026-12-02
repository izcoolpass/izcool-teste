import { AlertTriangle, BellOff, BellRing, CheckCheck, Eye, MailOpen, MousePointerClick, Send, Smartphone, Trash2, Users } from "lucide-react";
import { periodPhrase, type NetworkPeriod } from "@/modules/tenancy";
import { Card, CardHeader } from "@/shared/ui/card";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import { StatCard, StatGrid } from "@/shared/ui/stats";
import { pushRates, type PushData, type PushDevices } from "../domain/push";

const pct = (ratio: number | null) => (ratio === null ? "—" : formatPercent(ratio));

function Devices({ devices }: { devices: PushDevices }) {
  return (
    <StatGrid>
      <StatCard label="Aparelhos ativos" value={formatInteger(devices.devices)} icon={<Smartphone />} hint="agora" />
      <StatCard label="Contas com aparelho" value={formatInteger(devices.accountsWithDevice)} icon={<Users />} hint={`${pct(devices.activeAccounts > 0 ? devices.accountsWithDevice / devices.activeAccounts : null)} das ${formatInteger(devices.activeAccounts)} contas ativas`} />
      <StatCard label="Promoções desligadas" value={formatInteger(devices.promotionsOff)} icon={<BellOff />} hint="contas · agora" />
    </StatGrid>
  );
}

function Counters({ push, store }: { push: PushData; store: boolean }) {
  const t = push.totals;
  const r = pushRates(t);
  return (
    <>
      <StatGrid>
        <StatCard label="Envios" value={formatInteger(t.sends)} icon={<Send />} hint={store ? undefined : `${formatInteger(t.recipients)} contas · ${formatInteger(t.pushQueued)} push na fila`} />
        <StatCard label="Entregues" value={formatInteger(t.delivered)} icon={<CheckCheck />} hint={`${pct(r.delivered)} dos ${formatInteger(t.devicesTargeted)} aparelhos alvo`} />
        <StatCard label="Exibidos (aproximado)" value={formatInteger(t.displayed)} icon={<Eye />} hint={`${pct(r.displayed)} dos entregues`} />
        <StatCard label="Clicados (aproximado)" value={formatInteger(t.clicked)} icon={<MousePointerClick />} hint={`${pct(r.clicked)} dos entregues`} />
      </StatGrid>
      {store ? null : (
        <StatGrid>
          <StatCard label="Fora do push pelo teto" value={formatInteger(t.skippedCap)} icon={<BellRing />} hint="receberam só na caixa" />
          <StatCard label="Falhas" value={formatInteger(t.failed)} icon={<AlertTriangle />} hint="entregas que não saíram" />
          <StatCard label="Aparelhos removidos" value={formatInteger(t.removed)} icon={<Trash2 />} hint="inscrição expirada" />
          <StatCard label="Lidos na caixa" value={formatInteger(t.readInInbox)} icon={<MailOpen />} hint={`${pct(r.read)} das contas`} />
        </StatGrid>
      )}
    </>
  );
}

function Sources({ push, store }: { push: PushData; store: boolean }) {
  return (
    <Card>
      {/* Below sm the accounts and displayed columns hide: their totals are in the cards above. */}
      <CardHeader id="push-por-tipo" title="Por tipo de envio" />
      <div className="overflow-x-auto">
        <table aria-labelledby="push-por-tipo" className="w-full text-label-md sm:text-body-md">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-2 sm:pr-3 font-medium">Tipo</th>
              <th scope="col" className="px-1.5 py-2 sm:px-3 text-right font-medium">Envios</th>
              {store ? null : <th scope="col" className="hidden px-1.5 py-2 text-right font-medium sm:table-cell sm:px-3">Contas</th>}
              <th scope="col" className="px-1.5 py-2 sm:px-3 text-right font-medium">Entregues</th>
              <th scope="col" className="hidden px-1.5 py-2 text-right font-medium sm:table-cell sm:px-3">Exibidos</th>
              <th scope="col" className="py-2 pl-1.5 sm:pl-3 text-right font-medium">Clicados</th>
            </tr>
          </thead>
          <tbody>
            {push.sources.map((s) => (
              <tr key={s.source} className="border-t border-border">
                <th scope="row" className="py-2 pr-2 sm:pr-3 text-left font-semibold">{s.label}</th>
                <td className="tabular px-1.5 py-2 sm:px-3 text-right">{formatInteger(s.sends)}</td>
                {store ? null : <td className="tabular hidden px-1.5 py-2 text-right sm:table-cell sm:px-3">{formatInteger(s.recipients)}</td>}
                <td className="tabular px-1.5 py-2 sm:px-3 text-right">{formatInteger(s.delivered)}</td>
                <td className="tabular hidden px-1.5 py-2 text-right sm:table-cell sm:px-3">{formatInteger(s.displayed)}</td>
                <td className="tabular py-2 pl-1.5 sm:pl-3 text-right">{formatInteger(s.clicked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function TopSchools({ rows }: { rows: PushData["topSchools"] }) {
  return (
    <Card>
      <CardHeader title="Instituições com mais push entregue" />
      {rows.length === 0 ? (
        <p className="text-body-md text-muted-foreground">Nenhum envio de instituição no período.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id} className="flex items-baseline justify-between gap-3 text-body-md">
              <span className="min-w-0 font-semibold">{r.name}</span>
              <span className="tabular shrink-0 text-muted-foreground">{formatInteger(r.sends)} envios · {formatInteger(r.delivered)} entregues · {formatInteger(r.clicked)} cliques</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** D155. `kind` "loja" is the reach of a store's offers; "escola" and "admin" add the devices, the cap and the inbox. */
export function PushBlock({ push, period, kind }: { push: PushData; period: NetworkPeriod; kind: "admin" | "escola" | "loja" }) {
  const store = kind === "loja";
  return (
    <section aria-labelledby="stats-push" className="flex flex-col gap-3">
      <h2 id="stats-push" className="text-title-md">{store ? "Alcance das ofertas no celular" : "Push e avisos"} ({periodPhrase(period)})</h2>
      {push.devices ? <Devices devices={push.devices} /> : null}
      <Counters push={push} store={store} />
      <Sources push={push} store={store} />
      {kind === "admin" && push.topSchools.length > 0 ? <TopSchools rows={push.topSchools} /> : null}
    </section>
  );
}
