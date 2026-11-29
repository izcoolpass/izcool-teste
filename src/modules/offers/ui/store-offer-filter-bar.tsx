"use client";

import { LoaderCircle, Search } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { SelectField, type SelectOption } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import { OFFER_STATUS_FILTER_LABEL, OFFER_STATUS_FILTERS, type StoreOfferFilters } from "../domain/store-filter";

const TYPING_DELAY_MS = 350;
const STATUS_OPTIONS: SelectOption[] = [{ value: "", label: "Todas" }, ...OFFER_STATUS_FILTERS.map((value) => ({ value, label: OFFER_STATUS_FILTER_LABEL[value] }))];

const serialize = (f: StoreOfferFilters) => JSON.stringify([f.q.trim(), f.status, f.school]);

/**
 * Filters of the store's offers, kept in the URL (`q`, `status`, `escola`). Changing one is a soft
 * navigation; without JavaScript the form still works as a plain GET.
 */
export function StoreOfferFilterBar({ initial, schools }: { initial: StoreOfferFilters; schools: readonly SelectOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Back/forward changes the URL under the inputs: adopt it when it differs from what is typed.
  const [syncedKey, setSyncedKey] = useState(() => serialize(initial));
  if (serialize(initial) !== syncedKey) {
    setSyncedKey(serialize(initial));
    if (serialize(values) !== serialize(initial)) setValues(initial);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(next: StoreOfferFilters) {
    clearTimeout(timer.current);
    startTransition(() => {
      const params = new URLSearchParams();
      if (next.q.trim()) params.set("q", next.q.trim());
      if (next.status) params.set("status", next.status);
      if (next.school) params.set("escola", next.school);
      const search = params.toString();
      router.replace((search ? `${pathname}?${search}` : pathname) as Route, { scroll: false });
    });
  }

  function change(patch: Partial<StoreOfferFilters>, delayed = false) {
    const next = { ...values, ...patch };
    setValues(next);
    clearTimeout(timer.current);
    if (delayed) timer.current = setTimeout(() => apply(next), TYPING_DELAY_MS);
    else apply(next);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    apply(values);
  }

  return (
    <form method="get" role="search" onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <TextField name="q" label="Buscar pelo título" value={values.q} onChange={(q) => change({ q }, true)} leadingIcon={<Search />} className="min-w-56 flex-1" />
      <SelectField name="status" label="Situação" value={values.status} onChange={(status) => change({ status: status as StoreOfferFilters["status"] })} options={STATUS_OPTIONS} className="w-56" />
      {schools.length > 1 ? (
        <SelectField name="escola" label="Instituição" value={values.school} onChange={(school) => change({ school })} options={[{ value: "", label: "Todas" }, ...schools]} className="w-56" />
      ) : null}
      <p aria-live="polite" className="flex h-11 items-center gap-1.5 text-sm text-muted-foreground">
        {pending ? (
          <>
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            Atualizando…
          </>
        ) : null}
      </p>
    </form>
  );
}
