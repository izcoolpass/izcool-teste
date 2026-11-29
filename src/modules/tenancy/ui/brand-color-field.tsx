"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { cn } from "@/shared/ui/cn";
import { TextField } from "@/shared/ui/text-field";
import { BRAND_PRESETS, brandContrast } from "../domain/settings";

const ratio = (r: number) => r.toFixed(1).replace(".", ",");

/** The contrast with white, live, always as icon + text (the server checks the same 3:1 rule). */
function ContrastStatus({ hex, org }: { hex: string; org: string }) {
  const r = brandContrast(hex);
  if (r === null) return <p className="text-label-sm text-muted-foreground">Use o formato #RRGGBB.</p>;
  const ok = r >= 3;
  return (
    <p role="status" className={cn("flex items-center gap-1.5 text-label-sm font-semibold [&_svg]:size-4", ok ? "text-approved" : "text-denied")}>
      {ok ? <CircleCheck aria-hidden /> : <CircleAlert aria-hidden />}
      {ok ? `Contraste ${ratio(r)}:1 com o branco: o nome da ${org} fica legível.` : `Contraste ${ratio(r)}:1: clara demais. O mínimo é 3:1.`}
    </p>
  );
}

/** D91 — the school color: ready-made swatches, any other color, or the hex code. */
export function BrandColorField({ value, onChange, errors, disabled, terms: t }: { value: string; onChange: (hex: string) => void; errors?: string[] | undefined; disabled?: boolean; terms: ClientTerms }) {
  return (
    <fieldset className="flex flex-col gap-3" aria-describedby="brand-color-help">
      <legend className="text-sm leading-[18px] font-medium">Cor da {t.org}</legend>
      <p id="brand-color-help" className="-mt-1 text-[13px] leading-[18px] text-muted-foreground">Pinta a faixa com o nome da {t.org} e o código do {t.student} na carteirinha.</p>
      <input type="hidden" name="brandColor" value={value} />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cores prontas">
        {BRAND_PRESETS.map((p) => {
          const selected = p.hex.toLowerCase() === value.toLowerCase();
          return (
            <button
              key={p.hex}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-label={`${p.label} (${p.hex})`}
              onClick={() => onChange(p.hex)}
              style={{ backgroundColor: p.hex }}
              className={cn(
                "size-11 rounded-full ring-1 ring-border transition-[box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed",
                selected && "ring-4 ring-focus ring-offset-2 ring-offset-card",
              )}
            />
          );
        })}
        <label className="relative grid size-11 cursor-pointer place-items-center rounded-full bg-subtle text-label-sm font-semibold ring-1 ring-border focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <span aria-hidden>+</span>
          <span className="sr-only">Outra cor</span>
          <input type="color" disabled={disabled} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 size-full cursor-pointer opacity-0" />
        </label>
      </div>
      <TextField label="Código da cor" value={value} onChange={(v) => onChange(v.trim())} isDisabled={disabled} maxLength={7} spellCheck="false" autoComplete="off" className="max-w-40" />
      <ContrastStatus hex={value} org={t.org} />
      {errors?.length ? (
        <p className="flex items-start gap-1.5 text-[13px] leading-[18px] text-denied">
          <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          {errors.join(" ")}
        </p>
      ) : null}
    </fieldset>
  );
}
