"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import type { FormState } from "@/shared/ui/form-status";
import { toast } from "@/shared/ui/toast-store";
import { applicationServerKey, detectPushSupport, readEnvironment, subscriptionFields, type PushSupport } from "./push-support";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

const noSubscription = () => () => undefined;

const toForm = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const messageOf = (result: FormState, fallback: string) => (result && !result.success ? result.error.message : fallback);

/** The service worker is registered only in production builds: waiting on `ready` elsewhere would hang, so give up after a few seconds. */
const registration = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("service worker not ready")), 8000)),
  ]);

/** This device's push state and the two presses. The permission prompt appears only inside `enable`, which a button press calls. */
export function usePushDevice(publicKey: string, save: Action, remove: Action) {
  // The browser's facts cannot be read on the server: "checking" there and on the first client render.
  const detected = useSyncExternalStore<PushSupport | "checking">(noSubscription, () => detectPushSupport(readEnvironment()), () => "checking");
  const [refused, setRefused] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [pending, start] = useTransition();
  const support = refused ? "denied" : detected;

  useEffect(() => {
    if (detected !== "ready") return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => {
        setSubscribed(Boolean(sub));
        // A shared phone: saving again moves this device's endpoint to whoever is signed in now, so the previous account stops getting pushes here.
        const fields = sub ? subscriptionFields(sub.toJSON(), navigator.userAgent) : null;
        if (fields) void save(null, toForm(fields));
      })
      .catch(() => undefined);
  }, [detected, save]);

  const enable = () =>
    start(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setRefused(permission === "denied");
          return;
        }
        const reg = await registration();
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) }));
        const fields = subscriptionFields(sub.toJSON(), navigator.userAgent);
        const result = fields ? await save(null, toForm(fields)) : null;
        if (result?.success) {
          setSubscribed(true);
          toast.success("Avisos no celular ligados.");
        } else {
          await sub.unsubscribe();
          toast.error(messageOf(result, "Não foi possível ligar os avisos neste aparelho."));
        }
      } catch {
        toast.error("Não foi possível ligar os avisos neste aparelho. Tente de novo em instantes.");
      }
    });

  const disable = () =>
    start(async () => {
      try {
        const sub = await (await registration()).pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe();
          const result = await remove(null, toForm({ endpoint: sub.endpoint }));
          if (result && !result.success) toast.warning("Desligado neste aparelho. O servidor ainda vai limpar o registro sozinho.");
        }
        setSubscribed(false);
        toast.success("Avisos no celular desligados.");
      } catch {
        toast.error("Não foi possível desligar os avisos. Tente de novo em instantes.");
      }
    });

  return { support, subscribed, pending, enable, disable };
}
