"use client";

import { AreaError, type AreaErrorProps } from "../../_shell/area-error";

export default function EscolaError(props: AreaErrorProps) {
  return <AreaError {...props} where="do painel" />;
}
