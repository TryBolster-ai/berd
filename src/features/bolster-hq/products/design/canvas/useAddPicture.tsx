import { useRef } from "react";
import { useAction } from "../../parts";
import { uploadPicture } from "../../pictures";
import { productApi } from "../../useProducts";
import type { Device } from "./layout";

/** Lets someone choose a picture for one live screen and puts it there. `field` has to be
    on the page: a browser only opens its file window from a real field. */
export function useAddPicture(productId: string) {
  const file = useRef<HTMLInputElement>(null);
  const place = useRef<{ screenId: string; device: Device } | null>(null);
  const { busy, error, run } = useAction();

  const put = (chosen: File) =>
    run(async () => {
      if (!place.current) return;
      const { screenId, device } = place.current;
      const id = await uploadPicture(chosen, chosen.name);
      await productApi.updateScreen(
        productId,
        screenId,
        device === "desktop" ? { desktopPicture: id } : { phonePicture: id },
      );
    });

  return {
    busy,
    error,
    choose: (screenId: string, device: Device) => {
      place.current = { screenId, device };
      file.current?.click();
    },
    field: (
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        aria-label="Picture of a live screen"
        hidden
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          // Emptied, so that choosing the same file again still counts.
          e.target.value = "";
          if (chosen) void put(chosen);
        }}
      />
    ),
  };
}
