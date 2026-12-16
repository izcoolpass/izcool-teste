"use client";

import { AreaError, type AreaErrorProps } from "../../../../_shell/area-error";

export default function PlansError(props: AreaErrorProps) {
  return <AreaError {...props} where="de planos e valores" />;
}
