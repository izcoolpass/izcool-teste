"use client";

import { AreaError, type AreaErrorProps } from "../../../_shell/area-error";

export default function StatisticsError(props: AreaErrorProps) {
  return <AreaError {...props} where="das estatísticas" />;
}
