"use client";

import { Eye, KeyRound, LockOpen, LogOut, Mail, MailPlus, ShieldCheck, ShieldOff } from "lucide-react";
import { fieldErrors } from "@/shared/ui/form-status";
import { SelectField } from "@/shared/ui/select-field";
import { TextField } from "@/shared/ui/text-field";
import type { AccountDetail } from "../application/ports";
import type { ViewableProfile } from "../domain/impersonation";
import { SupportActionDialog, type SupportAction } from "./support-action-dialog";

export interface AccountActionHandlers {
  passwordReset: SupportAction;
  signOut: SupportAction;
  changeEmail: SupportAction;
  setStatus: SupportAction;
  resendInvite: SupportAction;
  unlock: SupportAction;
  /** D157: opens support mode; on success the action redirects into the person's area. */
  startView: SupportAction;
}

/** Which support actions this account offers; the use case re-checks every rule (D117). */
export function AccountActions({ account, viewerId, actions, viewProfiles }: { account: AccountDetail; viewerId: string; actions: AccountActionHandlers; viewProfiles: readonly ViewableProfile[] }) {
  const { id, status, fullName } = account;
  const common = { accountId: id, description: fullName };
  return (
    <div className="flex flex-wrap gap-3">
      {status === "invited" ? (
        <SupportActionDialog
          {...common} action={actions.resendInvite} triggerLabel="Reenviar convite" triggerIcon={<MailPlus />} title="Reenviar o convite?" icon={<MailPlus />}
          consequence="Um novo convite vai para o e-mail da conta. O convite anterior deixa de valer quando o novo chegar. O link não aparece aqui."
          confirmLabel="Reenviar convite" successMessage="Convite na fila de envio."
        />
      ) : null}
      {status === "active" ? (
        <SupportActionDialog
          {...common} action={actions.passwordReset} triggerLabel="Enviar link de nova senha" triggerIcon={<KeyRound />} title="Enviar link de nova senha?" icon={<KeyRound />} requirePassword
          consequence="A pessoa recebe o e-mail de nova senha no endereço da conta. Você não define nem vê senha nem link."
          confirmLabel="Enviar link" successMessage="Link de nova senha enviado para o e-mail da conta."
        />
      ) : null}
      {status !== "invited" ? (
        <SupportActionDialog
          {...common} action={actions.signOut} triggerLabel="Encerrar sessões" triggerIcon={<LogOut />} title="Encerrar todas as sessões?" icon={<LogOut />} destructive
          consequence="A pessoa sai de todos os aparelhos e precisa entrar de novo. A conta continua ativa."
          confirmLabel="Encerrar sessões" successMessage="Sessões encerradas."
        />
      ) : null}
      {status === "active" && !account.isSuperAdmin ? (
        <SupportActionDialog
          {...common} action={actions.changeEmail} triggerLabel="Trocar e-mail" triggerIcon={<Mail />} title="Trocar o e-mail da conta?" icon={<Mail />} requirePassword
          consequence="Confirme a identidade da pessoa por um canal combinado antes. As sessões terminam, o endereço antigo recebe um aviso e o link de nova senha vai só para o e-mail novo."
          confirmLabel="Trocar e-mail" successMessage="E-mail trocado. O link de nova senha foi enviado ao endereço novo."
        >
          {(state) => <TextField name="email" type="email" label="E-mail novo" autoComplete="off" isRequired errors={fieldErrors(state, "email")} />}
        </SupportActionDialog>
      ) : null}
      {status === "active" && id !== viewerId ? (
        <SupportActionDialog
          {...common} action={actions.setStatus} triggerLabel="Suspender conta" triggerIcon={<ShieldOff />} title="Suspender a conta?" icon={<ShieldOff />} destructive requirePassword
          consequence="A pessoa perde o acesso agora e todas as sessões terminam. Dá para reativar depois."
          confirmLabel="Suspender conta" successMessage="Conta suspensa."
        >
          {() => <input type="hidden" name="status" value="suspended" />}
        </SupportActionDialog>
      ) : null}
      {status === "suspended" ? (
        <SupportActionDialog
          {...common} action={actions.setStatus} triggerLabel="Reativar conta" triggerIcon={<ShieldCheck />} title="Reativar a conta?" icon={<ShieldCheck />} requirePassword
          consequence="A pessoa volta a entrar com a senha de antes e recebe um aviso por e-mail." confirmLabel="Reativar conta" successMessage="Conta reativada."
        >
          {() => <input type="hidden" name="status" value="active" />}
        </SupportActionDialog>
      ) : null}
      {viewProfiles.length > 0 ? (
        <SupportActionDialog
          {...common} action={actions.startView} triggerLabel="Ver como esta pessoa" triggerIcon={<Eye />} title="Ver como esta pessoa?" icon={<Eye />} requirePassword
          consequence="Você abre o que a pessoa vê, só para olhar, por 30 minutos. Nada é gravado em nome dela e ela não é avisada. Cada página que você abrir fica no histórico de auditoria em seu nome."
          confirmLabel="Abrir modo suporte" successMessage="Modo suporte aberto."
        >
          {(state) => <SelectField name="profileKey" label="Perfil" defaultValue={viewProfiles[0]?.key ?? ""} options={viewProfiles.map((p) => ({ value: p.key, label: p.label }))} isRequired errors={fieldErrors(state, "profileKey")} />}
        </SupportActionDialog>
      ) : status === "active" && !account.isSuperAdmin && id !== viewerId ? (
        <p className="self-center text-body-md text-muted-foreground">Ver como esta pessoa: a conta não tem perfil para ver.</p>
      ) : null}
      <SupportActionDialog
        {...common} action={actions.unlock} triggerLabel="Liberar bloqueios" triggerIcon={<LockOpen />} title="Liberar bloqueios de tentativas?" icon={<LockOpen />}
        consequence="Apaga os contadores de tentativas de entrada, nova senha e troca de e-mail desta conta e, se for uma loja, o bloqueio de PIN. O histórico não é apagado."
        confirmLabel="Liberar bloqueios" successMessage="Bloqueios liberados."
      />
    </div>
  );
}
