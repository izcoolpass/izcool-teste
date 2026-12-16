"use client";

import { AreaError, type AreaErrorProps } from "../../../../../../_shell/area-error";

export default function DocumentsError(props: AreaErrorProps) {
  return <AreaError {...props} where="de documentos legais" />;
}
