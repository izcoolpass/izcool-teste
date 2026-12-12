"use client";

import { Search, SearchX, X } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { isValidCpf } from "@/shared/domain/cpf";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/feedback";
import { FormError } from "@/shared/ui/form-status";
import { TextField } from "@/shared/ui/text-field";
import type { Result } from "@/shared/kernel/result";
import { echoable, type AccountSearchOutcome } from "../application/read";
import { AccountResults } from "./account-views";

export type SearchState = Result<AccountSearchOutcome> | null;
export type SearchAction = (data: FormData) => Promise<Result<AccountSearchOutcome>>;

const TYPING_DELAY_MS = 350;

/**
 * The filter box of the account list. Text that is safe to show becomes `?q=` (the list pages there). A
 * CPF-like entry is searched by the server action instead and its hits shown here: the digits never reach
 * the URL, the history, the access logs or the Referer, and they are not put back in the box.
 * `children` is the server-rendered list, shown whenever no CPF search is on screen. Typing searches by
 * itself (debounced): plain text updates `?q=`, a CPF-like entry is searched only once it is a full valid
 * CPF. No GET fallback without JavaScript on purpose: it would put a CPF in the URL.
 */
export function AccountSearch({ action, q, children }: { action: SearchAction; q: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<SearchState>(null);
  const [box, setBox] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hits = state?.success ? state.data.results : null;
  useEffect(() => () => clearTimeout(timer.current), []);

  /** `typing`: a CPF-like entry waits until it is a full valid CPF; Enter or "Buscar" searches it anyway. */
  function search(raw: string, typing: boolean) {
    clearTimeout(timer.current);
    const text = raw.trim();
    const cpfLike = text !== "" && echoable(text) === "";
    if (cpfLike && typing && !isValidCpf(text)) return;
    startTransition(async () => {
      if (cpfLike) {
        const data = new FormData();
        data.set("q", text);
        setState(await action(data));
        return;
      }
      setState(null);
      router.replace((text === "" ? pathname : `${pathname}?${new URLSearchParams({ q: text })}`) as Route, { scroll: false });
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    search(box, false);
  }

  function clear() {
    clearTimeout(timer.current);
    setState(null);
    setBox("");
    router.replace(pathname as Route, { scroll: false });
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={onSubmit} role="search" className="flex flex-wrap items-end gap-3">
        <TextField
          name="q" label="Buscar por e-mail, nome, CPF ou código da carteirinha" value={box}
          onChange={(value) => {
            setBox(value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => search(value, true), TYPING_DELAY_MS);
          }}
          leadingIcon={<Search />} className="min-w-56 flex-1"
          autoComplete="off" description="O CPF serve só para encontrar a conta. Ele nunca aparece na tela nem no endereço da página."
        />
        <Button type="submit" variant="primary" size="md" loading={pending}>
          Buscar
        </Button>
        {q !== "" || hits !== null ? (
          <Button type="button" variant="secondary" size="md" onPress={clear}>
            <X aria-hidden />
            Limpar busca
          </Button>
        ) : null}
      </form>
      <FormError state={state} title="Não foi possível buscar" />
      {hits === null ? (
        children
      ) : (
        <>
          <p aria-live="polite" className="text-body-md text-muted-foreground">
            {hits.length === 1 ? "Busca por CPF: 1 conta encontrada." : `Busca por CPF: ${hits.length} contas encontradas.`}
          </p>
          <AccountResults rows={hits} caption="Contas encontradas pelo CPF" empty={<EmptyState icon={<SearchX />} title="Nenhuma conta encontrada" reason="Confira os números ou tente o e-mail ou o código da carteirinha." />} />
        </>
      )}
    </div>
  );
}
