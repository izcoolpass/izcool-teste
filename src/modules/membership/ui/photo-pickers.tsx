"use client";

import { Camera, Images } from "lucide-react";
import { useSyncExternalStore } from "react";
import { FileTrigger } from "react-aria-components";
import { detectPlatform, type InstallPlatform } from "@/shared/domain/install-platform";
import { Button } from "@/shared/ui/button";
import { PHOTO_ACCEPT } from "../domain/photo";

const subscribeNothing = () => () => {};
const readPlatform = () => detectPlatform({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints });
const serverPlatform = (): InstallPlatform => "unknown";

/**
 * D170 — phones get "Tirar foto" (the phone's own camera app, so the site asks for no permission) and
 * the gallery; computers get one file button. On Android an images-only input opens Google's photo
 * picker, which can hide older photos, so there the input has no filter and the system chooser opens.
 */
export function PhotoPickers({ again, hasPhoto, loading, disabled, onPick }: { again: boolean; hasPhoto: boolean; loading: boolean; disabled: boolean; onPick: (files: FileList | null) => void }) {
  const platform = useSyncExternalStore(subscribeNothing, readPlatform, serverPlatform);
  const phone = platform !== "desktop" && platform !== "unknown";
  const chooseLabel = again ? "Escolher outra" : phone ? "Escolher da galeria" : hasPhoto ? "Enviar nova foto" : "Escolher foto";

  return (
    <div className="flex flex-wrap gap-2">
      {phone ? (
        <FileTrigger acceptedFileTypes={["image/*"]} defaultCamera="user" onSelect={onPick}>
          <Button variant={again ? "secondary" : "primary"} loading={loading} isDisabled={disabled}>
            <Camera aria-hidden />
            {again ? "Tirar outra" : "Tirar foto"}
          </Button>
        </FileTrigger>
      ) : null}
      <FileTrigger {...(platform === "android" ? {} : { acceptedFileTypes: [...PHOTO_ACCEPT] })} onSelect={onPick}>
        <Button variant={again || phone ? "secondary" : "primary"} loading={loading} isDisabled={disabled}>
          <Images aria-hidden />
          {chooseLabel}
        </Button>
      </FileTrigger>
    </div>
  );
}
