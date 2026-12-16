"use client";

import { AreaError, type AreaErrorProps } from "../../../_shell/area-error";

export default function PlatformNoticesError(props: AreaErrorProps) {
  return <AreaError {...props} where="dos avisos da plataforma" />;
}
