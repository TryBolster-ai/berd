import {
  getStoredAuthToken,
  HqServerError,
  resolveControlPlaneBaseUrl,
} from "./bridge";

export interface SendOptions {
  /** From 0 to 1. */
  onProgress?: (part: number) => void;
  signal?: AbortSignal;
}

/** Sends a file as it is, and gives back what the HQ server answers. Not with fetch, which
    cannot say how far it is. */
export function sendBytes<T>(
  method: "POST" | "PUT",
  path: string,
  data: Blob | ArrayBuffer | Uint8Array<ArrayBuffer>,
  configuredUrl: string | undefined,
  { onProgress, signal }: SendOptions = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open(method, `${resolveControlPlaneBaseUrl(configuredUrl)}${path}`);
    const token = getStoredAuthToken();
    if (token) req.setRequestHeader("Authorization", `Bearer ${token}`);
    req.responseType = "json";
    req.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    req.onload = () =>
      req.status < 300 && req.response
        ? resolve(req.response as T)
        : reject(
            new HqServerError(
              req.response?.error || "The HQ server could not do that",
              req.status,
            ),
          );
    req.onerror = () => reject(new Error("The HQ server could not be reached"));
    req.onabort = () => reject(new DOMException("Stopped", "AbortError"));
    signal?.addEventListener("abort", () => req.abort(), { once: true });
    if (signal?.aborted)
      return reject(new DOMException("Stopped", "AbortError"));
    req.send(data);
  });
}
