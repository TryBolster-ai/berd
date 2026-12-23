import { useMemo } from "react";
import { downloadBlob } from "../../../platform/bridge";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";

/** Gets stored pictures to draw with. Each is fetched once while the tab is open, because
    the picture of a drawing is made again after every mark. */
export function usePictureLoader() {
  const server = useBolsterHqStore((s) => s.controlPlaneUrl);
  return useMemo(() => {
    const loaded = new Map<string, Promise<ImageBitmap>>();
    return (id: string) => {
      const known = loaded.get(id);
      if (known) return known;
      const loading = downloadBlob(id, server).then((blob) =>
        createImageBitmap(blob),
      );
      loaded.set(id, loading);
      // One that failed is tried again next time.
      loading.catch(() => loaded.delete(id));
      return loading;
    };
  }, [server]);
}
