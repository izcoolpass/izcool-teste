"use client";

import { LoaderCircle, Search } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { isValidCpf } from "@/shared/domain/cpf";
import type { Result } from "@/shared/kernel/result";
import { cn } from "./cn";
import { SelectField, type SelectOption } from "./select-field";
import { TextField } from "./text-field";

const TYPING_DELAY_MS = 350;

/** One extra select next to "Situação"; `options` include the "all" choice (value ""). */
export interface FilterSelect {
  name: string;
  label: string;
  value: string;
  options: readonly SelectOption[];
  /** e.g. `sm:hidden` for a select only phones need. */
  className?: string;
}

/**
 * The next query string: the current one (sort order and any other param survive), the changed
 * filters set or removed when empty, and `page` dropped so a change restarts at page 1. Pure.
 */
export function nextFilterSearch(current: string, changes: Record<string, string>): string {
  const params = new URLSearchParams(current);
  params.delete("page");
  for (const [name, value] of Object.entries(changes)) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  return params.toString();
}

/**
 * Search + status filter (+ optional extra selects). Filters live in the URL (shareable, back button
 * works) and the server applies them in SQL, but changing them is a soft navigation inside a
 * transition: the shell and this bar stay put (focus included) and only the results re-render.
 * Typing is debounced. Without JavaScript it still works as a plain GET form.
 * With `stashCpf`, a full valid CPF is never put in the URL (INPUT-2): it goes to that server
 * action and the URL only says `?busca=cpf`.
 */
export function FilterBar({ q, status, statuses, searchLabel, searchPlaceholder, stashCpf, selects = [] }: { q: string; status: string; statuses: readonly SelectOption[]; searchLabel: string; searchPlaceholder?: string; stashCpf?: (cpf: string) => Promise<Result<{ busca: string }>>; selects?: readonly FilterSelect[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(q);
  // Only what was changed in this bar: the rest follows the URL, so a sort picked on a column header is not sent back to its old value.
  const [changed, setChanged] = useState<Record<string, string>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function apply(text: string, selected: Record<string, string>) {
    clearTimeout(timer.current);
    const trimmed = text.trim();
    startTransition(async () => {
      const stashed = stashCpf && isValidCpf(trimmed) ? await stashCpf(trimmed) : null;
      const busca = stashed?.success ? stashed.data.busca : "";
      // A refused stash leaves the CPF out of the URL altogether.
      const search = nextFilterSearch(window.location.search, { ...selected, q: stashed ? "" : trimmed, busca });
      router.replace((search ? `${pathname}?${search}` : pathname) as Route, { scroll: false });
    });
  }

  function select(name: string, value: string) {
    const next = { ...changed, [name]: value };
    setChanged(next);
    apply(query, next);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    apply(query, changed);
  }

  return (
    <form method="get" role="search" onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <TextField
        name="q"
        label={searchLabel}
        value={query}
        onChange={(value) => {
          setQuery(value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => apply(value, changed), TYPING_DELAY_MS);
        }}
        placeholder={searchPlaceholder}
        leadingIcon={<Search />}
        className="min-w-56 flex-1"
      />
      {/* Two columns on phones; in line on wider screens, wrapping when they do not fit. */}
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:max-w-full sm:flex-wrap">
      <SelectField name="status" label="Situação" value={changed.status ?? status} onChange={(value) => select("status", value)} options={[{ value: "", label: "Todas" }, ...statuses]} className="sm:w-44" />
      {selects.map((s) => (
        <SelectField key={s.name} name={s.name} label={s.label} value={changed[s.name] ?? s.value} onChange={(value) => select(s.name, value)} options={s.options} className={cn("sm:w-44", s.className)} />
      ))}
      </div>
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
